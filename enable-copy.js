'use strict';

(() => {
    const BLOCKED_EVENTS = ['contextmenu', 'copy', 'cut', 'selectstart'];
    const BLOCKED_IMG_ATTRS = ['oncontextmenu', 'onselectstart', 'onmousedown'];
    const CAROUSEL_SELECTOR = '.slick-slider, .swiper, .swiper-container';
    const STYLE_ID = 'idol-enable-copy-style';

    // Stop propagation during capture phase (without preventDefault) so page scripts
    // cannot cancel the browser's native context menu, text selection, or copy.
    // Leave dragstart alone so carousels (e.g. slick/swiper) can handle drag-to-slide.
    for (const type of BLOCKED_EVENTS) {
        window.addEventListener(
            type,
            (event) => {
                if (type === 'selectstart' && event.target?.closest?.(CAROUSEL_SELECTOR)) return;
                event.stopPropagation();
            },
            { capture: true },
        );
    }

    function injectStyle() {
        const parent = document.head || document.documentElement;
        if (!parent || document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
            html, body, p, li, dd, dt, td, th, span, a, img, article, section, main,
            h1, h2, h3, h4, h5, h6 {
                -webkit-user-select: text !important;
                user-select: text !important;
            }
            img {
                -webkit-touch-callout: default !important;
            }
            .slick-slider,
            .slick-slider img,
            .swiper,
            .swiper img,
            .swiper-container,
            .swiper-container img {
                -webkit-user-drag: none !important;
                -webkit-user-select: none !important;
                user-select: none !important;
            }
            .cover_png,
            .cover_div,
            img[src*="copy_overlay" i],
            img[src*="copy_guard" i],
            img[src*="no_copy" i],
            img[src*="protect_overlay" i] {
                display: none !important;
                pointer-events: none !important;
            }
            [style*="copy_overlay" i] {
                background-image: none !important;
            }
        `;
        parent.append(style);
    }

    function stripBlockedAttr(el, attr) {
        const value = el.getAttribute(attr);
        if (value && /return\s+false/i.test(value)) {
            el.removeAttribute(attr);
        }
    }

    function cleanImage(img) {
        for (const attr of BLOCKED_IMG_ATTRS) {
            stripBlockedAttr(img, attr);
        }
    }

    function cleanAll() {
        document.oncontextmenu = null;
        document.onselectstart = null;
        document.oncopy = null;
        document.oncut = null;
        if (document.body) {
            document.body.oncontextmenu = null;
            document.body.onselectstart = null;
            document.body.oncopy = null;
            document.body.oncut = null;
            if (/return\s+false/i.test(document.body.getAttribute('onmousedown') || '')) {
                document.body.removeAttribute('onmousedown');
            }
        }
        for (const img of document.querySelectorAll('img')) {
            cleanImage(img);
        }
    }

    injectStyle();

    const observer = new MutationObserver((mutations) => {
        if (!document.getElementById(STYLE_ID)) injectStyle();
        for (const mutation of mutations) {
            if (mutation.type === 'attributes') {
                const target = mutation.target;
                if (target.tagName === 'IMG' || target === document.body) {
                    stripBlockedAttr(target, mutation.attributeName);
                }
                continue;
            }
            for (const node of mutation.addedNodes) {
                if (node.nodeType !== 1) continue;
                if (node.tagName === 'IMG') {
                    cleanImage(node);
                } else if (node.querySelectorAll) {
                    for (const img of node.querySelectorAll('img')) {
                        cleanImage(img);
                    }
                }
            }
        }
    });

    observer.observe(document, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: BLOCKED_IMG_ATTRS,
    });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            injectStyle();
            cleanAll();
        }, { once: true });
    } else {
        cleanAll();
    }
    window.addEventListener('load', cleanAll, { once: true });
})();
