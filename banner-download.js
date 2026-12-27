'use strict';

(() => {
    const MSG_BANNER_DOWNLOAD = 'idol-banner-download';
    const STYLE_ID = 'idol-banner-download-style';
    const BOUND_ATTR = 'data-idol-banner-bound';
    const HIDE_DELAY_MS = 2000;
    const DONE_DURATION_MS = 5000;
    const HOST = location.hostname;
    const PATH = location.pathname;

    const SITE = (() => {
        if (HOST.includes('hinatazaka46.com')) {
            if (PATH !== '/' && PATH !== '/s/official' && PATH !== '/s/official/') return null;
            return 'hinata';
        }
        if (HOST.includes('sakurazaka46.com')) {
            if (PATH !== '/' && PATH !== '/s/s46' && PATH !== '/s/s46/') return null;
            return 'sakura';
        }
        if (HOST.includes('nogizaka46.com')) {
            if (PATH !== '/' && PATH !== '/s/n46' && PATH !== '/s/n46/') return null;
            return 'nogi';
        }
        return null;
    })();

    if (!SITE) return;

    const ICON_DOWNLOAD = `
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 4v11"/>
            <path d="M7.5 10.5L12 15l4.5-4.5"/>
            <path d="M5 19h14"/>
        </svg>
    `;

    const ICON_DONE = `
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5"/>
        </svg>
    `;

    const ICON_BUSY = `
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <path d="M12 4a8 8 0 1 0 8 8"/>
        </svg>
    `;

    function injectStyles() {
        const parent = document.head || document.documentElement;
        if (!parent || document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
            @keyframes idol-banner-spin {
                from { transform: rotate(0deg); }
                to { transform: rotate(360deg); }
            }

            .idol-banner-dl-btn {
                appearance: none !important;
                position: absolute !important;
                right: 12px !important;
                bottom: 12px !important;
                z-index: 60 !important;
                width: 38px !important;
                height: 38px !important;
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
            .idol-banner-dl-btn svg {
                display: block !important;
                pointer-events: none !important;
            }
            .idol-banner-dl-btn.is-visible,
            .idol-banner-dl-btn.is-busy,
            .idol-banner-dl-btn.is-done,
            .idol-banner-dl-btn.is-error {
                opacity: 1 !important;
                pointer-events: auto !important;
                transform: translateY(0) scale(1) !important;
            }
            .idol-banner-dl-btn.is-busy svg {
                animation: idol-banner-spin 0.8s linear infinite !important;
            }

            /* Hinatazaka46: frosted white with sky-blue accent echoing #83bc61 -> #79acc9 slider panel */
            .idol-banner-dl-btn.site-hinata {
                width: 40px !important;
                height: 40px !important;
                right: 28px !important;
                bottom: 26px !important;
                background: rgba(255, 255, 255, 0.92) !important;
                border: 1px solid rgba(121, 172, 201, 0.5) !important;
                color: #4f94b6 !important;
            }
            .idol-banner-dl-btn.site-hinata:hover:not([disabled]):not(.is-done):not(.is-error) {
                background: #ffffff !important;
                border-color: #6cb0cf !important;
                color: #2f7fa6 !important;
            }
            @media (max-width: 768px) {
                .idol-banner-dl-btn.site-hinata {
                    width: 34px !important;
                    height: 34px !important;
                    right: 18px !important;
                    bottom: 18px !important;
                }
            }

            /* Sakurazaka46: minimal white frosted circle matching crisp framed hero & thumb cards */
            .idol-banner-dl-btn.site-sakura {
                background: rgba(255, 255, 255, 0.92) !important;
                border: 1px solid rgba(214, 198, 206, 0.95) !important;
                color: #5f4b55 !important;
            }
            .idol-banner-dl-btn.site-sakura:hover:not([disabled]):not(.is-done):not(.is-error) {
                background: #fff7f9 !important;
                border-color: #e49cb2 !important;
                color: #c25f80 !important;
            }
            .idol-banner-dl-btn.site-sakura.is-hero {
                width: 42px !important;
                height: 42px !important;
                right: 18px !important;
                bottom: 18px !important;
            }
            .idol-banner-dl-btn.site-sakura.is-thumb {
                width: 34px !important;
                height: 34px !important;
                right: 10px !important;
                bottom: 10px !important;
            }
            .idol-banner-img-wrap {
                position: relative !important;
                display: block !important;
                line-height: 0 !important;
            }

            /* Nogizaka46: frosted white with signature purple #812990 accent matching active thumb border */
            .idol-banner-dl-btn.site-nogi {
                width: 30px !important;
                height: 30px !important;
                right: 8px !important;
                bottom: 8px !important;
                background: rgba(255, 255, 255, 0.92) !important;
                border: 1px solid rgba(129, 41, 144, 0.4) !important;
                color: #812990 !important;
                box-shadow: 0 3px 10px rgba(0, 0, 0, 0.16) !important;
            }
            .idol-banner-dl-btn.site-nogi svg {
                width: 15px !important;
                height: 15px !important;
            }
            .idol-banner-dl-btn.site-nogi.is-hero {
                width: 38px !important;
                height: 38px !important;
                right: 16px !important;
                bottom: 16px !important;
            }
            .idol-banner-dl-btn.site-nogi.is-hero svg {
                width: 18px !important;
                height: 18px !important;
            }
            @media (max-width: 768px) {
                .idol-banner-dl-btn.site-nogi.is-hero {
                    width: 34px !important;
                    height: 34px !important;
                    right: 12px !important;
                    bottom: 12px !important;
                }
                .idol-banner-dl-btn.site-nogi.is-hero svg {
                    width: 16px !important;
                    height: 16px !important;
                }
            }
            .idol-banner-dl-btn.site-nogi:hover:not([disabled]):not(.is-done):not(.is-error) {
                background: #812990 !important;
                border-color: #812990 !important;
                color: #ffffff !important;
            }

            /* Shared completion & error states */
            .idol-banner-dl-btn.is-done {
                background: rgba(238, 248, 243, 0.96) !important;
                border-color: #7cc4a0 !important;
                color: #2f7d57 !important;
            }
            .idol-banner-dl-btn.is-error {
                background: rgba(253, 242, 242, 0.96) !important;
                border-color: #e09c9c !important;
                color: #b44747 !important;
            }
        `;
        parent.append(style);
    }

    function extractBgUrl(el) {
        if (!el) return '';
        const inline = el.getAttribute('style') || '';
        let m = inline.match(/background-image\s*:\s*url\(['"]?([^'")]+)['"]?\)/i);
        if (m?.[1]) return m[1];
        const computed = getComputedStyle(el).backgroundImage || '';
        m = computed.match(/url\(['"]?([^'")]+)['"]?\)/i);
        return m?.[1] || '';
    }

    function resolveUrl(raw) {
        if (!raw || raw.startsWith('data:')) return '';
        try {
            const url = new URL(raw, location.href);
            return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
        } catch {
            return '';
        }
    }

    function attachButton({ hostEl, hoverEl, extraClass = '', getUrl, title = '下载原图' }) {
        if (!hostEl || !hoverEl || hostEl.hasAttribute(BOUND_ATTR)) return;
        hostEl.setAttribute(BOUND_ATTR, '1');
        if (getComputedStyle(hostEl).position === 'static') {
            hostEl.style.position = 'relative';
        }

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `idol-banner-dl-btn site-${SITE}${extraClass ? ` ${extraClass}` : ''}`;
        btn.title = title;
        btn.setAttribute('aria-label', title);
        btn.innerHTML = ICON_DOWNLOAD;

        let hideTimer = null;
        let resetTimer = null;
        let hovering = false;

        function clearHideTimer() {
            if (hideTimer != null) {
                clearTimeout(hideTimer);
                hideTimer = null;
            }
        }

        function show() {
            hovering = true;
            clearHideTimer();
            btn.classList.add('is-visible');
        }

        function scheduleHide() {
            hovering = false;
            clearHideTimer();
            hideTimer = setTimeout(() => {
                hideTimer = null;
                if (!hovering && !btn.classList.contains('is-busy') && !btn.classList.contains('is-done')) {
                    btn.classList.remove('is-visible');
                }
            }, HIDE_DELAY_MS);
        }

        hoverEl.addEventListener('pointerenter', show);
        hoverEl.addEventListener('pointerleave', scheduleHide);
        btn.addEventListener('pointerenter', show);

        // Prevent triggering parent <a> navigation, slick drag, or thumbnail slide switch.
        for (const evType of ['pointerdown', 'mousedown', 'touchstart']) {
            btn.addEventListener(evType, (event) => {
                event.stopPropagation();
            });
        }

        btn.addEventListener('click', async (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (btn.disabled) return;

            const rawUrl = getUrl();
            const url = resolveUrl(rawUrl);
            if (!url) {
                btn.classList.add('is-error');
                btn.title = '未找到图片地址';
                clearTimeout(resetTimer);
                resetTimer = setTimeout(() => {
                    btn.classList.remove('is-error');
                    btn.title = title;
                    if (!hovering) scheduleHide();
                }, 2200);
                return;
            }

            btn.disabled = true;
            clearHideTimer();
            clearTimeout(resetTimer);
            btn.classList.remove('is-done', 'is-error');
            btn.classList.add('is-busy', 'is-visible');
            btn.innerHTML = ICON_BUSY;

            try {
                const res = await chrome.runtime.sendMessage({
                    type: MSG_BANNER_DOWNLOAD,
                    url,
                });
                btn.disabled = false;
                btn.classList.remove('is-busy');
                if (res?.ok) {
                    btn.classList.add('is-done');
                    btn.innerHTML = ICON_DONE;
                    btn.title = `已保存 ${res.count || 1} 张原图`;
                    resetTimer = setTimeout(() => {
                        btn.classList.remove('is-done');
                        btn.innerHTML = ICON_DOWNLOAD;
                        btn.title = title;
                        if (!hovering) scheduleHide();
                    }, DONE_DURATION_MS);
                } else {
                    btn.classList.add('is-error');
                    btn.innerHTML = ICON_DOWNLOAD;
                    btn.title = String(res?.error || '下载失败');
                    resetTimer = setTimeout(() => {
                        btn.classList.remove('is-error');
                        btn.title = title;
                        if (!hovering) scheduleHide();
                    }, 2500);
                }
            } catch (error) {
                btn.disabled = false;
                btn.classList.remove('is-busy');
                btn.classList.add('is-error');
                btn.innerHTML = ICON_DOWNLOAD;
                btn.title = String(error?.message || '下载失败');
                resetTimer = setTimeout(() => {
                    btn.classList.remove('is-error');
                    btn.title = title;
                    if (!hovering) scheduleHide();
                }, 2500);
            }
        });

        hostEl.append(btn);
    }

    function scanHinata() {
        const slides = document.querySelectorAll('.p-container--top__slider .p-top__slide');
        for (const slide of slides) {
            const link = slide.querySelector('a') || slide;
            const thumb = slide.querySelector('.c-top__slide-thumb');
            if (!thumb) continue;
            attachButton({
                hostEl: link,
                hoverEl: link,
                getUrl: () => {
                    const img = thumb.querySelector('img');
                    return img?.getAttribute('src') || img?.currentSrc || extractBgUrl(thumb);
                },
                title: '下载 Banner 原图（自动包含 PC / 移动版）',
            });
        }
    }

    function scanSakura() {
        // 1. Main hero banner
        const hero = document.querySelector('.top-hero .elem-visual');
        if (hero) {
            const hostEl = hero.querySelector('a') || hero;
            attachButton({
                hostEl,
                hoverEl: hero,
                extraClass: 'is-hero',
                getUrl: () => {
                    const img = hero.querySelector('img');
                    return img?.currentSrc || img?.getAttribute('src') || '';
                },
                title: '下载主视觉 Banner 原图（自动包含 PC / 移动版）',
            });
        }

        // 2. Bottom sliding thumbnail cards
        const boxes = document.querySelectorAll('.top-hero .top-slicks .slicks.thumbs li.box');
        for (const box of boxes) {
            const fig = box.querySelector('figure.img');
            const img = fig?.querySelector('img');
            if (!fig || !img) continue;

            // Wrap only the image so the circular button sits at the image's bottom-right, above figcaption.
            let wrap = img.closest('.idol-banner-img-wrap');
            if (!wrap) {
                wrap = document.createElement('span');
                wrap.className = 'idol-banner-img-wrap';
                img.before(wrap);
                wrap.append(img);
            }
            attachButton({
                hostEl: wrap,
                hoverEl: box,
                extraClass: 'is-thumb',
                getUrl: () => img.getAttribute('src') || img.currentSrc || '',
                title: '下载 Banner 原图（自动包含 PC / 移动版）',
            });
        }
    }

    function scanNogi() {
        // 1. Main large cycling banner slides (contains more slides than the 3 right-hand thumbs)
        const bigItems = document.querySelectorAll('.mainimg_wrap .bnr.slide-item .bnritem');
        for (const item of bigItems) {
            const span = item.querySelector('.img span');
            if (!span) continue;
            attachButton({
                hostEl: span,
                hoverEl: item,
                extraClass: 'is-hero',
                getUrl: () => extractBgUrl(span),
                title: '下载 Banner 原图',
            });
        }

        // 2. Right-hand small thumbnail items
        const items = document.querySelectorAll('.mainimg_wrap .thumb.slide-item-nav .item');
        for (const item of items) {
            const span = item.querySelector('span');
            if (!span) continue;
            attachButton({
                hostEl: span,
                hoverEl: item,
                getUrl: () => extractBgUrl(span),
                title: '下载 Banner 原图',
            });
        }
    }

    function scan() {
        injectStyles();
        if (SITE === 'hinata') scanHinata();
        else if (SITE === 'sakura') scanSakura();
        else if (SITE === 'nogi') scanNogi();
    }

    let scheduled = false;
    function scheduleScan() {
        if (scheduled) return;
        scheduled = true;
        requestAnimationFrame(() => {
            scheduled = false;
            scan();
        });
    }

    scan();
    const observer = new MutationObserver(scheduleScan);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    window.addEventListener('load', scan, { once: true });
})();
