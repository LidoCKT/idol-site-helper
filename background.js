'use strict';

const siteOrigins = new Set(
    chrome.runtime.getManifest().content_scripts[0].matches.map((pattern) => new URL(pattern).origin),
);
const downloadOrigins = new Set(
    chrome.runtime
        .getManifest()
        .content_scripts.flatMap((cs) => cs.matches)
        .map((pattern) => {
            try {
                return new URL(pattern.replace(/\*$/, '')).origin;
            } catch {
                return '';
            }
        })
        .filter(Boolean),
);
const THUMB_SEGMENT_RE = /\/\d+_\d+_\d+(\.[a-z0-9]+)$/i;
const VARIANT_SUFFIX_RE = /-\d{2}(\.[a-z0-9]+)$/i;
const SAKAMICHI_HOST_RE = /(^|\.)(hinatazaka46|sakurazaka46|nogizaka46)\.com$/i;
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const MOBILE_UA_METADATA = {
    brands: [],
    platform: 'iOS',
    platformVersion: '18.5.0',
    architecture: 'arm',
    model: 'iPhone',
    mobile: true,
};
const enabledTabs = new Map();
const changingTabs = new Set();
const pendingFilenames = new Map();
const brightcovePolicyKeys = new Map();
let downloadQueue = Promise.resolve();
let activeDownload = null;

function enqueueDownload(task) {
    const run = downloadQueue.then(task, task);
    downloadQueue = run.catch(() => {});
    return run;
}

function startSerializedDownload(downloadUrl, fullPath) {
    return enqueueDownload(() => new Promise((resolve, reject) => {
        const entry = {
            fullPath,
            downloadId: undefined,
            suggested: false,
            done: false,
            finish() {
                if (this.done) return;
                this.done = true;
                clearTimeout(timer);
                if (typeof this.downloadId === 'number') {
                    pendingFilenames.delete(this.downloadId);
                }
                if (activeDownload === this) activeDownload = null;
                resolve(this.downloadId);
            },
        };
        activeDownload = entry;
        const timer = setTimeout(() => entry.finish(), 5000);

        chrome.downloads.download({
            url: downloadUrl,
            filename: fullPath,
            conflictAction: 'uniquify',
            saveAs: false,
        }).then((downloadId) => {
            entry.downloadId = downloadId;
            if (entry.suggested) {
                entry.finish();
            } else if (typeof downloadId === 'number' && !entry.done) {
                pendingFilenames.set(downloadId, fullPath);
                setTimeout(() => pendingFilenames.delete(downloadId), 60000);
            }
        }).catch((error) => {
            if (entry.done) return;
            entry.done = true;
            clearTimeout(timer);
            if (activeDownload === entry) activeDownload = null;
            reject(error);
        });
    }));
}

chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
    const wantedById = pendingFilenames.get(item.id);
    if (wantedById) {
        pendingFilenames.delete(item.id);
        suggest({ filename: wantedById, conflictAction: 'uniquify' });
        if (activeDownload && activeDownload.downloadId === item.id) {
            activeDownload.suggested = true;
            activeDownload.finish();
        }
        return;
    }
    if (item.byExtensionId === chrome.runtime.id && activeDownload && !activeDownload.suggested) {
        activeDownload.suggested = true;
        suggest({ filename: activeDownload.fullPath, conflictAction: 'uniquify' });
        if (activeDownload.downloadId != null) {
            activeDownload.finish();
        }
        return;
    }
    suggest();
});

function sanitizeSegment(raw, maxLen = 80) {
    let s = String(raw || '')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[. ]+$/, '');
    if (!s) return '';
    if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(s)) s = `_${s}`;
    if (s.length > maxLen) s = s.slice(0, maxLen).replace(/[. ]+$/, '');
    return s;
}

function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
}

async function fetchAsDataUrl(url, fallbackUrl) {
    const candidates = fallbackUrl && fallbackUrl !== url ? [url, fallbackUrl] : [url];
    let lastError = null;
    for (const candidate of candidates) {
        if (!isHttpUrl(candidate)) continue;
        try {
            const res = await fetch(candidate, { credentials: 'include' });
            if (!res.ok) {
                lastError = new Error(`HTTP ${res.status}`);
                continue;
            }
            const mime = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
            const buffer = await res.arrayBuffer();
            if (!buffer.byteLength) {
                lastError = new Error('Empty image');
                continue;
            }
            return `data:${mime};base64,${arrayBufferToBase64(buffer)}`;
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError || new Error('Fetch failed');
}

function isPlaceholderImageBuffer(buffer) {
    const bytes = new Uint8Array(buffer);
    if (bytes.byteLength === 0) return true;
    // Sakamichi CDNs return a 218-byte 1x1 PNG placeholder with HTTP 200 for missing -01/-02/-03 variants.
    if (
        bytes.byteLength >= 24 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47
    ) {
        const view = new DataView(buffer);
        const width = view.getUint32(16, false);
        const height = view.getUint32(20, false);
        if (width <= 1 && height <= 1) return true;
    }
    return false;
}

function getBasename(url) {
    try {
        const parts = new URL(url).pathname.split('/').filter(Boolean);
        return parts[parts.length - 1] || 'image.jpg';
    } catch {
        return 'image.jpg';
    }
}

function buildBannerBaseInfo(rawUrl) {
    const parsed = new URL(rawUrl);
    if (SAKAMICHI_HOST_RE.test(parsed.hostname)) {
        parsed.pathname = parsed.pathname.replace(THUMB_SEGMENT_RE, '$1');
    }
    const cleanUrl = parsed.href;
    const extMatch = parsed.pathname.match(/(\.[a-z0-9]+)$/i);
    if (!extMatch) return { cleanUrl, baseUrl: cleanUrl, stemUrl: '', ext: '' };
    const ext = extMatch[1];
    const withoutVariant = parsed.pathname.replace(VARIANT_SUFFIX_RE, '$1');
    const baseParsed = new URL(cleanUrl);
    baseParsed.pathname = withoutVariant;
    const stemPath = withoutVariant.slice(0, -ext.length);
    const stemParsed = new URL(cleanUrl);
    stemParsed.pathname = stemPath;
    return {
        cleanUrl,
        baseUrl: baseParsed.href,
        stemUrl: stemParsed.href,
        ext,
    };
}

async function fetchRealImageDataUrl(url) {
    if (!isHttpUrl(url)) return null;
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) return null;
    const contentType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/')) return null;
    const buffer = await res.arrayBuffer();
    if (isPlaceholderImageBuffer(buffer)) return null;
    return `data:${contentType};base64,${arrayBufferToBase64(buffer)}`;
}

async function downloadBannerWithVariants(rawUrl) {
    if (!isHttpUrl(rawUrl)) throw new Error('Invalid banner URL.');
    const { cleanUrl, baseUrl, stemUrl, ext } = buildBannerBaseInfo(rawUrl);
    const saved = [];

    // 1. Primary (PC) image
    let baseData = await fetchRealImageDataUrl(baseUrl).catch(() => null);
    let baseName = getBasename(baseUrl);
    if (!baseData && cleanUrl !== baseUrl) {
        baseData = await fetchRealImageDataUrl(cleanUrl).catch(() => null);
        baseName = getBasename(cleanUrl);
    }
    if (baseData) {
        await startSerializedDownload(baseData, sanitizeFilename(baseName));
        saved.push(baseName);
    }

    // 2. Probe mobile & rare extra variants: -01, -02, -03, ... until missing or 1x1 placeholder PNG
    if (stemUrl && ext) {
        for (let i = 1; i <= 9; i++) {
            const suffix = String(i).padStart(2, '0');
            const variantUrl = `${stemUrl}-${suffix}${ext}`;
            const variantName = getBasename(variantUrl);
            if (saved.includes(variantName)) continue;
            const dataUrl = await fetchRealImageDataUrl(variantUrl).catch(() => null);
            if (!dataUrl) break;
            await startSerializedDownload(dataUrl, sanitizeFilename(variantName));
            saved.push(variantName);
        }
    }

    if (!saved.length) {
        throw new Error('未获取到有效 Banner 原图');
    }
    return { count: saved.length, files: saved };
}

async function downloadOneToFolder({ url, fallbackUrl, folder, filename }) {
    if (!isHttpUrl(url)) throw new Error('Invalid image URL.');
    const safeFolder = sanitizeSegment(folder, 80);
    const safeName = sanitizeFilename(filename);
    const fullPath = safeFolder ? `${safeFolder}/${safeName}` : safeName;

    let downloadUrl = url;
    try {
        downloadUrl = await fetchAsDataUrl(url, fallbackUrl);
    } catch {
        // Fall back to direct URL download if fetch fails (e.g. unexpected network/CORS issue).
        downloadUrl = fallbackUrl && isHttpUrl(fallbackUrl) ? fallbackUrl : url;
    }

    return startSerializedDownload(downloadUrl, fullPath);
}

async function getBrightcovePolicyKey(account, player = 'default') {
    const cacheKey = `${account}:${player}`;
    if (brightcovePolicyKeys.has(cacheKey)) {
        return brightcovePolicyKeys.get(cacheKey);
    }
    const playerUrl = `https://players.brightcove.net/${encodeURIComponent(account)}/${encodeURIComponent(player)}_default/index.min.js`;
    const res = await fetch(playerUrl);
    if (!res.ok) throw new Error(`Brightcove player HTTP ${res.status}`);
    const js = await res.text();
    const match = js.match(/BCpkADawq[A-Za-z0-9_-]+/);
    if (!match) throw new Error('Brightcove policyKey not found.');
    brightcovePolicyKeys.set(cacheKey, match[0]);
    return match[0];
}

function parseIsoDurationSeconds(iso) {
    const m = String(iso || '').match(/PT(?:(\d+)H)?(?:(\d+)M)?([\d.]+)S/i);
    if (!m) return 0;
    return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
}

function decodeXmlEntities(text) {
    return String(text || '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"');
}

function concatUint8Arrays(chunks) {
    let totalLen = 0;
    for (const chunk of chunks) totalLen += chunk.byteLength;
    const merged = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return merged;
}

async function fetchBrightcoveAudioDataUrl({ account, player, videoId }) {
    if (!account || !videoId) throw new Error('Missing Brightcove account or videoId.');
    const policyKey = await getBrightcovePolicyKey(account, player || 'HkWhLTGGO');
    const apiUrl = `https://edge.api.brightcove.com/playback/v1/accounts/${encodeURIComponent(account)}/videos/${encodeURIComponent(videoId)}`;
    const apiRes = await fetch(apiUrl, {
        headers: { Accept: `application/json;pk=${policyKey}` },
    });
    if (!apiRes.ok) throw new Error(`Brightcove playback HTTP ${apiRes.status}`);
    const meta = await apiRes.json();
    const sources = Array.isArray(meta?.sources) ? meta.sources : [];

    // Prefer HTTPS DASH audio/mp4 stream so init + media segments assemble into native .m4a.
    const dashSource = sources.find((s) => /^https:/i.test(s?.src || '') && /dash/i.test(`${s?.type || ''} ${s?.src || ''}`));
    if (!dashSource) {
        throw new Error('No HTTPS DASH source available for voice.');
    }

    const mpdRes = await fetch(dashSource.src);
    if (!mpdRes.ok) throw new Error(`DASH manifest HTTP ${mpdRes.status}`);
    const mpd = await mpdRes.text();

    const baseUrlMatch = mpd.match(/<BaseURL>([^<]+)<\/BaseURL>/i);
    const baseUrl = baseUrlMatch ? decodeXmlEntities(baseUrlMatch[1]) : new URL('.', dashSource.src).href;
    const totalSec = parseIsoDurationSeconds(mpd.match(/mediaPresentationDuration="([^"]+)"/i)?.[1]);
    if (!totalSec) throw new Error('Invalid DASH duration.');

    // Locate audio/mp4 AdaptationSet (fallback to whole MPD if only audio exists).
    const adaptSets = mpd.match(/<AdaptationSet[\s\S]*?<\/AdaptationSet>/gi) || [mpd];
    const audioSet = adaptSets.find((s) => /mimeType="audio\/mp4"/i.test(s)) || adaptSets[0];
    const stMatch = audioSet.match(/<SegmentTemplate[^>]+>/i);
    if (!stMatch) throw new Error('DASH SegmentTemplate not found.');
    const stTag = stMatch[0];
    const segDur = Number(stTag.match(/duration="(\d+)"/i)?.[1]);
    const timescale = Number(stTag.match(/timescale="(\d+)"/i)?.[1] || 1);
    const startNum = Number(stTag.match(/startNumber="(\d+)"/i)?.[1] || 0);
    const initTpl = decodeXmlEntities(stTag.match(/initialization="([^"]+)"/i)?.[1] || '');
    const mediaTpl = decodeXmlEntities(stTag.match(/media="([^"]+)"/i)?.[1] || '');
    if (!segDur || !initTpl || !mediaTpl) throw new Error('Incomplete DASH SegmentTemplate.');

    const reps = [];
    for (const repMatch of audioSet.matchAll(/<Representation[^>]*>/gi)) {
        const tag = repMatch[0];
        const id = tag.match(/id="([^"]+)"/i)?.[1];
        const bw = Number(tag.match(/bandwidth="(\d+)"/i)?.[1] || 0);
        if (id) reps.push({ id, bw });
    }
    if (!reps.length) throw new Error('No audio Representation found.');
    reps.sort((a, b) => b.bw - a.bw);
    const best = reps[0];

    const segCount = Math.max(1, Math.ceil((totalSec * timescale) / segDur));
    const initUrl = new URL(initTpl.replace(/\$RepresentationID\$/g, best.id), baseUrl).href;
    const segUrls = Array.from({ length: segCount }, (_, i) =>
        new URL(
            mediaTpl
                .replace(/\$RepresentationID\$/g, best.id)
                .replace(/\$Number\$/g, String(startNum + i)),
            baseUrl,
        ).href,
    );

    const responses = await Promise.all([initUrl, ...segUrls].map((u) => fetch(u)));
    const chunks = [];
    for (let i = 0; i < responses.length; i++) {
        if (!responses[i].ok) throw new Error(`Audio segment ${i} HTTP ${responses[i].status}`);
        chunks.push(new Uint8Array(await responses[i].arrayBuffer()));
    }
    const merged = concatUint8Arrays(chunks);
    return `data:audio/mp4;base64,${arrayBufferToBase64(merged.buffer)}`;
}

async function downloadBrightcoveAudio({ account, player, videoId, folder, filename }) {
    const safeFolder = sanitizeSegment(folder, 80);
    const safeName = sanitizeFilename(filename || 'voice.m4a');
    const fullPath = safeFolder ? `${safeFolder}/${safeName}` : safeName;
    const dataUrl = await fetchBrightcoveAudioDataUrl({ account, player, videoId });
    return startSerializedDownload(dataUrl, fullPath);
}

async function downloadItems(items) {
    const valid = (Array.isArray(items) ? items : []).filter((item) => isHttpUrl(item?.url));
    if (!valid.length) throw new Error('No valid image URLs.');
    let count = 0;
    for (let i = 0; i < valid.length; i++) {
        const filename = sanitizeFilename(valid[i].filename);
        await startSerializedDownload(valid[i].url, filename);
        count++;
    }
    return count;
}

function getOrigin(url) {
    if (!url) return '';
    try {
        const parsed = new URL(url);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.origin : '';
    } catch {
        return '';
    }
}

function formatToggleError(error) {
    const message = String(error?.message || error || '');
    if (/already attached/i.test(message)) {
        return '切换失败：当前标签页已被开发者工具或其他扩展占用调试器，请关闭 F12 或断开冲突扩展后重试。';
    }
    if (/left the site/i.test(message)) {
        return '切换失败：当前标签页已离开支持的网站。';
    }
    return message ? `切换失败：${message}` : '切换失败，请关闭本站开发者工具后重试，或在扩展管理页查看错误。';
}

chrome.debugger.onDetach.addListener(({ tabId }) => {
    if (tabId != null && enabledTabs.delete(tabId)) {
        chrome.tabs.sendMessage(tabId, { type: 'hinatazaka46-mobile-detached' }).catch(() => {});
    }
});

chrome.debugger.onEvent.addListener((target, method, params) => {
    if (method !== 'Page.frameStartedNavigating' || enabledTabs.get(target.tabId) !== params.frameId) return;
    const nextOrigin = getOrigin(params.url);
    if (!nextOrigin || siteOrigins.has(nextOrigin)) return;
    enabledTabs.delete(target.tabId);
    chrome.debugger.detach(target).catch(() => {});
});

function isHttpUrl(url) {
    return Boolean(getOrigin(url));
}

function sanitizeFilename(name) {
    return String(name || 'image.jpg')
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .replace(/^\.+/, '')
        .slice(0, 120) || 'image.jpg';
}

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function openImageTabs(urls, senderTab) {
    const valid = (Array.isArray(urls) ? urls : []).filter((url) => isHttpUrl(url));
    if (!valid.length) throw new Error('No valid image URLs.');
    const baseIndex = typeof senderTab?.index === 'number' ? senderTab.index + 1 : undefined;
    for (let i = 0; i < valid.length; i++) {
        await chrome.tabs.create({
            url: valid[i],
            active: false,
            openerTabId: senderTab?.id,
            ...(baseIndex != null ? { index: baseIndex + i } : {}),
        });
    }
    return valid.length;
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
    const tabId = sender.tab?.id;
    const senderOrigin = getOrigin(sender.url);
    if (tabId == null) return;

    if (message?.type === 'idol-banner-download' && downloadOrigins.has(senderOrigin)) {
        downloadBannerWithVariants(message.url).then(
            (result) => respond({ ok: true, ...result }),
            (error) => {
                console.error('Could not download banner:', error);
                respond({ ok: false, error: String(error?.message || 'Banner 下载失败') });
            },
        );
        return true;
    }

    if (message?.type === 'idol-batch-download-one' && downloadOrigins.has(senderOrigin)) {
        downloadOneToFolder(message).then(
            (downloadId) => respond({ ok: true, downloadId }),
            (error) => {
                console.error('Could not batch download image:', error);
                respond({ ok: false, error: String(error?.message || '下载失败') });
            },
        );
        return true;
    }

    if (!siteOrigins.has(senderOrigin)) return;

    if (message?.type === 'idol-brightcove-download-audio') {
        downloadBrightcoveAudio(message).then(
            (downloadId) => respond({ ok: true, downloadId }),
            (error) => {
                console.error('Could not download Brightcove audio:', error);
                respond({ ok: false, error: String(error?.message || '语音下载失败') });
            },
        );
        return true;
    }

    if (message?.type === 'idol-diary-download') {
        downloadItems(message.items).then(
            (count) => respond({ ok: true, count }),
            (error) => {
                console.error('Could not download diary images:', error);
                respond({ ok: false, error: String(error?.message || '下载失败') });
            },
        );
        return true;
    }

    if (message?.type === 'idol-diary-open-tabs') {
        openImageTabs(message.urls, sender.tab).then(
            (count) => respond({ ok: true, count }),
            (error) => {
                console.error('Could not open diary image tabs:', error);
                respond({ ok: false, error: String(error?.message || '打开标签页失败') });
            },
        );
        return true;
    }

    if (sender.frameId !== 0) return;

    if (message?.type === 'hinatazaka46-mobile-state') {
        respond({ enabled: enabledTabs.has(tabId) });
        return;
    }
    if (message?.type !== 'hinatazaka46-mobile-toggle') return;

    if (changingTabs.has(tabId)) {
        respond({ ok: false, error: '正在切换中，请稍候。' });
        return;
    }
    changingTabs.add(tabId);
    toggle({ tabId }).then(
        (enabled) => respond({ ok: true, enabled }),
        (error) => {
            console.error('Could not toggle mobile view:', error);
            respond({ ok: false, error: formatToggleError(error) });
        },
    ).finally(() => changingTabs.delete(tabId));
    return true;
});

async function toggle(target) {
    const { tabId } = target;
    if (enabledTabs.has(tabId)) {
        enabledTabs.delete(tabId);
        await chrome.debugger.detach(target);
        return false;
    }

    await chrome.debugger.attach(target, '1.3');
    const send = (method, params) => chrome.debugger.sendCommand(target, method, params);
    try {
        const { frameTree } = await send('Page.getFrameTree');
        if (!siteOrigins.has(getOrigin(frameTree.frame.url))) {
            throw new Error('The tab has left the site.');
        }
        await send('Page.enable');
        try {
            await send('Emulation.setUserAgentOverride', {
                userAgent: MOBILE_UA,
                platform: 'iPhone',
                userAgentMetadata: MOBILE_UA_METADATA,
            });
        } catch {
            // Fall back if the browser rejects metadata fields.
            await send('Emulation.setUserAgentOverride', {
                userAgent: MOBILE_UA,
                platform: 'iPhone',
            });
        }
        enabledTabs.set(tabId, frameTree.frame.id);
        return true;
    } catch (error) {
        enabledTabs.delete(tabId);
        await chrome.debugger.detach(target).catch(() => {});
        throw error;
    }
}
