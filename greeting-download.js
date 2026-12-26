'use strict';

(() => {
    const MSG_DOWNLOAD_ONE = 'idol-batch-download-one';
    const MSG_DOWNLOAD_AUDIO = 'idol-brightcove-download-audio';
    const STYLE_ID = 'idol-greeting-download-style';
    const MOUNT_ATTR = 'data-idol-greeting-mounted';
    const THUMB_SEGMENT_RE = /\/\d+_\d+_\d+(\.[a-z0-9]+)$/i;
    const SAKAMICHI_HOST_RE = /(^|\.)(hinatazaka46|sakurazaka46)\.com$/i;
    const IS_HINATA = location.hostname.includes('hinatazaka46.com');
    const CONCURRENCY = 5;

    const KANJI_NUM = {
        一: '01',
        二: '02',
        三: '03',
        四: '04',
        五: '05',
        六: '06',
        七: '07',
        八: '08',
        九: '09',
    };

    const ICON_DOWNLOAD = `
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 4v11"/>
            <path d="M7.5 10.5L12 15l4.5-4.5"/>
            <path d="M5 19h14"/>
        </svg>
    `;

    const ICON_DONE = `
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5"/>
        </svg>
    `;

    let toastTimer;
    let memberMapPromise = null;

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
        toastTimer = setTimeout(() => {
            toast.classList.remove('is-visible');
        }, 5000);
    }

    function injectStyles() {
        const parent = document.head || document.documentElement;
        if (!parent || document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        const accent = IS_HINATA
            ? { border: 'rgb(231, 244, 236)', color: 'rgb(136, 202, 159)', hoverBg: '#f4fbf6', hoverBorder: '#cde8d7', hoverColor: '#5da87a' }
            : { border: '#dfd3d7', color: '#8a6f78', hoverBg: '#f8f2f4', hoverBorder: '#ccb8bf', hoverColor: '#5e464e' };
        style.textContent = `
            .idol-greeting-btn {
                appearance: none !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                height: 34px !important;
                min-width: 44px !important;
                padding: 0 12px !important;
                margin: 0 !important;
                border: 1px solid ${accent.border} !important;
                border-radius: 40px !important;
                background: #ffffff !important;
                color: ${accent.color} !important;
                font: 600 12px/1 system-ui, -apple-system, "Segoe UI", sans-serif !important;
                font-variant-numeric: tabular-nums !important;
                cursor: pointer !important;
                vertical-align: middle !important;
                flex-shrink: 0 !important;
                box-sizing: border-box !important;
                transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease !important;
            }
            .idol-greeting-btn:hover:not([disabled]) {
                background: ${accent.hoverBg} !important;
                border-color: ${accent.hoverBorder} !important;
                color: ${accent.hoverColor} !important;
            }
            .idol-greeting-btn[disabled] {
                cursor: default !important;
                opacity: 0.78 !important;
            }
            .idol-greeting-btn.is-done {
                border-color: #b7d7c8 !important;
                background: #eef8f3 !important;
                color: #2f7d57 !important;
            }
            .idol-greeting-btn.is-error {
                border-color: #e4bebe !important;
                background: #fdf2f2 !important;
                color: #b45353 !important;
            }

            /* Hinatazaka GREETING overview: keep original left alignment, pure icon matched to グリーティング */
            .idol-greeting-sub-row {
                display: inline-flex !important;
                align-items: center !important;
                justify-content: flex-start !important;
                gap: 6px !important;
                line-height: 1 !important;
            }
            .idol-greeting-sub-row > .c-page-title__jp {
                margin: 0 !important;
                line-height: 22px !important;
            }
            .idol-greeting-sub-row > .idol-greeting-btn {
                height: 22px !important;
                min-width: 22px !important;
                padding: 0 3px !important;
                border: 0 !important;
                border-radius: 4px !important;
                background: transparent !important;
                color: inherit !important;
                line-height: 1 !important;
                transform: translateY(-1px) !important;
            }
            .idol-greeting-sub-row > .idol-greeting-btn:hover:not([disabled]) {
                background: rgba(0, 0, 0, 0.06) !important;
                color: inherit !important;
            }
            .idol-greeting-sub-row > .idol-greeting-btn.is-done {
                background: transparent !important;
                color: #2f7d57 !important;
            }
            .idol-greeting-sub-row > .idol-greeting-btn.is-error {
                background: transparent !important;
                color: #b45353 !important;
            }
            .idol-greeting-sub-row > .idol-greeting-btn svg {
                width: 17px !important;
                height: 17px !important;
                display: block !important;
            }

            /* Sakurazaka GREETING overview: transparent circle with white outline & white icon */
            .cate-hero .inner.idol-greeting-host {
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                gap: 10px !important;
                flex-wrap: wrap !important;
            }
            .cate-hero .inner.idol-greeting-host > h2.title {
                margin: 0 !important;
            }
            .cate-hero .inner.idol-greeting-host > .idol-greeting-btn {
                height: 34px !important;
                min-width: 34px !important;
                padding: 0 8px !important;
                border-radius: 999px !important;
                border: 1px solid rgba(255, 255, 255, 0.85) !important;
                background: transparent !important;
                color: #ffffff !important;
            }
            .cate-hero .inner.idol-greeting-host > .idol-greeting-btn:hover:not([disabled]) {
                background: rgba(255, 255, 255, 0.16) !important;
                border-color: #ffffff !important;
                color: #ffffff !important;
            }
            .cate-hero .inner.idol-greeting-host > .idol-greeting-btn.is-done {
                border-color: #b7f0d2 !important;
                background: rgba(183, 240, 210, 0.16) !important;
                color: #d8ffea !important;
            }
            .cate-hero .inner.idol-greeting-host > .idol-greeting-btn.is-error {
                border-color: #ffb8b8 !important;
                background: rgba(255, 184, 184, 0.16) !important;
                color: #ffd8d8 !important;
            }

            /* Hinatazaka artist page: give greetingpage_link generous padding so its arrow never overlaps text */
            .idol-greeting-link-row {
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                gap: 12px !important;
                width: 100% !important;
                padding: 20px 0 10px !important;
                box-sizing: border-box !important;
                flex-wrap: nowrap !important;
            }
            .idol-greeting-link-row > .p-button.greetingpage_link {
                margin: 0 !important;
                padding: 0 !important;
                width: auto !important;
                flex: 0 0 auto !important;
            }
            .idol-greeting-link-row > .p-button.greetingpage_link > .c-button-grad {
                width: auto !important;
                min-width: max-content !important;
                white-space: nowrap !important;
            }
            .idol-greeting-link-row > .p-button.greetingpage_link > .c-button-grad > i {
                display: inline-block !important;
                padding-left: 26px !important;
                padding-right: 46px !important;
                white-space: nowrap !important;
                box-sizing: border-box !important;
            }
            .idol-greeting-link-row > .idol-greeting-btn {
                height: 44px !important;
                min-width: 44px !important;
                padding: 0 12px !important;
                border-radius: 999px !important;
                flex: 0 0 auto !important;
            }
            @media (max-width: 768px) {
                .idol-greeting-link-row {
                    flex-direction: column !important;
                    gap: 10px !important;
                }
                .idol-greeting-link-row > .p-button.greetingpage_link > .c-button-grad > i {
                    padding-left: 20px !important;
                    padding-right: 38px !important;
                }
            }

            /* Sakurazaka artist page: PC beside GREETING; mobile centered between subtitle and CARD */
            .idol-sakura-greeting-title-row {
                display: inline-flex !important;
                align-items: center !important;
                gap: 8px !important;
            }
            .idol-sakura-greeting-title-row > .part-eigo {
                margin: 0 !important;
            }
            .idol-sakura-greeting-mobile-row {
                display: none !important;
            }
            .idol-sakura-greeting-title-row > .idol-greeting-btn,
            .idol-sakura-greeting-mobile-row > .idol-greeting-btn {
                height: 28px !important;
                min-width: 28px !important;
                padding: 0 4px !important;
                border: 0 !important;
                border-radius: 6px !important;
                background: transparent !important;
                color: inherit !important;
            }
            .idol-sakura-greeting-title-row > .idol-greeting-btn:hover:not([disabled]),
            .idol-sakura-greeting-mobile-row > .idol-greeting-btn:hover:not([disabled]) {
                background: rgba(0, 0, 0, 0.06) !important;
                color: inherit !important;
            }
            .idol-sakura-greeting-title-row > .idol-greeting-btn.is-done,
            .idol-sakura-greeting-mobile-row > .idol-greeting-btn.is-done {
                background: transparent !important;
                color: #2f7d57 !important;
            }
            .idol-sakura-greeting-title-row > .idol-greeting-btn.is-error,
            .idol-sakura-greeting-mobile-row > .idol-greeting-btn.is-error {
                background: transparent !important;
                color: #b45353 !important;
            }
            .idol-sakura-greeting-title-row > .idol-greeting-btn svg,
            .idol-sakura-greeting-mobile-row > .idol-greeting-btn svg {
                width: 20px !important;
                height: 20px !important;
                display: block !important;
            }
            @media (max-width: 750px) {
                .idol-sakura-greeting-title-row {
                    display: block !important;
                    text-align: center !important;
                }
                .idol-sakura-greeting-title-row > .idol-greeting-btn {
                    display: none !important;
                }
                .idol-sakura-greeting-mobile-row {
                    display: flex !important;
                    justify-content: center !important;
                    align-items: center !important;
                    margin: 10px auto 0 !important;
                }
            }
            .idol-greeting-artist-fallback {
                display: flex !important;
                justify-content: center !important;
                margin: 12px auto !important;
            }

            /* Shared toast (in case batch-download.js is not loaded on this page) */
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
            const nextPath = parsed.pathname.replace(THUMB_SEGMENT_RE, '$1');
            if (nextPath !== parsed.pathname) parsed.pathname = nextPath;
            return parsed.href;
        } catch {
            return url;
        }
    }

    function getExtension(url) {
        try {
            const match = new URL(url, location.href).pathname.match(/\.(jpe?g|png|webp|gif)$/i);
            return match ? `.${match[1].toLowerCase().replace('jpeg', 'jpg')}` : '.jpg';
        } catch {
            return '.jpg';
        }
    }

    function parseGenerationNumber(text) {
        const match = String(text || '').match(/([一二三四五六七八九\d]+)\s*期生/);
        if (!match) return '00';
        const token = match[1];
        if (KANJI_NUM[token]) return KANJI_NUM[token];
        return String(parseInt(token, 10) || 0).padStart(2, '0');
    }

    function padIndex(index, total) {
        const width = Math.max(2, String(total).length);
        return String(index + 1).padStart(width, '0');
    }

    function extractHiddenMemberIds(doc) {
        const hidden = new Set();
        const styles = [...doc.querySelectorAll('style')].map((s) => s.textContent || '').join('\n');
        const ruleBlocks = styles.match(/[^{}]*\{\s*display\s*:\s*none[^}]*\}/gi) || [];
        for (const block of ruleBlocks) {
            for (const m of block.matchAll(/data-member=["']?([^"'\]]+)["']?/gi)) {
                hidden.add(m[1]);
            }
        }
        return hidden;
    }

    function getMemberMap() {
        if (memberMapPromise) return memberMapPromise;
        memberMapPromise = (async () => {
            const map = new Map();
            if (IS_HINATA) {
                const res = await fetch('/s/official/search/artist?ima=0000', { credentials: 'include' });
                if (!res.ok) throw new Error(`成员列表加载失败 HTTP ${res.status}`);
                const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
                const container = doc.querySelector('.sorted.sort-syllabary');
                if (container) {
                    const heads = [...container.querySelectorAll('h2.c-page-subtitle')];
                    for (const head of heads) {
                        const gen = parseGenerationNumber(head.textContent);
                        const wrap = head.closest('.p-page-head-sub')?.nextElementSibling;
                        const lis = [...(wrap?.querySelectorAll('li.p-member__item') || [])];
                        lis.forEach((li, idx) => {
                            const id = li.getAttribute('data-member') || '';
                            const name = (li.querySelector('.c-member__name')?.textContent || '').replace(/\s+/g, '');
                            if (id) map.set(String(id), { gen, seq: padIndex(idx, lis.length), name });
                        });
                    }
                }
            } else {
                const res = await fetch('/s/s46/search/artist?ima=0000&display=generation', { credentials: 'include' });
                if (!res.ok) throw new Error(`成员列表加载失败 HTTP ${res.status}`);
                const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
                const hidden = extractHiddenMemberIds(doc);
                const wraps = [...doc.querySelectorAll('.col2-wrap')].filter((w) =>
                    /期生/.test(w.querySelector('.com-title-type0')?.textContent || ''),
                );
                for (const wrap of wraps) {
                    const gen = parseGenerationNumber(wrap.querySelector('.com-title-type0')?.textContent || '');
                    const visibleLis = [...wrap.querySelectorAll('li.box[data-member]')].filter(
                        (li) => !hidden.has(li.getAttribute('data-member')),
                    );
                    visibleLis.forEach((li, idx) => {
                        const id = li.getAttribute('data-member') || '';
                        const name = (li.querySelector('.name')?.textContent || li.querySelector('img')?.getAttribute('alt') || '').replace(/\s+/g, '');
                        if (id) map.set(String(id), { gen, seq: padIndex(idx, visibleLis.length), name });
                    });
                }
            }
            return map;
        })().catch((err) => {
            memberMapPromise = null;
            throw err;
        });
        return memberMapPromise;
    }

    function buildMemberStem(memberMap, memberId, fallbackName) {
        const info = memberMap.get(String(memberId || ''));
        if (info) {
            const name = info.name || String(fallbackName || '').replace(/\s+/g, '') || String(memberId);
            return `${info.gen}_${info.seq}_${name}`;
        }
        const name = String(fallbackName || '').replace(/\s+/g, '') || String(memberId || 'member');
        return `00_00_${name}`;
    }

    function extractMonthTag(text) {
        const m = String(text || '').match(/(\d{4})\s*年\s*(\d{1,2})\s*月/);
        if (!m) return '';
        return `${m[1].slice(-2)}${m[2].padStart(2, '0')}`;
    }

    function buildOverviewFolder(doc = document) {
        const base = IS_HINATA ? '日向坂46_GREETING' : '櫻坂46_GREETING';
        const tag = extractMonthTag(
            doc.querySelector('.part-jp, .c-page-title__jp, .month, [class*="date"], [class*="month"]')?.textContent || '',
        );
        return tag ? `${base}_${tag}` : base;
    }

    function classifyGreetingImageSuffix(url) {
        try {
            const pathname = new URL(url, location.href).pathname;
            return /-01\.[a-z0-9]+$/i.test(pathname) ? '_C' : '_L';
        } catch {
            return '_L';
        }
    }

    function buildTasksFromOverviewItem(itemEl, memberMap) {
        const cls = itemEl.className || '';
        const id = (cls.match(/item_(\d+)/) || [])[1] || '';
        const fallbackName = (itemEl.querySelector('.name')?.textContent || '').trim();
        const stem = buildMemberStem(memberMap, id, fallbackName);
        const tasks = [];
        const seen = new Set();

        // Images (L = card without -01, C = cheki with -01)
        const imgUrls = [];
        for (const img of itemEl.querySelectorAll('img')) {
            const raw = img.getAttribute('src') || '';
            if (!raw || raw.startsWith('data:') || !/\/images\//i.test(raw)) continue;
            const fallbackUrl = new URL(raw, location.href).href;
            const url = toOriginalImageUrl(fallbackUrl);
            if (seen.has(url)) continue;
            seen.add(url);
            imgUrls.push({ url, fallbackUrl });
        }

        for (const { url, fallbackUrl } of imgUrls) {
            const suffix = classifyGreetingImageSuffix(url);
            tasks.push({
                kind: 'image',
                url,
                fallbackUrl,
                filename: `${stem}${suffix}${getExtension(url)}`,
            });
        }

        // Voice (Brightcove)
        const vEl = itemEl.querySelector('[data-video-id]');
        const videoId = vEl?.getAttribute('data-video-id') || '';
        if (videoId) {
            tasks.push({
                kind: 'audio',
                account: vEl.getAttribute('data-account') || '4504957038001',
                player: vEl.getAttribute('data-player') || 'HkWhLTGGO',
                videoId,
                filename: `${stem}_V.m4a`,
            });
        }

        return tasks;
    }

    async function getArtistPagePlan() {
        const match = location.pathname.match(/\/artist\/(\d+)/);
        const memberId = match?.[1] || '';
        if (!memberId || memberId === '00') throw new Error('无法识别成员 ID');

        const memberMap = await getMemberMap();
        const tasks = [];
        const seen = new Set();

        // Fetch greeting overview HTML as authoritative source for both images and voice videoId
        // (especially when desktop artist pages omit the voice player).
        const overviewPath = IS_HINATA ? '/s/official/page/greeting?ima=0000' : '/s/s46/page/greeting?ima=0000';
        let overviewDoc = null;
        try {
            const res = await fetch(overviewPath, { credentials: 'include' });
            if (res.ok) overviewDoc = new DOMParser().parseFromString(await res.text(), 'text/html');
        } catch {
            // Fall back to current page DOM below.
        }

        const folder = buildOverviewFolder(overviewDoc || document);
        const modalItem = overviewDoc?.querySelector(`.slide_cont01 .item_${memberId}`);
        if (modalItem) {
            tasks.push(...buildTasksFromOverviewItem(modalItem, memberMap));
        }

        // Supplement / fallback from current artist page DOM
        const fallbackName = document.querySelector('h1, .c-member__name, .p-member-name, .prof-elem .name')?.textContent || '';
        const stem = buildMemberStem(memberMap, memberId, fallbackName);
        if (!tasks.some((t) => t.kind === 'image')) {
            const greetingImgs = [...document.querySelectorAll('.p-member-greeting-contents img, .l-member-greeting-wrap img')];
            for (const img of greetingImgs) {
                const raw = img.getAttribute('src') || '';
                if (!raw || raw.startsWith('data:') || !/\/images\//i.test(raw)) continue;
                const fallbackUrl = new URL(raw, location.href).href;
                const url = toOriginalImageUrl(fallbackUrl);
                if (seen.has(url)) continue;
                seen.add(url);
                const suffix = classifyGreetingImageSuffix(url);
                tasks.push({
                    kind: 'image',
                    url,
                    fallbackUrl,
                    filename: `${stem}${suffix}${getExtension(url)}`,
                });
            }
        }
        if (!tasks.some((t) => t.kind === 'audio')) {
            const vEl = document.querySelector('#voice-player[data-video-id], [data-video-id]');
            const videoId = vEl?.getAttribute('data-video-id') || '';
            if (videoId) {
                tasks.push({
                    kind: 'audio',
                    account: vEl.getAttribute('data-account') || '4504957038001',
                    player: vEl.getAttribute('data-player') || 'HkWhLTGGO',
                    videoId,
                    filename: `${stem}_V.m4a`,
                });
            }
        }

        // Deduplicate by filename while preserving order
        const uniqueTasks = [];
        const usedNames = new Set();
        for (const t of tasks) {
            if (usedNames.has(t.filename)) continue;
            usedNames.add(t.filename);
            uniqueTasks.push(t);
        }

        return { folder, items: uniqueTasks };
    }

    async function getOverviewPagePlan() {
        const memberMap = await getMemberMap();
        const folder = buildOverviewFolder(document);
        const modalItems = [...document.querySelectorAll('.slide_cont01 .item')];
        const items = [];
        const usedNames = new Set();

        for (const itemEl of modalItems) {
            for (const task of buildTasksFromOverviewItem(itemEl, memberMap)) {
                if (usedNames.has(task.filename)) continue;
                usedNames.add(task.filename);
                items.push(task);
            }
        }
        return { folder, items };
    }

    async function runGreetingDownload(btn, getPlan) {
        const baseTitle = btn.dataset.baseTitle || btn.title;
        btn.disabled = true;
        btn.classList.remove('is-done', 'is-error');
        btn.textContent = '0/?';

        try {
            const plan = await getPlan();
            const items = plan?.items || [];
            const folder = plan?.folder ? sanitizeSegment(plan.folder, 80) : '';
            if (!items.length) throw new Error('未找到可下载的 GREETING 内容');

            const total = items.length;
            let completed = 0;
            let okCount = 0;
            let failCount = 0;
            let cursor = 0;
            btn.textContent = `0/${total}`;

            async function worker() {
                while (cursor < total) {
                    const idx = cursor++;
                    const item = items[idx];
                    try {
                        let res;
                        if (item.kind === 'audio') {
                            res = await chrome.runtime.sendMessage({
                                type: MSG_DOWNLOAD_AUDIO,
                                account: item.account,
                                player: item.player,
                                videoId: item.videoId,
                                folder,
                                filename: sanitizeFilename(item.filename),
                            });
                        } else {
                            res = await chrome.runtime.sendMessage({
                                type: MSG_DOWNLOAD_ONE,
                                url: item.url,
                                fallbackUrl: item.fallbackUrl || '',
                                folder,
                                filename: sanitizeFilename(item.filename),
                            });
                        }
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
                showToast(`已完成 ${okCount}/${total} 文件保存`);
            } else if (okCount > 0) {
                btn.classList.add('is-error');
                btn.innerHTML = ICON_DOWNLOAD;
                showToast(`已完成 ${okCount}/${total} 文件保存（${failCount} 失败）`, true);
            } else {
                btn.classList.add('is-error');
                btn.innerHTML = ICON_DOWNLOAD;
                showToast('GREETING 保存失败', true);
            }

            setTimeout(() => {
                btn.classList.remove('is-done', 'is-error');
                btn.innerHTML = ICON_DOWNLOAD;
                btn.title = baseTitle;
            }, 5000);
        } catch (error) {
            btn.disabled = false;
            btn.classList.add('is-error');
            btn.innerHTML = ICON_DOWNLOAD;
            btn.title = baseTitle;
            showToast(String(error?.message || '获取 GREETING 失败'), true);
            setTimeout(() => btn.classList.remove('is-error'), 5000);
        }
    }

    function createButton(title, getPlan) {
        injectStyles();
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'idol-greeting-btn';
        btn.setAttribute(MOUNT_ATTR, '1');
        btn.title = title;
        btn.dataset.baseTitle = title;
        btn.setAttribute('aria-label', title);
        btn.innerHTML = ICON_DOWNLOAD;
        btn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!btn.disabled) runGreetingDownload(btn, getPlan);
        });
        return btn;
    }

    function setupHinataOverview() {
        const head = document.querySelector('.p-page-head');
        const h3 = head?.querySelector('h3.c-page-title__jp');
        if (!head || !h3 || head.querySelector(`[${MOUNT_ATTR}]`)) return;

        const row = document.createElement('div');
        row.className = 'idol-greeting-sub-row';
        row.style.color = getComputedStyle(h3).color;
        h3.before(row);
        row.append(h3, createButton('批量下载全部 GREETING', getOverviewPagePlan));
    }

    function setupSakuraOverview() {
        const inner = document.querySelector('.cate-hero .inner');
        const h2 = inner?.querySelector('h2.title');
        if (!inner || !h2 || inner.querySelector(`[${MOUNT_ATTR}]`)) return;

        inner.classList.add('idol-greeting-host');
        h2.after(createButton('批量下载全部 GREETING', getOverviewPagePlan));
    }

    function setupHinataArtist() {
        if (!/\/s\/official\/artist\/\d+/.test(location.pathname)) return;
        const linkBtn = document.querySelector('.p-button.greetingpage_link');
        if (linkBtn && !document.querySelector(`[${MOUNT_ATTR}]`)) {
            const row = document.createElement('div');
            row.className = 'idol-greeting-link-row';
            linkBtn.before(row);
            row.append(linkBtn, createButton('下载该成员 GREETING（图 + 语音）', getArtistPagePlan));
            return;
        }
        const section = document.querySelector('.p-member-greeting-contents');
        if (section && !document.querySelector(`[${MOUNT_ATTR}]`)) {
            const wrap = document.createElement('div');
            wrap.className = 'idol-greeting-artist-fallback';
            wrap.append(createButton('下载该成员 GREETING（图 + 语音）', getArtistPagePlan));
            section.append(wrap);
        }
    }

    function setupSakuraArtist() {
        if (!/\/s\/s46\/artist\/\d+/.test(location.pathname)) return;
        const greetingHeading = [...document.querySelectorAll('.com-title-ej .part-eigo')].find(
            (el) => el.textContent.trim() === 'GREETING' && !el.closest('.p-member-greeting-popup'),
        );
        if (greetingHeading && !greetingHeading.closest('.idol-sakura-greeting-title-row')) {
            const titleBox = greetingHeading.closest('.com-title-ej');
            const color = getComputedStyle(greetingHeading).color;

            // PC: beside GREETING heading
            const row = document.createElement('div');
            row.className = 'idol-sakura-greeting-title-row';
            row.style.color = color;
            greetingHeading.before(row);
            row.append(greetingHeading, createButton('下载该成员 GREETING', getArtistPagePlan));

            // Mobile: centered row between 「◯◯のグリーティングカード」 and CARD
            if (titleBox && !titleBox.querySelector('.idol-sakura-greeting-mobile-row')) {
                const mobileRow = document.createElement('div');
                mobileRow.className = 'idol-sakura-greeting-mobile-row';
                mobileRow.style.color = color;
                mobileRow.append(createButton('下载该成员 GREETING', getArtistPagePlan));
                titleBox.append(mobileRow);
            }
            return;
        }
        const section = document.querySelector('.l-member-greeting-wrap');
        if (section && !document.querySelector(`[${MOUNT_ATTR}]`)) {
            const row = document.createElement('div');
            row.className = 'idol-greeting-artist-fallback';
            row.append(createButton('下载该成员 GREETING', getArtistPagePlan));
            section.append(row);
        }
    }

    function init() {
        const path = location.pathname;
        if (IS_HINATA) {
            if (path.startsWith('/s/official/page/greeting')) setupHinataOverview();
            else if (/^\/s\/official\/artist\/\d+/.test(path)) setupHinataArtist();
        } else {
            if (path.startsWith('/s/s46/page/greeting')) setupSakuraOverview();
            else if (/^\/s\/s46\/artist\/\d+/.test(path)) setupSakuraArtist();
        }
    }

    init();
    const observer = new MutationObserver(init);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    window.addEventListener('load', init, { once: true });
})();
