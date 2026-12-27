'use strict';

(() => {
    const MSG_BATCH_DOWNLOAD_ONE = 'idol-batch-download-one';
    const STYLE_ID = 'idol-news-media-style';
    const BOUND_ATTR = 'data-idol-news-img-bound';
    const BATCH_ATTR = 'data-idol-news-batch-mounted';
    const OVERLAY_RE = /copy_overlay|copy_guard|no_copy|protect_overlay/i;
    const THUMB_SEGMENT_RE = /\/\d+_\d+_\d+(\.[a-z0-9]+)$/i;
    const SAKAMICHI_HOST_RE = /(^|\.)(hinatazaka46|sakurazaka46|nogizaka46)\.com$/i;
    const HIDE_DELAY_MS = 2000;
    const DONE_DURATION_MS = 5000;
    const CONCURRENCY = 5;

    const SITE = (() => {
        const h = location.hostname;
        const p = location.pathname;
        if (h.includes('hinatazaka46.com') && p.startsWith('/s/official/news/detail/')) return 'hinata';
        if (h.includes('sakurazaka46.com') && p.startsWith('/s/s46/news/detail/')) return 'sakura';
        if (h.includes('nogizaka46.com') && p.startsWith('/s/n46/news/detail/')) return 'nogi';
        return null;
    })();

    if (!SITE) return;

    const SITE_PREFIX = {
        hinata: 'hinatazaka46',
        sakura: 'sakurazaka46',
        nogi: 'nogizaka46',
    }[SITE];

    const ICON_DOWNLOAD = `
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 4v11"/>
            <path d="M7.5 10.5L12 15l4.5-4.5"/>
            <path d="M5 19h14"/>
        </svg>
    `;

    const ICON_DOWNLOAD_LG = `
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 4v11"/>
            <path d="M7.5 10.5L12 15l4.5-4.5"/>
            <path d="M5 19h14"/>
        </svg>
    `;

    const ICON_DONE = `
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5"/>
        </svg>
    `;

    const ICON_BUSY = `
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <path d="M12 4a8 8 0 1 0 8 8"/>
        </svg>
    `;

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

    function injectStyles() {
        const parent = document.head || document.documentElement;
        if (!parent || document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
            @keyframes idol-news-spin {
                from { transform: rotate(0deg); }
                to { transform: rotate(360deg); }
            }

            /* Image wrapper for single-image hover download button */
            .idol-news-img-wrap {
                position: relative !important;
                display: inline-block !important;
                max-width: 100% !important;
                vertical-align: middle !important;
                line-height: 0 !important;
            }
            .idol-news-img-wrap.is-full {
                display: block !important;
                width: 100% !important;
            }

            /* Single-image hover circular button (Banner-style) */
            .idol-news-single-btn {
                appearance: none !important;
                position: absolute !important;
                right: 12px !important;
                bottom: 12px !important;
                z-index: 40 !important;
                width: 36px !important;
                height: 36px !important;
                padding: 0 !important;
                margin: 0 !important;
                border-radius: 50% !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                cursor: pointer !important;
                backdrop-filter: blur(8px) !important;
                -webkit-backdrop-filter: blur(8px) !important;
                box-shadow: 0 4px 14px rgba(0, 0, 0, 0.16) !important;
                opacity: 0 !important;
                pointer-events: none !important;
                transform: translateY(2px) scale(0.96) !important;
                transition:
                    opacity 0.32s ease,
                    transform 0.25s ease,
                    background-color 0.18s ease,
                    border-color 0.18s ease,
                    color 0.18s ease !important;
                box-sizing: border-box !important;
            }
            .idol-news-single-btn svg {
                display: block !important;
                pointer-events: none !important;
            }
            .idol-news-single-btn.is-visible,
            .idol-news-single-btn.is-busy,
            .idol-news-single-btn.is-done,
            .idol-news-single-btn.is-error {
                opacity: 1 !important;
                pointer-events: auto !important;
                transform: translateY(0) scale(1) !important;
            }
            .idol-news-single-btn.is-busy svg {
                animation: idol-news-spin 0.8s linear infinite !important;
            }
            .idol-news-single-btn.site-hinata {
                background: rgba(255, 255, 255, 0.92) !important;
                border: 1px solid rgba(121, 172, 201, 0.5) !important;
                color: #4f94b6 !important;
            }
            .idol-news-single-btn.site-hinata:hover:not([disabled]):not(.is-done):not(.is-error) {
                background: #ffffff !important;
                border-color: #6cb0cf !important;
                color: #2f7fa6 !important;
            }
            .idol-news-single-btn.site-sakura {
                background: rgba(255, 255, 255, 0.92) !important;
                border: 1px solid rgba(214, 198, 206, 0.95) !important;
                color: #5f4b55 !important;
            }
            .idol-news-single-btn.site-sakura:hover:not([disabled]):not(.is-done):not(.is-error) {
                background: #fff7f9 !important;
                border-color: #e49cb2 !important;
                color: #c25f80 !important;
            }
            .idol-news-single-btn.site-nogi {
                background: rgba(255, 255, 255, 0.92) !important;
                border: 1px solid rgba(129, 41, 144, 0.4) !important;
                color: #812990 !important;
            }
            .idol-news-single-btn.site-nogi:hover:not([disabled]):not(.is-done):not(.is-error) {
                background: #812990 !important;
                border-color: #812990 !important;
                color: #ffffff !important;
            }
            .idol-news-single-btn.is-done {
                background: rgba(238, 248, 243, 0.96) !important;
                border-color: #7cc4a0 !important;
                color: #2f7d57 !important;
            }
            .idol-news-single-btn.is-error {
                background: rgba(253, 242, 242, 0.96) !important;
                border-color: #e09c9c !important;
                color: #b44747 !important;
            }

            /* Batch download button: Hinatazaka46 / Sakurazaka46 */
            .idol-news-batch-btn {
                appearance: none !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                width: 28px !important;
                min-width: 28px !important;
                height: 28px !important;
                padding: 0 !important;
                margin: 0 0 0 10px !important;
                border-radius: 50% !important;
                background: #ffffff !important;
                border: var(--idol-news-border-width, 1px) solid var(--idol-news-accent, #79acc9) !important;
                color: var(--idol-news-icon, #4f94b6) !important;
                font: 600 11px/1 system-ui, -apple-system, "Segoe UI", sans-serif !important;
                font-variant-numeric: tabular-nums !important;
                cursor: pointer !important;
                vertical-align: middle !important;
                flex-shrink: 0 !important;
                box-sizing: border-box !important;
                transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, opacity 0.15s ease !important;
            }
            .idol-news-batch-btn svg {
                width: 15px !important;
                height: 15px !important;
                display: block !important;
            }
            .idol-news-batch-btn:hover:not([disabled]):not(.is-done):not(.is-error) {
                background: var(--idol-news-hover-bg, rgba(0, 0, 0, 0.05)) !important;
            }
            .idol-news-batch-btn[disabled] {
                width: auto !important;
                padding: 0 8px !important;
                border-radius: 999px !important;
                cursor: default !important;
            }
            .idol-news-batch-btn.is-done {
                background: #eef8f3 !important;
                border-color: #7cc4a0 !important;
                color: #2f7d57 !important;
            }
            .idol-news-batch-btn.is-error {
                background: #fdf2f2 !important;
                border-color: #e09c9c !important;
                color: #b44747 !important;
            }

            /* Hinatazaka46 info row alignment */
            .p-article__info.idol-news-host {
                display: flex !important;
                align-items: center !important;
                flex-wrap: wrap !important;
            }
            .p-article__info.idol-news-host > .idol-news-batch-btn {
                margin-left: 10px !important;
            }

            /* Sakurazaka46 info row alignment (override fixed 168px width from common_v22.css) */
            .news-detailcont .col-c.post .title-part.idol-news-host {
                display: flex !important;
                align-items: center !important;
                justify-content: flex-start !important;
                flex-wrap: nowrap !important;
                width: auto !important;
                max-width: 100% !important;
            }
            .news-detailcont .col-c.post .title-part.idol-news-host > .type {
                flex-shrink: 0 !important;
            }
            .news-detailcont .col-c.post .title-part.idol-news-host > .date {
                white-space: nowrap !important;
                flex-shrink: 0 !important;
            }
            .news-detailcont .col-c.post .title-part.idol-news-host > .idol-news-batch-btn {
                margin-left: 10px !important;
            }

            /* Nogizaka46: placed at rightmost post_share slot, pushing share btn + popup left */
            .post_header_in .post_share > .idol-nogi-news-dl-btn {
                appearance: none !important;
                width: 30px !important;
                height: 30px !important;
                min-width: 30px !important;
                padding: 0 !important;
                margin: 0 0 0 10px !important;
                border-radius: 50% !important;
                border: 1px solid var(--idol-nogi-border, #d2d1d9) !important;
                background: var(--idol-nogi-bg, transparent) !important;
                color: var(--idol-nogi-color, inherit) !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                flex-shrink: 0 !important;
                cursor: pointer !important;
                font: 600 11px/1 system-ui, -apple-system, "Segoe UI", sans-serif !important;
                font-variant-numeric: tabular-nums !important;
                box-sizing: border-box !important;
                transition: opacity 0.15s ease, background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease !important;
            }
            .post_header_in .post_share > .idol-nogi-news-dl-btn:hover:not([disabled]):not(.is-done):not(.is-error) {
                opacity: 0.72 !important;
            }
            .post_header_in .post_share > .idol-nogi-news-dl-btn[disabled] {
                width: auto !important;
                padding: 0 8px !important;
                border-radius: 999px !important;
                cursor: default !important;
            }
            .post_header_in .post_share > .idol-nogi-news-dl-btn.is-done {
                border-color: #7cc4a0 !important;
                color: #2f7d57 !important;
                background: rgba(238, 248, 243, 0.92) !important;
            }
            .post_header_in .post_share > .idol-nogi-news-dl-btn.is-error {
                border-color: #e09c9c !important;
                color: #b44747 !important;
                background: rgba(253, 242, 242, 0.92) !important;
            }
            .post_header_in .post_share > .idol-nogi-news-dl-btn svg {
                width: 15px !important;
                height: 15px !important;
                display: block !important;
            }
            @media screen and (min-width: 768px) {
                .post_header_in .post_share > .idol-nogi-news-dl-btn {
                    width: 36px !important;
                    height: 36px !important;
                    min-width: 36px !important;
                }
                .post_header_in .post_share > .idol-nogi-news-dl-btn svg {
                    width: 17px !important;
                    height: 17px !important;
                }
            }
            /* Keep Nogizaka46 share popup from overlapping the download button */
            .post_header_in .post_share .list {
                margin-right: 12px !important;
            }

            /* Shared toast */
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

    function sanitizeSegment(raw, maxLen = 80) {
        let s = String(raw || '')
            .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
            .replace(/\s+/g, ' ')
            .trim()
            .replace(/[. ]+$/, '');
        if (!s) return 'untitled';
        if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(s)) s = `_${s}`;
        if (s.length > maxLen) s = s.slice(0, maxLen).replace(/[. ]+$/, '') || 'untitled';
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

    function toOriginalImageUrl(url) {
        try {
            const parsed = new URL(url, location.href);
            if (!SAKAMICHI_HOST_RE.test(parsed.hostname)) return parsed.href;
            parsed.pathname = parsed.pathname.replace(THUMB_SEGMENT_RE, '$1');
            return parsed.href;
        } catch {
            return url;
        }
    }

    function getBasename(url) {
        try {
            const parts = new URL(url, location.href).pathname.split('/').filter(Boolean);
            const raw = parts[parts.length - 1] || 'image.jpg';
            try {
                return decodeURIComponent(raw);
            } catch {
                return raw;
            }
        } catch {
            return 'image.jpg';
        }
    }

    function padIndex(index, total) {
        const width = Math.max(2, String(total).length);
        return String(index + 1).padStart(width, '0');
    }

    function getNewsId() {
        const m = location.pathname.match(/\/news\/detail\/([^/?#]+)/);
        return m ? m[1] : 'news';
    }

    function getSiteConfig() {
        if (SITE === 'hinata') {
            return {
                body: document.querySelector('.l-maincontents--news-detail .p-article__text'),
                title: (document.querySelector('.l-maincontents--news-detail .c-article__title')?.textContent || '').trim(),
                infoRow: document.querySelector('.l-maincontents--news-detail .p-article__info'),
                categoryEl: document.querySelector('.l-maincontents--news-detail .c-news__category'),
            };
        }
        if (SITE === 'sakura') {
            return {
                body: document.querySelector('.news-detailcont .col-c.post .article'),
                title: (document.querySelector('.news-detailcont .col-c.post .lead')?.textContent || '').trim(),
                infoRow: document.querySelector('.news-detailcont .col-c.post .title-part'),
                categoryEl: document.querySelector('.news-detailcont .col-c.post .title-part .type'),
            };
        }
        return {
            body: document.querySelector('article.post_body .post_body_in'),
            title: (document.querySelector('.post_header_in h1')?.textContent || '').trim(),
            shareBox: document.querySelector('.post_header_in .post_share'),
            shareBtn: document.querySelector('.post_header_in .post_share .btn'),
        };
    }

    function collectImages(body) {
        if (!body) return [];
        const imgs = [...body.querySelectorAll('img')];
        const seen = new Set();
        const items = [];
        for (const img of imgs) {
            if (img.classList.contains('cover_png')) continue;
            const raw = img.getAttribute('src') || img.currentSrc || '';
            if (!raw || raw.startsWith('data:') || OVERLAY_RE.test(raw)) continue;
            let fallbackUrl;
            try {
                fallbackUrl = new URL(raw, location.href).href;
            } catch {
                continue;
            }
            if (!/^https?:/i.test(fallbackUrl)) continue;
            if (/\.svg(\?|$)/i.test(fallbackUrl)) continue;
            const url = toOriginalImageUrl(fallbackUrl);
            if (seen.has(url)) continue;
            seen.add(url);
            items.push({ img, url, fallbackUrl, basename: sanitizeFilename(getBasename(url)) });
        }
        return items;
    }

    function attachSingleHoverButton(entry) {
        const { img, url, fallbackUrl, basename } = entry;
        if (img.hasAttribute(BOUND_ATTR)) return;
        img.setAttribute(BOUND_ATTR, '1');

        let wrap = img.closest('.idol-news-img-wrap');
        if (!wrap) {
            wrap = document.createElement('span');
            wrap.className = 'idol-news-img-wrap';
            const attrWidth = (img.getAttribute('width') || '').trim();
            const styleWidth = img.style?.width || '';
            if (attrWidth === '100%' || styleWidth === '100%') {
                wrap.classList.add('is-full');
            }
            img.before(wrap);
            wrap.append(img);
        }

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `idol-news-single-btn site-${SITE}`;
        btn.title = `下载原图 (${basename})`;
        btn.setAttribute('aria-label', btn.title);
        btn.innerHTML = ICON_DOWNLOAD_LG;

        let hideTimer = null;
        let resetTimer = null;
        let hovering = false;

        function clearHide() {
            if (hideTimer != null) {
                clearTimeout(hideTimer);
                hideTimer = null;
            }
        }
        function show() {
            hovering = true;
            clearHide();
            btn.classList.add('is-visible');
        }
        function scheduleHide() {
            hovering = false;
            clearHide();
            hideTimer = setTimeout(() => {
                hideTimer = null;
                if (!hovering && !btn.classList.contains('is-busy') && !btn.classList.contains('is-done')) {
                    btn.classList.remove('is-visible');
                }
            }, HIDE_DELAY_MS);
        }

        wrap.addEventListener('pointerenter', show);
        wrap.addEventListener('pointerleave', scheduleHide);
        btn.addEventListener('pointerenter', show);

        for (const evType of ['pointerdown', 'mousedown', 'touchstart']) {
            btn.addEventListener(evType, (e) => e.stopPropagation());
        }

        btn.addEventListener('click', async (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (btn.disabled) return;
            btn.disabled = true;
            clearHide();
            clearTimeout(resetTimer);
            btn.classList.remove('is-done', 'is-error');
            btn.classList.add('is-busy', 'is-visible');
            btn.innerHTML = ICON_BUSY;

            try {
                const res = await chrome.runtime.sendMessage({
                    type: MSG_BATCH_DOWNLOAD_ONE,
                    url,
                    fallbackUrl,
                    folder: '',
                    filename: basename,
                });
                btn.disabled = false;
                btn.classList.remove('is-busy');
                if (res?.ok) {
                    btn.classList.add('is-done');
                    btn.innerHTML = ICON_DONE;
                    resetTimer = setTimeout(() => {
                        btn.classList.remove('is-done');
                        btn.innerHTML = ICON_DOWNLOAD_LG;
                        if (!hovering) scheduleHide();
                    }, DONE_DURATION_MS);
                } else {
                    btn.classList.add('is-error');
                    btn.innerHTML = ICON_DOWNLOAD_LG;
                    showToast(String(res?.error || '下载失败'), true);
                    resetTimer = setTimeout(() => {
                        btn.classList.remove('is-error');
                        if (!hovering) scheduleHide();
                    }, 2500);
                }
            } catch (error) {
                btn.disabled = false;
                btn.classList.remove('is-busy');
                btn.classList.add('is-error');
                btn.innerHTML = ICON_DOWNLOAD_LG;
                showToast(String(error?.message || '下载失败'), true);
                resetTimer = setTimeout(() => {
                    btn.classList.remove('is-error');
                    if (!hovering) scheduleHide();
                }, 2500);
            }
        });

        wrap.append(btn);
    }

    async function runBatchDownload(btn, cfg, entries) {
        const newsId = getNewsId();
        const folder = sanitizeSegment(`${SITE_PREFIX}_news_${newsId}_${cfg.title}`, 90);
        const total = entries.length;
        let completed = 0;
        let okCount = 0;
        let failCount = 0;
        let cursor = 0;

        btn.disabled = true;
        btn.classList.remove('is-done', 'is-error');
        btn.textContent = `0/${total}`;

        async function worker() {
            while (cursor < total) {
                const idx = cursor++;
                const item = entries[idx];
                const filename = sanitizeFilename(`${padIndex(idx, total)}_${item.basename}`);
                try {
                    const res = await chrome.runtime.sendMessage({
                        type: MSG_BATCH_DOWNLOAD_ONE,
                        url: item.url,
                        fallbackUrl: item.fallbackUrl,
                        folder,
                        filename,
                    });
                    if (res?.ok) okCount++;
                    else failCount++;
                } catch {
                    failCount++;
                }
                completed++;
                btn.textContent = `${completed}/${total}`;
            }
        }

        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, total) }, () => worker()));

        btn.disabled = false;
        if (failCount === 0) {
            btn.classList.add('is-done');
            btn.innerHTML = ICON_DONE;
            showToast(`已完成 ${okCount}/${total} 图片保存`);
        } else if (okCount > 0) {
            btn.classList.add('is-error');
            btn.innerHTML = ICON_DOWNLOAD;
            showToast(`已完成 ${okCount}/${total} 图片保存（${failCount} 失败）`, true);
        } else {
            btn.classList.add('is-error');
            btn.innerHTML = ICON_DOWNLOAD;
            showToast('图片保存失败', true);
        }
        setTimeout(() => {
            btn.classList.remove('is-done', 'is-error');
            btn.innerHTML = ICON_DOWNLOAD;
        }, DONE_DURATION_MS);
    }

    function rgbToTint(rgbStr, alpha = 0.12) {
        const m = String(rgbStr || '').match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
        if (!m) return 'rgba(0, 0, 0, 0.05)';
        return `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${alpha})`;
    }

    function mountBatchButton(cfg, entries) {
        if (document.querySelector(`[${BATCH_ATTR}]`)) return;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute(BATCH_ATTR, '1');
        btn.title = `批量下载本篇 ${entries.length} 张原图`;
        btn.setAttribute('aria-label', btn.title);
        btn.innerHTML = ICON_DOWNLOAD;
        btn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!btn.disabled) runBatchDownload(btn, cfg, entries);
        });

        if (SITE === 'hinata') {
            if (!cfg.infoRow) return;
            btn.className = 'idol-news-batch-btn';
            if (cfg.categoryEl) {
                const cs = getComputedStyle(cfg.categoryEl);
                const borderColor = cs.borderColor && cs.borderColor !== 'rgba(0, 0, 0, 0)' ? cs.borderColor : cs.color;
                const textColor = cs.color || borderColor;
                const borderWidth = cs.borderTopWidth && parseFloat(cs.borderTopWidth) > 0 ? cs.borderTopWidth : '1px';
                btn.style.setProperty('--idol-news-border-width', borderWidth);
                btn.style.setProperty('--idol-news-accent', borderColor);
                btn.style.setProperty('--idol-news-icon', textColor);
                btn.style.setProperty('--idol-news-hover-bg', rgbToTint(borderColor, 0.14));
                const h = Math.round(cfg.categoryEl.getBoundingClientRect().height);
                if (h >= 22 && h <= 34) {
                    btn.style.setProperty('width', `${h}px`, 'important');
                    btn.style.setProperty('min-width', `${h}px`, 'important');
                    btn.style.setProperty('height', `${h}px`, 'important');
                }
            }
            cfg.infoRow.classList.add('idol-news-host');
            cfg.infoRow.append(btn);
            return;
        }

        if (SITE === 'sakura') {
            if (!cfg.infoRow) return;
            btn.className = 'idol-news-batch-btn';
            if (cfg.categoryEl) {
                const cs = getComputedStyle(cfg.categoryEl);
                const accent = cs.borderBottomColor || '#f19db5';
                btn.style.setProperty('--idol-news-border-width', '1.5px');
                btn.style.setProperty('--idol-news-accent', accent);
                btn.style.setProperty('--idol-news-icon', '#3e3a39');
                btn.style.setProperty('--idol-news-hover-bg', rgbToTint(accent, 0.22));
            }
            cfg.infoRow.classList.add('idol-news-host');
            cfg.infoRow.append(btn);
            return;
        }

        if (SITE === 'nogi') {
            if (!cfg.shareBox) return;
            btn.className = 'idol-nogi-news-dl-btn';
            if (cfg.shareBtn) {
                const cs = getComputedStyle(cfg.shareBtn);
                if (cs.borderColor) btn.style.setProperty('--idol-nogi-border', cs.borderColor);
                if (cs.color) btn.style.setProperty('--idol-nogi-color', cs.color);
                if (cs.backgroundColor) btn.style.setProperty('--idol-nogi-bg', cs.backgroundColor);
            }
            // .post_share uses flex-direction: row-reverse, so prepending places this button at the
            // rightmost slot and pushes the share button and its popup list to the left.
            cfg.shareBox.prepend(btn);
        }
    }

    function init() {
        const cfg = getSiteConfig();
        const entries = collectImages(cfg.body);
        if (!entries.length) return;
        injectStyles();
        for (const entry of entries) {
            attachSingleHoverButton(entry);
        }
        mountBatchButton(cfg, entries);
    }

    init();
    const observer = new MutationObserver(init);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    window.addEventListener('load', init, { once: true });
})();
