'use strict';

(() => {
    const CONCURRENCY = 5;
    const SEGMENT_TIMEOUT_MS = 20000;
    const MAX_RETRIES = 2;
    const STYLE_ID = 'idol-fcmovie-dl-style';
    const MOUNT_ATTR = 'data-idol-fcmovie-mounted';
    const DEFAULT_ACCOUNT = '4504957038001';
    const DEFAULT_PLAYER = 't2IhlHjTO';
    const policyKeyCache = new Map();

    const ICON_DOWNLOAD = `
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 4v11"/>
            <path d="M7.5 10.5L12 15l4.5-4.5"/>
            <path d="M5 19h14"/>
        </svg>
    `;

    const ICON_DONE = `
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5"/>
        </svg>
    `;

    function sanitizeSegment(raw, maxLen = 80) {
        let s = String(raw || '')
            .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
            .replace(/\s+/g, ' ')
            .trim()
            .replace(/[. ]+$/, '');
        if (!s) return 'video';
        if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(s)) s = `_${s}`;
        if (s.length > maxLen) s = s.slice(0, maxLen).replace(/[. ]+$/, '') || 'video';
        return s;
    }

    function sanitizeFilename(raw, maxLen = 120) {
        const str = String(raw || '').trim();
        const dot = str.lastIndexOf('.');
        if (dot > 0 && dot >= str.length - 6) {
            const base = sanitizeSegment(str.slice(0, dot), Math.max(10, maxLen - (str.length - dot)));
            const ext = str.slice(dot).replace(/[<>:"/\\|?*\x00-\x1f\s]/g, '');
            return `${base}${ext}`;
        }
        return sanitizeSegment(str, maxLen);
    }

    function detectPlayerInfo(fallbackPlayer = DEFAULT_PLAYER) {
        const scripts = document.querySelectorAll('script[src*="players.brightcove.net/"]');
        for (const s of scripts) {
            const m = (s.getAttribute('src') || '').match(/players\.brightcove\.net\/(\d+)\/([^/_]+)_/);
            if (m) return { account: m[1], player: m[2] };
        }
        return { account: DEFAULT_ACCOUNT, player: fallbackPlayer };
    }

    async function getPolicyKey(account, player) {
        const key = `${account}:${player}`;
        if (policyKeyCache.has(key)) return policyKeyCache.get(key);
        const url = `https://players.brightcove.net/${encodeURIComponent(account)}/${encodeURIComponent(player)}_default/index.min.js`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Brightcove 播放器加载失败 HTTP ${res.status}`);
        const js = await res.text();
        const match = js.match(/BCpkADawq[A-Za-z0-9_-]+/);
        if (!match) throw new Error('未找到 Brightcove policyKey');
        policyKeyCache.set(key, match[0]);
        return match[0];
    }

    function decodeXmlEntities(text) {
        return String(text || '')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"');
    }

    function parseIsoDurationSeconds(iso) {
        const m = String(iso || '').match(/PT(?:(\d+)H)?(?:(\d+)M)?([\d.]+)S/i);
        if (!m) return 0;
        return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
    }

    function parseAdaptationSet(setXml, baseUrl, totalSec) {
        const stMatch = setXml.match(/<SegmentTemplate[^>]+>/i);
        if (!stMatch) return null;
        const stTag = stMatch[0];
        const segDur = Number(stTag.match(/duration="(\d+)"/i)?.[1]);
        const timescale = Number(stTag.match(/timescale="(\d+)"/i)?.[1] || 1);
        const startNum = Number(stTag.match(/startNumber="(\d+)"/i)?.[1] || 0);
        const initTpl = decodeXmlEntities(stTag.match(/initialization="([^"]+)"/i)?.[1] || '');
        const mediaTpl = decodeXmlEntities(stTag.match(/media="([^"]+)"/i)?.[1] || '');
        if (!segDur || !initTpl || !mediaTpl) return null;

        const reps = [];
        for (const m of setXml.matchAll(/<Representation[^>]*>/gi)) {
            const tag = m[0];
            const id = tag.match(/\bid="([^"]+)"/i)?.[1];
            const bw = Number(tag.match(/\bbandwidth="(\d+)"/i)?.[1] || 0);
            const width = Number(tag.match(/\bwidth="(\d+)"/i)?.[1] || 0);
            const height = Number(tag.match(/\bheight="(\d+)"/i)?.[1] || 0);
            if (id) reps.push({ id, bw, width, height });
        }
        if (!reps.length) return null;
        reps.sort((a, b) => (b.width * b.height - a.width * a.height) || (b.bw - a.bw));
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
        return { initUrl, segUrls, best };
    }

    // ------------------------------------------------------------------
    // Minimal pure-JS ISO BMFF (fMP4) muxer: merges separate video + audio
    // DASH init/media segments into a single universally playable .mp4.
    // ------------------------------------------------------------------
    function readFourCC(bytes, offset) {
        return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    }

    function parseBoxes(bytes, start = 0, end = bytes.length) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const out = [];
        let off = start;
        while (off + 8 <= end) {
            let size = view.getUint32(off, false);
            const type = readFourCC(bytes, off + 4);
            let headerSize = 8;
            if (size === 1 && off + 16 <= end) {
                size = Number(view.getBigUint64(off + 8, false));
                headerSize = 16;
            } else if (size === 0) {
                size = end - off;
            }
            if (size < headerSize || off + size > end) break;
            out.push({ type, start: off, headerSize, payloadStart: off + headerSize, size, end: off + size });
            off += size;
        }
        return out;
    }

    function writeU32(bytes, offset, value) {
        new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).setUint32(offset, value >>> 0, false);
    }

    function makeBox(type, ...chunks) {
        let total = 8;
        for (const c of chunks) total += c.byteLength;
        const out = new Uint8Array(total);
        writeU32(out, 0, total);
        for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
        let off = 8;
        for (const c of chunks) {
            out.set(c, off);
            off += c.byteLength;
        }
        return out;
    }

    function cloneAndSetTrackId(boxPayload, newId, kind) {
        const copy = new Uint8Array(boxPayload);
        const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
        for (const b of parseBoxes(copy)) {
            if (kind === 'trak' && b.type === 'tkhd') {
                const ver = copy[b.payloadStart];
                const idOff = b.payloadStart + 4 + (ver === 1 ? 16 : 8);
                view.setUint32(idOff, newId, false);
            } else if (kind === 'moof' && b.type === 'traf') {
                for (const c of parseBoxes(copy, b.payloadStart, b.end)) {
                    if (c.type === 'tfhd') view.setUint32(c.payloadStart + 4, newId, false);
                }
            }
        }
        return copy;
    }

    function extractFragments(segBytes, trackId) {
        const out = [];
        for (const b of parseBoxes(segBytes)) {
            if (b.type === 'moof') {
                out.push(makeBox('moof', cloneAndSetTrackId(segBytes.subarray(b.payloadStart, b.end), trackId, 'moof')));
            } else if (b.type === 'mdat') {
                out.push(segBytes.subarray(b.start, b.end));
            }
        }
        return out;
    }

    function muxFmp4Parts(vInit, vSegs, aInit, aSegs, durationSec) {
        const vInitTop = parseBoxes(vInit);
        const ftypBox = vInitTop.find((b) => b.type === 'ftyp');
        const vMoovBox = vInitTop.find((b) => b.type === 'moov');
        if (!ftypBox || !vMoovBox) throw new Error('无效的视频初始化分片');

        const vMoovPayload = vInit.subarray(vMoovBox.payloadStart, vMoovBox.end);
        const vMoovChildren = parseBoxes(vMoovPayload);
        const vMvhd = vMoovChildren.find((b) => b.type === 'mvhd');
        const vTrakBox = vMoovChildren.find((b) => b.type === 'trak');
        if (!vMvhd || !vTrakBox) throw new Error('视频 moov 结构不完整');

        const hasAudio = Boolean(aInit && aSegs && aSegs.length);
        let aMoovPayload = null;
        let aMoovChildren = [];
        let aTrakBox = null;
        if (hasAudio) {
            const aMoovBox = parseBoxes(aInit).find((b) => b.type === 'moov');
            if (aMoovBox) {
                aMoovPayload = aInit.subarray(aMoovBox.payloadStart, aMoovBox.end);
                aMoovChildren = parseBoxes(aMoovPayload);
                aTrakBox = aMoovChildren.find((b) => b.type === 'trak') || null;
            }
        }

        // Clone & update mvhd duration + next_track_ID
        const mvhdCopy = new Uint8Array(vMoovPayload.subarray(vMvhd.start, vMvhd.end));
        {
            const dv = new DataView(mvhdCopy.buffer, mvhdCopy.byteOffset, mvhdCopy.byteLength);
            const ver = mvhdCopy[8];
            if (ver === 1) {
                const ts = dv.getUint32(8 + 20, false);
                if (durationSec > 0 && ts > 0) dv.setBigUint64(8 + 24, BigInt(Math.round(durationSec * ts)), false);
            } else {
                const ts = dv.getUint32(8 + 12, false);
                if (durationSec > 0 && ts > 0) dv.setUint32(8 + 16, Math.round(durationSec * ts) >>> 0, false);
            }
            dv.setUint32(mvhdCopy.byteLength - 4, aTrakBox ? 3 : 2, false);
        }

        const moovParts = [mvhdCopy];
        moovParts.push(makeBox('trak', cloneAndSetTrackId(vMoovPayload.subarray(vTrakBox.payloadStart, vTrakBox.end), 1, 'trak')));
        if (aTrakBox) {
            moovParts.push(makeBox('trak', cloneAndSetTrackId(aMoovPayload.subarray(aTrakBox.payloadStart, aTrakBox.end), 2, 'trak')));
        }

        const mvexParts = [];
        const vMvex = vMoovChildren.find((b) => b.type === 'mvex');
        if (vMvex) {
            for (const c of parseBoxes(vMoovPayload, vMvex.payloadStart, vMvex.end)) {
                if (c.type === 'trex') {
                    const trexPayload = new Uint8Array(vMoovPayload.subarray(c.payloadStart, c.end));
                    writeU32(trexPayload, 4, 1);
                    mvexParts.push(makeBox('trex', trexPayload));
                }
            }
        }
        if (aTrakBox) {
            const aMvex = aMoovChildren.find((b) => b.type === 'mvex');
            if (aMvex) {
                for (const c of parseBoxes(aMoovPayload, aMvex.payloadStart, aMvex.end)) {
                    if (c.type === 'trex') {
                        const trexPayload = new Uint8Array(aMoovPayload.subarray(c.payloadStart, c.end));
                        writeU32(trexPayload, 4, 2);
                        mvexParts.push(makeBox('trex', trexPayload));
                    }
                }
            }
        }
        moovParts.push(makeBox('mvex', ...mvexParts));

        const parts = [vInit.subarray(ftypBox.start, ftypBox.end), makeBox('moov', ...moovParts)];
        const maxLen = Math.max(vSegs.length, aTrakBox ? aSegs.length : 0);
        for (let i = 0; i < maxLen; i++) {
            if (i < vSegs.length) parts.push(...extractFragments(vSegs[i], 1));
            if (aTrakBox && i < aSegs.length) parts.push(...extractFragments(aSegs[i], 2));
        }
        return parts;
    }

    function delay(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    async function fetchBytesWithRetry(url, label, allowTrailing404 = false) {
        let lastError = null;
        for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), SEGMENT_TIMEOUT_MS);
            try {
                const res = await fetch(url, { signal: controller.signal });
                if (!res.ok) {
                    if (allowTrailing404 && res.status === 404) {
                        clearTimeout(timer);
                        return null;
                    }
                    const retryable = res.status === 408 || res.status === 429 || res.status >= 500;
                    const err = new Error(`${label} HTTP ${res.status}`);
                    if (!retryable) throw err;
                    throw Object.assign(err, { retryable: true });
                }
                const bytes = new Uint8Array(await res.arrayBuffer());
                clearTimeout(timer);
                return bytes;
            } catch (error) {
                clearTimeout(timer);
                const isTimeout = error?.name === 'AbortError';
                const retryable = isTimeout || error?.retryable || error instanceof TypeError;
                lastError = isTimeout ? new Error(`${label} 请求超时`) : error;
                if (!retryable || attempt >= MAX_RETRIES) {
                    throw lastError;
                }
                await delay(600 * (attempt + 1));
            }
        }
        throw lastError || new Error(`${label} 下载失败`);
    }

    // Shared bounded concurrency pool across video + audio init & media segments
    // so total in-flight requests stay capped at CONCURRENCY.
    async function fetchTracksWithSharedPool(vTrack, aTrack, onItemDone) {
        const jobs = [];
        const vResult = { init: null, segs: new Array(vTrack.segUrls.length) };
        jobs.push({
            url: vTrack.initUrl,
            label: '视频初始化分片',
            allowTrailing404: false,
            save: (bytes) => { vResult.init = bytes; },
        });
        vTrack.segUrls.forEach((url, idx) => {
            jobs.push({
                url,
                label: `视频分片 ${idx}`,
                allowTrailing404: idx === vTrack.segUrls.length - 1 && vTrack.segUrls.length > 1,
                save: (bytes) => { vResult.segs[idx] = bytes; },
            });
        });

        let aResult = null;
        if (aTrack) {
            aResult = { init: null, segs: new Array(aTrack.segUrls.length) };
            jobs.push({
                url: aTrack.initUrl,
                label: '音频初始化分片',
                allowTrailing404: false,
                save: (bytes) => { aResult.init = bytes; },
            });
            aTrack.segUrls.forEach((url, idx) => {
                jobs.push({
                    url,
                    label: `音频分片 ${idx}`,
                    allowTrailing404: idx === aTrack.segUrls.length - 1 && aTrack.segUrls.length > 1,
                    save: (bytes) => { aResult.segs[idx] = bytes; },
                });
            });
        }

        let cursor = 0;
        const poolSize = Math.min(CONCURRENCY, jobs.length);
        async function worker() {
            while (cursor < jobs.length) {
                const job = jobs[cursor++];
                const bytes = await fetchBytesWithRetry(job.url, job.label, job.allowTrailing404);
                job.save(bytes);
                onItemDone();
            }
        }
        await Promise.all(Array.from({ length: poolSize }, () => worker()));

        return {
            videoData: { init: vResult.init, segs: vResult.segs.filter(Boolean) },
            audioData: aResult ? { init: aResult.init, segs: aResult.segs.filter(Boolean) } : null,
        };
    }

    function triggerBlobDownload(blob, filename) {
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = filename;
        link.style.display = 'none';
        document.documentElement.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
    }

    async function downloadVideo({ videoId, account, player, filename, onProgress }) {
        if (!videoId) throw new Error('缺少视频 ID');
        const detected = detectPlayerInfo(player || DEFAULT_PLAYER);
        const useAccount = account || detected.account;
        const usePlayer = player || detected.player;

        const policyKey = await getPolicyKey(useAccount, usePlayer);
        const apiUrl = `https://edge.api.brightcove.com/playback/v1/accounts/${encodeURIComponent(useAccount)}/videos/${encodeURIComponent(videoId)}`;
        const apiRes = await fetch(apiUrl, {
            headers: { Accept: `application/json;pk=${policyKey}` },
        });
        if (!apiRes.ok) throw new Error(`Brightcove 接口 HTTP ${apiRes.status}`);
        const meta = await apiRes.json();
        const sources = Array.isArray(meta?.sources) ? meta.sources : [];
        const dashSource = sources.find((s) => /^https:/i.test(s?.src || '') && /dash/i.test(`${s?.type || ''} ${s?.src || ''}`));
        if (!dashSource) throw new Error('未找到可用的 HTTPS DASH 视频源');

        const mpdRes = await fetch(dashSource.src);
        if (!mpdRes.ok) throw new Error(`DASH 清单 HTTP ${mpdRes.status}`);
        const mpd = await mpdRes.text();

        const baseUrlMatch = mpd.match(/<BaseURL>([^<]+)<\/BaseURL>/i);
        const baseUrl = baseUrlMatch ? decodeXmlEntities(baseUrlMatch[1]) : new URL('.', dashSource.src).href;
        const totalSec = parseIsoDurationSeconds(mpd.match(/mediaPresentationDuration="([^"]+)"/i)?.[1]) || (Number(meta?.duration || 0) / 1000);
        if (!totalSec) throw new Error('无效的视频时长');

        const adaptSets = mpd.match(/<AdaptationSet[\s\S]*?<\/AdaptationSet>/gi) || [];
        const videoSetXml = adaptSets.find((s) => /mimeType="video\/mp4"/i.test(s));
        const audioSetXml = adaptSets.find((s) => /mimeType="audio\/mp4"/i.test(s));
        if (!videoSetXml) throw new Error('未找到 video/mp4 流');

        const vTrack = parseAdaptationSet(videoSetXml, baseUrl, totalSec);
        if (!vTrack) throw new Error('视频分片模板解析失败');
        const aTrack = audioSetXml ? parseAdaptationSet(audioSetXml, baseUrl, totalSec) : null;

        const totalItems = 1 + vTrack.segUrls.length + (aTrack ? 1 + aTrack.segUrls.length : 0);
        let doneItems = 0;
        const report = () => {
            doneItems++;
            if (typeof onProgress === 'function') onProgress(doneItems, totalItems);
        };
        if (typeof onProgress === 'function') onProgress(0, totalItems);

        const { videoData, audioData } = await fetchTracksWithSharedPool(vTrack, aTrack, report);

        const parts = muxFmp4Parts(videoData.init, videoData.segs, audioData?.init || null, audioData?.segs || null, totalSec);
        const blob = new Blob(parts, { type: 'video/mp4' });
        const safeName = sanitizeFilename(filename || `${meta?.name || `hinatazaka46_${videoId}`}.mp4`);
        const finalName = /\.mp4$/i.test(safeName) ? safeName : `${safeName}.mp4`;
        triggerBlobDownload(blob, finalName);
        return { ok: true, filename: finalName, bytes: blob.size };
    }

    // Export for diary-media.js in the same content-script isolated world
    window.__idolBrightcoveVideo = {
        downloadVideo,
        detectPlayerInfo,
        sanitizeSegment,
        sanitizeFilename,
    };

    // ------------------------------------------------------------------
    // FC Movie detail page UI: circular button centered above [一覧に戻る]
    // ------------------------------------------------------------------
    let toastTimer;

    function showToast(message, isError = false) {
        let toast = document.getElementById('idol-batch-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'idol-batch-toast';
            toast.setAttribute('role', 'status');
            document.documentElement.append(toast);
        }
        toast.textContent = message;
        toast.classList.toggle('is-error', isError);
        toast.classList.add('is-visible');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 5000);
    }

    function injectFcMovieStyles() {
        const parent = document.head || document.documentElement;
        if (!parent || document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
            .idol-fcmovie-dl-wrap {
                display: flex !important;
                justify-content: center !important;
                align-items: center !important;
                margin: 24px auto 14px !important;
                width: 100% !important;
            }
            .idol-fcmovie-dl-wrap.is-sakura {
                margin: 26px auto 6px !important;
            }
            .idol-fcmovie-dl-btn {
                appearance: none !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                min-width: 44px !important;
                height: 44px !important;
                padding: 0 10px !important;
                margin: 0 !important;
                border-radius: 999px !important;
                border: 1px solid #cceae3 !important;
                background: #ffffff !important;
                color: #4ea899 !important;
                font: 600 12px/1 system-ui, -apple-system, "Segoe UI", sans-serif !important;
                font-variant-numeric: tabular-nums !important;
                box-shadow: 0 3px 10px rgba(78, 168, 153, 0.14) !important;
                cursor: pointer !important;
                box-sizing: border-box !important;
                transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease !important;
            }
            .idol-fcmovie-dl-btn:hover:not([disabled]):not(.is-done):not(.is-error) {
                background: #f2fbf9 !important;
                border-color: #9ad7c9 !important;
                color: #368d7f !important;
            }
            .idol-fcmovie-dl-btn.is-sakura {
                border-color: #e3cfd6 !important;
                color: #8c6976 !important;
                box-shadow: 0 3px 10px rgba(140, 105, 118, 0.14) !important;
            }
            .idol-fcmovie-dl-btn.is-sakura:hover:not([disabled]):not(.is-done):not(.is-error) {
                background: #fdf6f8 !important;
                border-color: #d6a3b5 !important;
                color: #b05978 !important;
            }
            .idol-fcmovie-dl-btn[disabled] {
                cursor: default !important;
                padding: 0 14px !important;
            }
            .idol-fcmovie-dl-btn.is-done {
                background: #eef8f3 !important;
                border-color: #9ad2b6 !important;
                color: #2f7d57 !important;
            }
            .idol-fcmovie-dl-btn.is-error {
                background: #fdf2f2 !important;
                border-color: #e4bebe !important;
                color: #b45353 !important;
            }
            #idol-batch-toast {
                position: fixed !important;
                left: 50% !important;
                bottom: 28px !important;
                transform: translate(-50%, 10px) !important;
                z-index: 2147483647 !important;
                padding: 10px 18px !important;
                border-radius: 999px !important;
                background: rgba(34, 40, 49, 0.92) !important;
                color: #ffffff !important;
                font: 500 13px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif !important;
                box-shadow: 0 6px 20px rgba(0, 0, 0, 0.2) !important;
                pointer-events: none !important;
                opacity: 0 !important;
                transition: opacity 0.2s ease, transform 0.2s ease !important;
                white-space: nowrap !important;
            }
            #idol-batch-toast.is-visible {
                opacity: 1 !important;
                transform: translate(-50%, 0) !important;
            }
            #idol-batch-toast.is-error {
                background: rgba(153, 45, 45, 0.94) !important;
            }
        `;
        parent.append(style);
    }

    function createFcMovieButton({ videoEl, titleText, fallbackPrefix, extraClass = '' }) {
        const wrap = document.createElement('div');
        wrap.className = `idol-fcmovie-dl-wrap${extraClass ? ` ${extraClass}` : ''}`;
        wrap.setAttribute(MOUNT_ATTR, '1');

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `idol-fcmovie-dl-btn${extraClass ? ` ${extraClass}` : ''}`;
        btn.title = '下载视频 (.mp4)';
        btn.setAttribute('aria-label', '下载视频 (.mp4)');
        btn.innerHTML = ICON_DOWNLOAD;

        btn.addEventListener('click', async (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (btn.disabled) return;

            const videoId = videoEl.getAttribute('data-video-id') || '';
            const detected = detectPlayerInfo(DEFAULT_PLAYER);
            const account = videoEl.getAttribute('data-account') || detected.account;
            const player = videoEl.getAttribute('data-player') || detected.player;
            const postId = location.pathname.match(/\/detail\/(\d+)/)?.[1] || videoId;
            const filename = `${sanitizeSegment(titleText || `${fallbackPrefix}_${postId}`, 90)}.mp4`;

            btn.disabled = true;
            btn.classList.remove('is-done', 'is-error');
            btn.textContent = '0/?';

            try {
                const res = await downloadVideo({
                    videoId,
                    account,
                    player,
                    filename,
                    onProgress: (done, total) => {
                        btn.textContent = `${done}/${total}`;
                    },
                });
                btn.disabled = false;
                btn.classList.add('is-done');
                btn.innerHTML = ICON_DONE;
                const mb = (res.bytes / (1024 * 1024)).toFixed(1);
                showToast(`视频已保存（${mb} MB）`);
                setTimeout(() => {
                    btn.classList.remove('is-done');
                    btn.innerHTML = ICON_DOWNLOAD;
                }, 5000);
            } catch (error) {
                btn.disabled = false;
                btn.classList.add('is-error');
                btn.innerHTML = ICON_DOWNLOAD;
                showToast(String(error?.message || '视频下载失败'), true);
                setTimeout(() => btn.classList.remove('is-error'), 5000);
            }
        });

        wrap.append(btn);
        return wrap;
    }

    function initHinataFcMovieDetail() {
        if (!location.hostname.includes('hinatazaka46.com')) return;
        if (!location.pathname.startsWith('/s/official/diary/detail/')) return;
        const container = document.querySelector('.l-maincontents--video-detail');
        if (!container) return;
        const videoEl = container.querySelector('#mv_video[data-video-id], [data-video-id]');
        const backBtn = container.querySelector('.backbtn');
        if (!videoEl || !backBtn || container.querySelector(`[${MOUNT_ATTR}]`)) return;

        injectFcMovieStyles();
        const titleText = (container.querySelector('.c-video-detail__title')?.textContent || '').trim();
        backBtn.before(createFcMovieButton({
            videoEl,
            titleText,
            fallbackPrefix: 'hinatazaka46_fcmovie',
        }));
    }

    function initSakuraFcMovieDetail() {
        if (!location.hostname.includes('sakurazaka46.com')) return;
        if (!location.pathname.startsWith('/s/s46/diary/detail/')) return;
        const container = document.querySelector('.video-top.video-details');
        if (!container) return;
        const videoEl = container.querySelector('video-js[data-video-id], [data-video-id]');
        const cardBody = container.querySelector('.wrap-bg');
        if (!videoEl || !cardBody || container.querySelector(`[${MOUNT_ATTR}]`)) return;

        injectFcMovieStyles();
        const titleText = (container.querySelector('.date-title h3.title, .date-title .title')?.textContent || '').trim();
        const anchor = cardBody.querySelector('.fc-lead') || cardBody.querySelector('.com-member-tags') || cardBody.querySelector('.date-title');
        const wrap = createFcMovieButton({
            videoEl,
            titleText,
            fallbackPrefix: 'sakurazaka46_fcmovie',
            extraClass: 'is-sakura',
        });
        if (anchor) anchor.after(wrap);
        else cardBody.append(wrap);
    }

    function initFcMovieDetail() {
        initHinataFcMovieDetail();
        initSakuraFcMovieDetail();
    }

    if (
        location.pathname.startsWith('/s/official/diary/detail/') ||
        location.pathname.startsWith('/s/s46/diary/detail/')
    ) {
        initFcMovieDetail();
        const observer = new MutationObserver(initFcMovieDetail);
        observer.observe(document.documentElement, { childList: true, subtree: true });
        window.addEventListener('load', initFcMovieDetail, { once: true });
    }
})();
