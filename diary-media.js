'use strict';

(() => {
    const MSG_DOWNLOAD = 'idol-diary-download';
    const MSG_OPEN_TABS = 'idol-diary-open-tabs';
    const STYLE_ID = 'idol-diary-media-style';
    const ATTACHED_ATTR = 'data-idol-media-attached';
    const OVERLAY_RE = /copy_overlay|copy_guard|no_copy|protect_overlay/i;
    const THUMB_SEGMENT_RE = /\/\d+_\d+_\d+(\.[a-z0-9]+)$/i;
    const SAKAMICHI_HOST_RE = /(^|\.)(hinatazaka46|sakurazaka46)\.com$/i;

    const SITE_CONFIG = location.hostname.includes('hinatazaka46.com')
        ? {
              prefix: 'hinatazaka46',
              cardSelector: '.p-managerdiary-article',
              sliderSelector: '.js-managerdiary-slider',
              likeRowSelector: '.c-managerdiary-article-iine',
              idSelector: '.js-managerdiary-iine[data-id]',
          }
        : {
              prefix: 'sakurazaka46',
              cardSelector: 'li.list',
              sliderSelector: '.js-managerdiary-slider',
              likeRowSelector: '.list-iine',
              idSelector: '.iine[data-id]',
          };

    const ICON_DOWNLOAD_ONE = `
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 4v11"/>
            <path d="M7.5 10.5L12 15l4.5-4.5"/>
            <path d="M5 19h14"/>
        </svg>
    `;

    // Stacked double downward arrows for downloading all images in the post.
    const ICON_DOWNLOAD_ALL = `
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3v9"/>
            <path d="M8 8.5L12 12.5l4-4"/>
            <path d="M7.5 13.5L12 18l4.5-4.5"/>
            <path d="M5 20.5h14"/>
        </svg>
    `;

    const ICON_OPEN_ALL = `
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M14 4h6v6"/>
            <path d="M10 14L20 4"/>
            <path d="M19 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/>
        </svg>
    `;

    const ICON_DONE = `
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5"/>
        </svg>
    `;

    function injectStyles() {
        const parent = document.head || document.documentElement;
        if (!parent || document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
            ${SITE_CONFIG.likeRowSelector}[${ATTACHED_ATTR}] {
                display: flex !important;
                align-items: center !important;
                gap: 6px !important;
                width: 100% !important;
                box-sizing: border-box !important;
            }
            .idol-diary-actions {
                margin-left: auto !important;
                display: inline-flex !important;
                align-items: center !important;
                gap: 2px !important;
                flex-shrink: 0 !important;
            }
            .idol-diary-btn {
                appearance: none !important;
                border: 0 !important;
                background: transparent !important;
                padding: 5px !important;
                margin: 0 !important;
                border-radius: 6px !important;
                color: #7a7a7a !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                cursor: pointer !important;
                line-height: 1 !important;
                transition: background-color 0.15s ease, color 0.15s ease !important;
            }
            .idol-diary-btn:hover {
                background: rgba(0, 0, 0, 0.06) !important;
                color: #4f4f4f !important;
            }
            .idol-diary-btn:active {
                background: rgba(0, 0, 0, 0.1) !important;
            }
            .idol-diary-btn[disabled] {
                opacity: 0.45 !important;
                cursor: default !important;
            }
            .idol-diary-btn.is-done {
                color: #4d7c66 !important;
            }
            .idol-diary-btn.is-error {
                color: #b45353 !important;
            }
            .idol-diary-btn.is-progress {
                font: 600 11px/1 system-ui, -apple-system, "Segoe UI", sans-serif !important;
                font-variant-numeric: tabular-nums !important;
                padding: 5px 6px !important;
                opacity: 0.9 !important;
            }
        `;
        parent.append(style);
    }

    function toOriginalImageUrl(url) {
        try {
            const parsed = new URL(url);
            if (!SAKAMICHI_HOST_RE.test(parsed.hostname)) return url;
            const nextPath = parsed.pathname.replace(THUMB_SEGMENT_RE, '$1');
            if (nextPath !== parsed.pathname) {
                parsed.pathname = nextPath;
                return parsed.href;
            }
            return url;
        } catch {
            return url;
        }
    }

    function isValidPhotoImg(img) {
        if (!img) return false;
        if (img.classList.contains('cover_png')) return false;
        const src = img.currentSrc || img.getAttribute('src') || img.getAttribute('data-lazy') || '';
        if (!src || src.startsWith('data:') || OVERLAY_RE.test(src)) return false;
        try {
            const url = new URL(src, location.href);
            return url.protocol === 'https:' || url.protocol === 'http:';
        } catch {
            return false;
        }
    }

    function getImageEntry(img) {
        const src = img.currentSrc || img.getAttribute('src') || img.getAttribute('data-lazy') || '';
        const thumbUrl = new URL(src, location.href).href;
        const originalUrl = toOriginalImageUrl(thumbUrl);
        return { originalUrl, fallbackUrl: thumbUrl };
    }

    function getCardImages(card) {
        const container = card.querySelector(SITE_CONFIG.sliderSelector);
        if (!container || container.classList.contains('js-manager-video') || container.classList.contains('manager-video') || container.hasAttribute('data-video-id')) return [];
        const slideImgs = [...container.querySelectorAll('.slick-slide:not(.slick-cloned) img')];
        const candidates = slideImgs.length > 0 ? slideImgs : [...container.querySelectorAll('img')];
        const seen = new Set();
        const entries = [];
        for (const img of candidates) {
            if (!isValidPhotoImg(img)) continue;
            const entry = getImageEntry(img);
            if (!seen.has(entry.originalUrl)) {
                seen.add(entry.originalUrl);
                entries.push(entry);
            }
        }
        return entries;
    }

    function getCurrentImageInfo(card, entries) {
        if (!entries.length) return null;
        const container = card.querySelector(SITE_CONFIG.sliderSelector);
        const activeImg = container?.querySelector(
            '.slick-slide.slick-current:not(.slick-cloned) img, .slick-slide.slick-active:not(.slick-cloned) img',
        );
        if (activeImg && isValidPhotoImg(activeImg)) {
            const active = getImageEntry(activeImg);
            const idx = entries.findIndex((e) => e.originalUrl === active.originalUrl);
            if (idx !== -1) return { entry: entries[idx], index: idx };
            return { entry: active, index: 0 };
        }
        return { entry: entries[0], index: 0 };
    }

    function getExtensionFromUrl(url) {
        try {
            const match = new URL(url).pathname.match(/\.(jpe?g|png|webp|gif)$/i);
            return match ? `.${match[1].toLowerCase().replace('jpeg', 'jpg')}` : '.jpg';
        } catch {
            return '.jpg';
        }
    }

    function getExtensionFromMime(mime) {
        const value = String(mime || '').toLowerCase();
        if (value.includes('png')) return '.png';
        if (value.includes('webp')) return '.webp';
        if (value.includes('gif')) return '.gif';
        if (value.includes('jpeg') || value.includes('jpg')) return '.jpg';
        return '';
    }

    function getPostId(card, fallbackIndex) {
        const el = card.querySelector(SITE_CONFIG.idSelector);
        const raw = el?.getAttribute('data-id') || '';
        return raw.replace(/[^a-zA-Z0-9_-]/g, '') || `post${fallbackIndex + 1}`;
    }

    function buildFilename(postId, imgUrl, index, total, mime = '') {
        const ext = getExtensionFromMime(mime) || getExtensionFromUrl(imgUrl);
        if (total <= 1) return `${SITE_CONFIG.prefix}_${postId}${ext}`;
        const width = Math.max(2, String(total).length);
        const seq = String(index + 1).padStart(width, '0');
        return `${SITE_CONFIG.prefix}_${postId}_${seq}${ext}`;
    }

    function delay(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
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
        setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    }

    async function fetchBestBlob(entry) {
        const candidates = entry.originalUrl !== entry.fallbackUrl
            ? [entry.originalUrl, entry.fallbackUrl]
            : [entry.originalUrl];
        let lastError = null;
        for (const url of candidates) {
            try {
                const res = await fetch(url, { credentials: 'include' });
                if (!res.ok) {
                    lastError = new Error(`HTTP ${res.status}`);
                    continue;
                }
                const blob = await res.blob();
                if (!blob || blob.size === 0) {
                    lastError = new Error('Empty image blob');
                    continue;
                }
                return { blob, url };
            } catch (error) {
                lastError = error;
            }
        }
        throw lastError || new Error('Fetch failed');
    }

    // Download via same-origin fetch + blob anchor first so filenames are preserved
    // and external download managers (e.g. IDM) do not override them.
    async function downloadEntries(postId, targets, totalCount) {
        const fallbackItems = [];
        let okCount = 0;

        for (let i = 0; i < targets.length; i++) {
            const { entry, index } = targets[i];
            try {
                const { blob, url } = await fetchBestBlob(entry);
                const filename = buildFilename(postId, url, index, totalCount, blob.type);
                triggerBlobDownload(blob, filename);
                okCount++;
                if (i < targets.length - 1) await delay(150);
            } catch {
                fallbackItems.push({
                    url: entry.originalUrl,
                    fallbackUrl: entry.fallbackUrl,
                    filename: buildFilename(postId, entry.originalUrl, index, totalCount),
                });
            }
        }

        if (fallbackItems.length) {
            const res = await chrome.runtime.sendMessage({
                type: MSG_DOWNLOAD,
                items: fallbackItems,
            });
            if (res?.ok) okCount += res.count || fallbackItems.length;
            else if (!okCount) return res;
        }

        return { ok: okCount > 0, count: okCount };
    }

    function flashButton(btn, originalHtml, ok, errorTitle) {
        const originalTitle = btn.dataset.baseTitle || btn.title;
        btn.disabled = false;
        btn.classList.remove('is-done', 'is-error');
        if (ok) {
            btn.classList.add('is-done');
            btn.innerHTML = ICON_DONE;
        } else {
            btn.classList.add('is-error');
            if (errorTitle) btn.title = errorTitle;
        }
        setTimeout(() => {
            btn.classList.remove('is-done', 'is-error');
            btn.innerHTML = originalHtml;
            btn.title = originalTitle;
        }, 1600);
    }

    function createIconButton(html, title, onClick) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'idol-diary-btn';
        btn.title = title;
        btn.dataset.baseTitle = title;
        btn.setAttribute('aria-label', title);
        btn.innerHTML = html;
        btn.addEventListener('click', async (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (btn.disabled) return;
            btn.disabled = true;
            try {
                const res = await onClick();
                flashButton(btn, html, Boolean(res?.ok), res?.error || '操作失败');
            } catch (error) {
                flashButton(btn, html, false, String(error?.message || '操作失败'));
            }
        });
        return btn;
    }

    function getPostDateTag(card) {
        const raw = card.querySelector('.c-managerdiary-article__date, time, [class*="date"]')?.textContent || '';
        const m = raw.match(/(\d{4})[.\/年-](\d{1,2})[.\/月-](\d{1,2})/);
        if (!m) return '';
        return `${m[1]}${m[2].padStart(2, '0')}${m[3].padStart(2, '0')}`;
    }

    function enhanceCard(card, cardIndex) {
        const likeRow = card.querySelector(SITE_CONFIG.likeRowSelector);
        if (!likeRow || likeRow.hasAttribute(ATTACHED_ATTR)) return;

        const entries = getCardImages(card);
        const videoEl = card.querySelector('.js-manager-video[data-video-id], .manager-video[data-video-id], [data-video-id]');
        if (!entries.length && !videoEl) return;

        likeRow.setAttribute(ATTACHED_ATTR, '1');
        const postId = getPostId(card, cardIndex);

        const actions = document.createElement('span');
        actions.className = 'idol-diary-actions';

        // Video post (Brightcove) download button.
        if (videoEl && !entries.length && window.__idolBrightcoveVideo) {
            const videoId = videoEl.getAttribute('data-video-id') || '';
            const dateTag = getPostDateTag(card);
            const filename = dateTag
                ? `${SITE_CONFIG.prefix}_${postId}_${dateTag}.mp4`
                : `${SITE_CONFIG.prefix}_${postId}.mp4`;
            const title = '下载视频 (.mp4)';
            const videoBtn = document.createElement('button');
            videoBtn.type = 'button';
            videoBtn.className = 'idol-diary-btn';
            videoBtn.title = title;
            videoBtn.setAttribute('aria-label', title);
            videoBtn.innerHTML = ICON_DOWNLOAD_ONE;
            videoBtn.addEventListener('click', async (event) => {
                event.preventDefault();
                event.stopPropagation();
                if (videoBtn.disabled) return;
                videoBtn.disabled = true;
                videoBtn.classList.remove('is-done', 'is-error');
                videoBtn.classList.add('is-progress');
                videoBtn.textContent = '0/?';
                try {
                    const fallbackPlayer = SITE_CONFIG.prefix === 'hinatazaka46' ? 'HkWhLTGGO' : 'HJGbcu42b';
                    const detected = window.__idolBrightcoveVideo.detectPlayerInfo(fallbackPlayer);
                    await window.__idolBrightcoveVideo.downloadVideo({
                        videoId,
                        account: videoEl.getAttribute('data-account') || detected.account,
                        player: videoEl.getAttribute('data-player') || detected.player,
                        filename,
                        onProgress: (done, total) => {
                            videoBtn.textContent = `${done}/${total}`;
                        },
                    });
                    videoBtn.disabled = false;
                    videoBtn.classList.remove('is-progress');
                    videoBtn.classList.add('is-done');
                    videoBtn.innerHTML = ICON_DONE;
                    setTimeout(() => {
                        videoBtn.classList.remove('is-done');
                        videoBtn.innerHTML = ICON_DOWNLOAD_ONE;
                        videoBtn.title = title;
                    }, 5000);
                } catch (error) {
                    videoBtn.disabled = false;
                    videoBtn.classList.remove('is-progress');
                    videoBtn.classList.add('is-error');
                    videoBtn.innerHTML = ICON_DOWNLOAD_ONE;
                    videoBtn.title = String(error?.message || '视频下载失败');
                    setTimeout(() => {
                        videoBtn.classList.remove('is-error');
                        videoBtn.title = title;
                    }, 3000);
                }
            });
            actions.append(videoBtn);
            likeRow.append(actions);
            return;
        }

        if (!entries.length) return;

        // Single / current image download button.
        const singleTitle = entries.length > 1 ? '下载当前原图' : '下载原图';
        const singleBtn = createIconButton(ICON_DOWNLOAD_ONE, singleTitle, () => {
            const currentEntries = getCardImages(card);
            const current = getCurrentImageInfo(card, currentEntries);
            if (!current) return { ok: false, error: '未找到可下载的图片' };
            return downloadEntries(postId, [current], currentEntries.length);
        });
        actions.append(singleBtn);

        // Multi-image download-all button.
        if (entries.length > 1) {
            const allTitle = `下载全部 ${entries.length} 张原图`;
            const allBtn = createIconButton(ICON_DOWNLOAD_ALL, allTitle, () => {
                const currentEntries = getCardImages(card);
                if (!currentEntries.length) return { ok: false, error: '未找到可下载的图片' };
                const targets = currentEntries.map((entry, index) => ({ entry, index }));
                return downloadEntries(postId, targets, currentEntries.length);
            });
            actions.append(allBtn);
        }

        // Open all original images in new tabs button.
        const openTitle = entries.length > 1 ? `在新标签页打开全部 ${entries.length} 张原图` : '在新标签页打开原图';
        const openBtn = createIconButton(ICON_OPEN_ALL, openTitle, () => {
            const currentEntries = getCardImages(card);
            if (!currentEntries.length) return { ok: false, error: '未找到图片' };
            return chrome.runtime.sendMessage({
                type: MSG_OPEN_TABS,
                urls: currentEntries.map((e) => e.originalUrl),
            });
        });
        actions.append(openBtn);

        likeRow.append(actions);
    }

    function scan() {
        injectStyles();
        const cards = document.querySelectorAll(SITE_CONFIG.cardSelector);
        cards.forEach((card, index) => enhanceCard(card, index));
    }

    let scanScheduled = false;
    function scheduleScan() {
        if (scanScheduled) return;
        scanScheduled = true;
        requestAnimationFrame(() => {
            scanScheduled = false;
            scan();
        });
    }

    scan();

    const observer = new MutationObserver(scheduleScan);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    window.addEventListener('load', scan, { once: true });
})();
