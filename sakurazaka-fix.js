'use strict';

(() => {
    const safeChangeimg = function (com) {
        const imgs = document.querySelectorAll('.chgimg');
        for (const img of imgs) {
            const src = img.getAttribute('src');
            if (typeof src !== 'string') continue;
            img.setAttribute('src', com ? src.replace('_pc', '_sp') : src.replace('_sp', '_pc'));
        }
    };

    function patch() {
        if (typeof window.changeimg === 'function' && window.changeimg !== safeChangeimg) {
            window.changeimg = safeChangeimg;
        }
    }

    const observer = new MutationObserver(patch);
    observer.observe(document, { childList: true, subtree: true });

    document.addEventListener('readystatechange', patch, true);
    document.addEventListener(
        'DOMContentLoaded',
        () => {
            patch();
            observer.disconnect();
        },
        true,
    );
    window.addEventListener('load', patch, true);
})();
