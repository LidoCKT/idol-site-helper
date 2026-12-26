'use strict';

(() => {
    if (window !== window.top) return;

    const TOGGLE = 'hinatazaka46-mobile-toggle';
    const STATE = 'hinatazaka46-mobile-state';
    const MODE_ATTRIBUTE = 'data-hinatazaka-mobile-mode';

    let preview;
    let initialHostUrl = '';
    let currentFrameUrl = '';
    let prevOverflowValue = '';
    let prevOverflowPriority = '';
    let prevBodyInert = false;
    let syncTimer;
    let button;
    let statusEl;
    let responseTimer;
    let statusTimer;
    let uiMounted = false;

    function updateLabel() {
        if (!button) return;
        button.textContent = document.documentElement.hasAttribute(MODE_ATTRIBUTE) ? '退出手机竖屏' : '手机竖屏';
    }

    function showStatus(message = '') {
        if (!statusEl) return;
        clearTimeout(statusTimer);
        statusEl.textContent = message;
        statusEl.hidden = !message;
        if (message) {
            statusTimer = setTimeout(() => {
                statusEl.hidden = true;
            }, 7500);
        }
    }

    function finishRequest(message = '') {
        clearTimeout(responseTimer);
        if (button) button.disabled = false;
        updateLabel();
        showStatus(message);
    }

    async function handleToggle(event) {
        if (!event.isTrusted) return;
        showStatus('');
        if (button) button.disabled = true;
        responseTimer = setTimeout(() => {
            finishRequest('扩展响应超时，请刷新页面后重试。');
        }, 8000);
        try {
            const result = await chrome.runtime.sendMessage({ type: TOGGLE });
            if (!result?.ok) {
                finishRequest(result?.error || '切换失败，请关闭本站开发者工具后重试。');
            } else if (result.enabled) {
                showPreview();
                finishRequest('');
            } else {
                const navigated = closePreview();
                finishRequest(navigated ? '已退出竖屏；如需查看当前地址的桌面版，请手动刷新。' : '');
            }
        } catch {
            finishRequest('扩展连接中断，请刷新页面后重试。');
        }
    }

    function mountButton() {
        if (uiMounted || !document.documentElement) return;
        uiMounted = true;

        const host = document.createElement('div');
        host.style.cssText = 'all:initial!important;position:fixed!important;left:16px!important;bottom:16px!important;z-index:2147483647!important;display:block!important';
        const root = host.attachShadow({ mode: 'closed' });

        button = document.createElement('button');
        button.type = 'button';
        button.title = '在当前标签页切换手机竖屏浏览';
        button.style.cssText = 'font:600 14px/1.2 system-ui,sans-serif;padding:11px 16px;border:1px solid #c8e8f7;border-radius:24px;background:#dff4ff;color:#14364d;box-shadow:0 3px 14px #0003;cursor:pointer';
        updateLabel();

        statusEl = document.createElement('div');
        statusEl.setAttribute('role', 'status');
        statusEl.style.cssText = 'font:13px/1.4 system-ui,sans-serif;color:white;background:#14364d;border-radius:8px;padding:8px 10px;margin-bottom:8px;max-width:260px;word-break:break-word';
        statusEl.hidden = true;

        button.addEventListener('click', handleToggle);
        root.append(statusEl, button);
        document.documentElement.append(host);
    }

    function openExternalLink(event) {
        if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        const link = event.target.closest?.('a[href]');
        if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
        try {
            const url = new URL(link.href);
            if ((url.protocol === 'https:' || url.protocol === 'http:') && url.origin !== location.origin) {
                event.preventDefault();
                location.assign(url.href);
            }
        } catch {
            // Ignore malformed hrefs.
        }
    }

    function showPreview() {
        if (preview) return;
        const root = document.documentElement;
        if (!root) {
            document.addEventListener('DOMContentLoaded', showPreview, { once: true });
            return;
        }

        preview = document.createElement('div');
        preview.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;z-index:2147483646!important;display:block!important';
        const shadow = preview.attachShadow({ mode: 'closed' });
        const styles = document.createElement('style');
        styles.textContent = `
            section { position: absolute; inset: 0; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); justify-items: center; background: #eef0f3; }
            iframe { display: block; width: min(390px, 80dvh, 100%); height: 100%; min-height: 0; border: 0; background: white; grid-area: 1 / 1; }
            aside { display: grid; place-items: center; grid-area: 1 / 1; color: #314252; font: 14px system-ui, sans-serif; padding: 16px; text-align: center; pointer-events: none; }
            aside[hidden] { display: none; }
            @media (max-width: 670px) { section { bottom: 54px; } }
        `;
        const panel = document.createElement('section');
        const frame = document.createElement('iframe');
        frame.title = '手机竖屏网页';
        const notice = document.createElement('aside');
        notice.textContent = '正在加载手机网页…';
        panel.append(frame, notice);
        shadow.append(styles, panel);

        let activeDocument;
        function syncPage(loaded = false) {
            if (!preview) return;
            try {
                const page = frame.contentDocument;
                const url = frame.contentWindow.location.href;
                if (url === 'about:blank') return;
                if (!page || new URL(url).origin !== location.origin) throw new Error('Frame unavailable');
                if (!page.body?.childElementCount) return;
                currentFrameUrl = url;
                if (location.href !== url) {
                    history.replaceState(history.state, '', url);
                }
                notice.hidden = true;
                if (page !== activeDocument) {
                    activeDocument = page;
                    page.addEventListener('click', openExternalLink);
                }
            } catch {
                if (loaded) {
                    notice.hidden = false;
                    notice.textContent = '当前页面无法在竖屏框内打开（可能已跳转到登录或其他域名），请退出手机竖屏后继续浏览。';
                }
            }
        }

        frame.addEventListener('load', () => syncPage(true));
        frame.src = location.href;
        root.append(preview);

        // Keep syncing URL across slow loads, multi-page navigation, and SPA pushState routes.
        clearInterval(syncTimer);
        syncTimer = setInterval(() => syncPage(false), 400);

        // Keep the host page in place for its same-origin frame, but lock background scrolling and focus.
        initialHostUrl = location.href;
        prevOverflowValue = root.style.getPropertyValue('overflow');
        prevOverflowPriority = root.style.getPropertyPriority('overflow');
        root.style.setProperty('overflow', 'hidden', 'important');
        if (document.body) {
            prevBodyInert = document.body.inert;
            document.body.inert = true;
        } else {
            prevBodyInert = false;
            document.addEventListener('DOMContentLoaded', () => {
                if (preview && document.body) document.body.inert = true;
            }, { once: true });
        }
        root.setAttribute(MODE_ATTRIBUTE, '');
        updateLabel();
    }

    function closePreview() {
        const navigated = Boolean(initialHostUrl && currentFrameUrl && currentFrameUrl !== initialHostUrl);

        clearInterval(syncTimer);
        syncTimer = undefined;
        if (preview) {
            preview.remove();
            preview = null;
        }
        currentFrameUrl = '';
        initialHostUrl = '';

        const root = document.documentElement;
        if (root) {
            if (prevOverflowValue) {
                root.style.setProperty('overflow', prevOverflowValue, prevOverflowPriority);
            } else {
                root.style.removeProperty('overflow');
            }
            root.removeAttribute(MODE_ATTRIBUTE);
        }
        if (document.body) {
            document.body.inert = prevBodyInert;
        }
        updateLabel();
        return navigated;
    }

    chrome.runtime.onMessage.addListener((message) => {
        if (message?.type === 'hinatazaka46-mobile-detached' && preview) {
            const navigated = closePreview();
            showStatus(
                navigated
                    ? '调试连接已断开，已退出竖屏；再点按钮可继续当前地址。'
                    : '调试连接已断开，已退出手机竖屏。',
            );
        }
    });

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mountButton, { once: true });
    } else {
        mountButton();
    }

    chrome.runtime.sendMessage({ type: STATE }).then((result) => {
        if (result?.enabled) showPreview();
    }).catch(() => {});
})();
