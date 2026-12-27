'use strict';

(() => {
    const MSG_DOWNLOAD_ONE = 'idol-batch-download-one';
    const STYLE_ID = 'idol-batch-download-style';
    const MOUNT_ATTR = 'data-idol-batch-mounted';
    const OVERLAY_RE = /copy_overlay|copy_guard|no_copy|protect_overlay/i;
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
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 4v11"/>
            <path d="M7.5 10.5L12 15l4.5-4.5"/>
            <path d="M5 19h14"/>
        </svg>
    `;

    const ICON_DONE = `
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7.5"/>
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
        toastTimer = setTimeout(() => {
            toast.classList.remove('is-visible');
        }, 5000);
    }

    function injectStyles() {
        const parent = document.head || document.documentElement;
        if (!parent || document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
            .idol-icon-dl-btn {
                appearance: none !important;
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                min-width: 28px !important;
                height: 28px !important;
                padding: 0 5px !important;
                margin: 0 !important;
                border: 0 !important;
                border-radius: 6px !important;
                background: transparent !important;
                color: #7a7a7a !important;
                font: 600 12px/1 system-ui, -apple-system, "Segoe UI", sans-serif !important;
                font-variant-numeric: tabular-nums !important;
                letter-spacing: -0.01em !important;
                cursor: pointer !important;
                vertical-align: middle !important;
                flex-shrink: 0 !important;
                transition: background-color 0.15s ease, color 0.15s ease !important;
            }
            .idol-icon-dl-btn:hover:not([disabled]) {
                background: rgba(0, 0, 0, 0.06) !important;
                color: #3f3f3f !important;
            }
            .idol-icon-dl-btn:active:not([disabled]) {
                background: rgba(0, 0, 0, 0.1) !important;
            }
            .idol-icon-dl-btn[disabled] {
                cursor: default !important;
                color: #4f4f4f !important;
            }
            .idol-icon-dl-btn.is-done {
                color: #3f7a5e !important;
            }
            .idol-icon-dl-btn.is-error {
                color: #b45353 !important;
            }

            /* Toast notification (auto-hides after 5s) */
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

            /* Hinatazaka BLOG info row: date + author + [icon] */
            .p-blog-article__info.idol-dl-host {
                display: flex !important;
                align-items: center !important;
                flex-wrap: wrap !important;
                gap: 6px !important;
            }
            .p-blog-article__info.idol-dl-host > .idol-icon-dl-btn {
                margin-left: 2px !important;
            }

            /* Sakurazaka BLOG hero title: centered title + [icon] */
            .com-hero-title h2.inner.idol-dl-host {
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                gap: 6px !important;
            }
            .com-hero-title h2.inner.idol-dl-host > .idol-icon-dl-btn {
                color: inherit !important;
                opacity: 0.72 !important;
            }
            .com-hero-title h2.inner.idol-dl-host > .idol-icon-dl-btn:hover:not([disabled]) {
                opacity: 1 !important;
            }

            /* Hinatazaka HISTORY photo count: [icon] 42枚 */
            .idol-history-count-wrap {
                display: inline-flex !important;
                align-items: center !important;
                gap: 4px !important;
            }
            .idol-history-count-wrap > .c-history-photo-count {
                margin: 0 !important;
            }

            /* Sakurazaka HISTORY heading: centered title + [icon] */
            .history-incommon.detail .headarea.idol-dl-host {
                display: flex !important;
                align-items: center !important;
                justify-content: center !important;
                gap: 6px !important;
                flex-wrap: wrap !important;
            }
            .history-incommon.detail .headarea.idol-dl-host > h3 {
                margin: 0 !important;
            }

            /* Hinatazaka MEMBER sort row: pill-style download button matching 並び替え */
            .p-member-filter.idol-dl-host {
                display: flex !important;
                align-items: center !important;
                justify-content: flex-start !important;
                gap: 10px !important;
                padding: 0 40px !important;
                box-sizing: border-box !important;
            }
            .p-member-filter.idol-dl-host > .c-member-filter {
                position: relative !important;
                left: auto !important;
                top: auto !important;
                flex-shrink: 0 !important;
                margin: 0 !important;
            }
            .p-member-filter.idol-dl-host > .c-member-filter > .c-select-box {
                margin-bottom: 0 !important;
            }
            .p-member-filter.idol-dl-host > .idol-icon-dl-btn {
                margin: 0 !important;
                height: 34px !important;
                min-width: 44px !important;
                padding: 0 12px !important;
                border: 1px solid rgb(231, 244, 236) !important;
                border-radius: 40px !important;
                background: #ffffff !important;
                color: rgb(136, 202, 159) !important;
                box-sizing: border-box !important;
            }
            .p-member-filter.idol-dl-host > .idol-icon-dl-btn:hover:not([disabled]) {
                background: #f4fbf6 !important;
                border-color: #cde8d7 !important;
                color: #5da87a !important;
            }
            @media (max-width: 768px) {
                .p-member-filter.idol-dl-host {
                    justify-content: center !important;
                    padding: 0 16px !important;
                }
                .p-member-filter.idol-dl-host > .c-member-filter {
                    width: min(200px, calc(100% - 56px)) !important;
                }
            }

            /* Sakurazaka MEMBER sort rows */
            .com-hero-nav.pc > ul.inner.idol-dl-host {
                position: relative !important;
            }
            .com-hero-nav.pc > ul.inner.idol-dl-host > li.idol-dl-nav-item {
                position: absolute !important;
                right: 0 !important;
                top: 50% !important;
                transform: translateY(-50%) !important;
                margin: 0 !important;
                padding: 0 !important;
                list-style: none !important;
                display: inline-flex !important;
                align-items: center !important;
            }
            .box-sort.idol-dl-host {
                display: flex !important;
                align-items: center !important;
                justify-content: space-between !important;
                gap: 10px !important;
            }
            .box-sort.idol-dl-host > .idol-icon-dl-btn {
                margin-left: auto !important;
            }
            /* Hide the mobile sort-row button when PC nav bar is visible (win_minSize = 750) */
            @media (min-width: 751px) {
                .box-sort.idol-dl-host > .idol-icon-dl-btn {
                    display: none !important;
                }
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
            if (nextPath !== parsed.pathname) {
                parsed.pathname = nextPath;
            }
            return parsed.href;
        } catch {
            return url;
        }
    }

    function getBasename(url) {
        try {
            const parts = new URL(url, location.href).pathname.split('/').filter(Boolean);
            return parts[parts.length - 1] || 'image.jpg';
        } catch {
            return 'image.jpg';
        }
    }

    function getExtension(url) {
        const base = getBasename(url);
        const match = base.match(/\.(jpe?g|png|webp|gif)$/i);
        return match ? `.${match[1].toLowerCase().replace('jpeg', 'jpg')}` : '.jpg';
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

    function formatDateTimeParts(text) {
        const m = String(text || '').match(/(\d{4})[.\/年-](\d{1,2})[.\/月-](\d{1,2})(?:\D+(\d{1,2}):(\d{2}))?/);
        if (!m) return '';
        const yy = m[1].slice(-2);
        const mm = m[2].padStart(2, '0');
        const dd = m[3].padStart(2, '0');
        if (m[4] != null && m[5] != null) {
            return `${yy}${mm}${dd}_${m[4].padStart(2, '0')}${m[5]}`;
        }
        return `${yy}${mm}${dd}`;
    }

    async function runBatchDownload(btn, getPlan) {
        const baseTitle = btn.dataset.baseTitle || btn.title;
        btn.disabled = true;
        btn.classList.remove('is-done', 'is-error');
        btn.textContent = '0/?';

        try {
            const plan = await getPlan();
            const items = plan?.items || [];
            const folder = plan?.folder ? sanitizeSegment(plan.folder, 80) : '';
            if (!items.length) {
                throw new Error('未找到可下载的图片');
            }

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
                        const res = await chrome.runtime.sendMessage({
                            type: MSG_DOWNLOAD_ONE,
                            url: item.url,
                            fallbackUrl: item.fallbackUrl || '',
                            folder,
                            filename: sanitizeFilename(item.filename),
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

            const poolSize = Math.min(CONCURRENCY, total);
            await Promise.all(Array.from({ length: poolSize }, () => worker()));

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
                btn.title = baseTitle;
            }, 1800);
        } catch (error) {
            btn.disabled = false;
            btn.classList.add('is-error');
            btn.innerHTML = ICON_DOWNLOAD;
            btn.title = baseTitle;
            showToast(String(error?.message || '获取图片失败'), true);
            setTimeout(() => btn.classList.remove('is-error'), 1800);
        }
    }

    function createIconButton(title, getPlan) {
        injectStyles();
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'idol-icon-dl-btn';
        btn.setAttribute(MOUNT_ATTR, '1');
        btn.title = title;
        btn.dataset.baseTitle = title;
        btn.setAttribute('aria-label', title);
        btn.innerHTML = ICON_DOWNLOAD;
        btn.addEventListener('click', (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!btn.disabled) runBatchDownload(btn, getPlan);
        });
        return btn;
    }

    // ------------------------------------------------------------------
    // 1. HISTORY pages
    // ------------------------------------------------------------------
    function setupHinataHistory() {
        const params = new URLSearchParams(location.search);
        if (params.get('cd') !== '104') return;
        const ct = params.get('ct');
        if (!ct) return;

        const countEl = document.querySelector('.c-history-photo-count');
        if (!countEl || countEl.closest('.idol-history-count-wrap')) return;

        const getPlan = async () => {
            const res = await fetch(`/s/official/api/list/history?ct=${encodeURIComponent(ct)}`, {
                credentials: 'include',
            });
            if (!res.ok) throw new Error(`接口错误 HTTP ${res.status}`);
            const data = await res.json();
            const list = Array.isArray(data?.history_photo) ? data.history_photo : [];
            const folder = document.title.split('|')[0].trim() || ct;
            const items = list
                .map((entry, idx) => {
                    const raw = entry?.image_src || entry?.thumb_src || '';
                    if (!raw) return null;
                    const fallbackUrl = new URL(raw, location.href).href;
                    const url = toOriginalImageUrl(fallbackUrl);
                    return {
                        url,
                        fallbackUrl,
                        filename: `${padIndex(idx, list.length)}${getExtension(url)}`,
                    };
                })
                .filter(Boolean);
            return { folder, items };
        };

        const wrap = document.createElement('div');
        wrap.className = 'idol-history-count-wrap';
        const btn = createIconButton('批量下载本帖原图', getPlan);
        countEl.before(wrap);
        wrap.append(btn, countEl);
    }

    function extractSakuraHistoryItemsFromDoc(doc) {
        const nodes = [
            ...doc.querySelectorAll('.sakura-history-detail-list .c-thumb-img, .c-thumb-img[data-download-image-path]'),
        ];
        const seen = new Set();
        const items = [];
        for (const node of nodes) {
            let raw = node.getAttribute('data-download-image-path') || '';
            if (!raw) {
                const bgEl = node.querySelector('[style*="background"]');
                const style = bgEl?.getAttribute('style') || '';
                raw = style.match(/url\(['"]?([^'")]+)['"]?\)/i)?.[1] || '';
            }
            if (!raw) continue;
            const fallbackUrl = new URL(raw, location.href).href;
            const url = toOriginalImageUrl(fallbackUrl);
            if (seen.has(url)) continue;
            seen.add(url);
            items.push({ url, fallbackUrl });
        }
        return items;
    }

    function setupSakuraHistory() {
        const headArea = document.querySelector('.history-incommon.detail .headarea');
        if (!headArea || headArea.querySelector(`[${MOUNT_ATTR}]`)) return;
        const h3 = headArea.querySelector('h3');
        if (!h3) return;

        const btn = createIconButton('批量下载本帖原图', async () => {
            let items = extractSakuraHistoryItemsFromDoc(document);
            // Fallback to re-fetching page HTML if client scripts altered or emptied .c-thumb-img nodes.
            if (!items.length) {
                const res = await fetch(location.href, { credentials: 'include' });
                if (res.ok) {
                    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
                    items = extractSakuraHistoryItemsFromDoc(doc);
                }
            }
            const folder = h3.textContent?.trim() || document.title.split('|')[0].trim() || 'sakurazaka46_history';
            const total = items.length;
            return {
                folder,
                items: items.map((item, idx) => ({
                    ...item,
                    filename: `${padIndex(idx, total)}${getExtension(item.url)}`,
                })),
            };
        });

        headArea.classList.add('idol-dl-host');
        h3.after(btn);
    }

    // ------------------------------------------------------------------
    // 2. MEMBER pages
    // ------------------------------------------------------------------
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

    function setupHinataMember() {
        const filterRow = document.querySelector('.p-member-filter');
        if (!filterRow || filterRow.querySelector(`[${MOUNT_ATTR}]`)) return;

        const btn = createIconButton('按期生批量下载成员照片', async () => {
            const container = document.querySelector('.sorted.sort-syllabary');
            if (!container) throw new Error('未找到期生列表');
            const heads = [...container.querySelectorAll('h2.c-page-subtitle')];
            const items = [];
            for (const head of heads) {
                const genNum = parseGenerationNumber(head.textContent);
                const subWrap = head.closest('.p-page-head-sub');
                const contentWrap = subWrap?.nextElementSibling;
                const lis = [...(contentWrap?.querySelectorAll('li.p-member__item') || [])];
                lis.forEach((li, idx) => {
                    const img = li.querySelector('.c-member__thumb img');
                    const raw = img?.getAttribute('src') || '';
                    if (!raw) return;
                    const name = (li.querySelector('.c-member__name')?.textContent || '').replace(/\s+/g, '');
                    const fallbackUrl = new URL(raw, location.href).href;
                    const url = toOriginalImageUrl(fallbackUrl);
                    const seq = padIndex(idx, lis.length);
                    items.push({
                        url,
                        fallbackUrl,
                        filename: `${genNum}_${seq}_${name || li.getAttribute('data-member') || idx + 1}${getExtension(url)}`,
                    });
                });
            }
            return { folder: '日向坂46_成员照片', items };
        });

        filterRow.classList.add('idol-dl-host');
        filterRow.append(btn);
    }

    function setupSakuraMember() {
        const getPlan = async () => {
            const params = new URLSearchParams(location.search);
            let doc = document;
            if (params.get('display') !== 'generation') {
                const res = await fetch('/s/s46/search/artist?ima=0000&display=generation', {
                    credentials: 'include',
                });
                if (!res.ok) throw new Error(`加载期生列表失败 HTTP ${res.status}`);
                doc = new DOMParser().parseFromString(await res.text(), 'text/html');
            }
            const hiddenIds = extractHiddenMemberIds(doc);
            const wraps = [...doc.querySelectorAll('.col2-wrap')].filter((w) =>
                /期生/.test(w.querySelector('.com-title-type0')?.textContent || ''),
            );
            const items = [];
            for (const wrap of wraps) {
                const genNum = parseGenerationNumber(wrap.querySelector('.com-title-type0')?.textContent || '');
                const rawLis = [...wrap.querySelectorAll('li.box[data-member]')];
                const visibleLis = rawLis.filter((li) => !hiddenIds.has(li.getAttribute('data-member')));
                visibleLis.forEach((li, idx) => {
                    const img = li.querySelector('img');
                    const raw = img?.getAttribute('src') || '';
                    if (!raw) return;
                    const name = (li.querySelector('.name')?.textContent || img?.getAttribute('alt') || '').replace(/\s+/g, '');
                    const fallbackUrl = new URL(raw, location.href).href;
                    const url = toOriginalImageUrl(fallbackUrl);
                    const seq = padIndex(idx, visibleLis.length);
                    items.push({
                        url,
                        fallbackUrl,
                        filename: `${genNum}_${seq}_${name || li.getAttribute('data-member') || idx + 1}${getExtension(url)}`,
                    });
                });
            }
            return { folder: '櫻坂46_成员照片', items };
        };

        // PC: right side of sort navigation bar
        const navUl = document.querySelector('.com-hero-nav.pc > ul.inner');
        if (navUl && !navUl.querySelector(`[${MOUNT_ATTR}]`)) {
            const li = document.createElement('li');
            li.className = 'idol-dl-nav-item';
            li.append(createIconButton('按期生批量下载成员照片', getPlan));
            navUl.classList.add('idol-dl-host');
            navUl.append(li);
        }

        // Mobile: same row as 並べ替え button (hidden on PC via CSS)
        const sortBox = document.querySelector('.box-sort');
        if (sortBox && !sortBox.querySelector(`[${MOUNT_ATTR}]`)) {
            sortBox.classList.add('idol-dl-host');
            sortBox.append(createIconButton('按期生批量下载成员照片', getPlan));
        }
    }

    // ------------------------------------------------------------------
    // 3. BLOG detail pages
    // ------------------------------------------------------------------
    function collectBlogImages(container) {
        const imgs = [...container.querySelectorAll('img')];
        const seen = new Set();
        const items = [];
        for (const img of imgs) {
            if (img.classList.contains('cover_png')) continue;
            const raw = img.currentSrc || img.getAttribute('src') || '';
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
            items.push({ url, fallbackUrl });
        }
        return items.map((item, idx) => ({
            ...item,
            filename: `${padIndex(idx, items.length)}_${getBasename(item.url)}`,
        }));
    }

    function setupHinataBlog() {
        const bodyEl = document.querySelector('.c-blog-article__text');
        const infoRow = document.querySelector('.p-blog-article__info');
        if (!bodyEl || !infoRow || infoRow.querySelector(`[${MOUNT_ATTR}]`)) return;
        const previewItems = collectBlogImages(bodyEl);
        if (!previewItems.length) return;

        const btn = createIconButton(`下载博客全部 ${previewItems.length} 张图片`, async () => {
            const title = (document.querySelector('.c-blog-article__title')?.textContent || '').trim();
            const dateText = (document.querySelector('.c-blog-article__date')?.textContent || '').trim();
            const author = (document.querySelector('.c-blog-article__name')?.textContent || '').replace(/\s+/g, '');
            const dt = formatDateTimeParts(dateText);
            const folder = [author, dt, title].filter(Boolean).join('_');
            return { folder, items: collectBlogImages(bodyEl) };
        });

        infoRow.classList.add('idol-dl-host');
        infoRow.append(btn);
    }

    function setupSakuraBlog() {
        const bodyEl = document.querySelector('.box-article');
        const heroHeading = document.querySelector('.com-hero-title h2.inner');
        if (!bodyEl || !heroHeading || heroHeading.querySelector(`[${MOUNT_ATTR}]`)) return;
        const previewItems = collectBlogImages(bodyEl);
        if (!previewItems.length) return;

        const btn = createIconButton(`下载博客全部 ${previewItems.length} 张图片`, async () => {
            const title = (document.querySelector('.title-wrap .title, h1.title')?.textContent || '').trim();
            const dateText = (document.querySelector('.blog-foot .date')?.textContent || '').trim();
            const authorRaw =
                document.querySelector('.blog-foot .name')?.textContent ||
                (heroHeading.textContent || '').replace(/公式ブログ.*$/, '');
            const author = authorRaw.replace(/\s+/g, '');
            const dt = formatDateTimeParts(dateText);
            const folder = [author, dt, title].filter(Boolean).join('_');
            return { folder, items: collectBlogImages(bodyEl) };
        });

        heroHeading.classList.add('idol-dl-host');
        heroHeading.append(btn);
    }

    // ------------------------------------------------------------------
    // Router
    // ------------------------------------------------------------------
    function init() {
        const path = location.pathname;
        if (IS_HINATA) {
            if (path.startsWith('/s/official/contents_list')) setupHinataHistory();
            else if (path.startsWith('/s/official/search/artist')) setupHinataMember();
            else if (path.startsWith('/s/official/diary/detail/')) setupHinataBlog();
        } else {
            if (path.startsWith('/s/s46/contents_list')) setupSakuraHistory();
            else if (path.startsWith('/s/s46/search/artist')) setupSakuraMember();
            else if (path.startsWith('/s/s46/diary/detail/')) setupSakuraBlog();
        }
    }

    init();
    const observer = new MutationObserver(init);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    window.addEventListener('load', init, { once: true });
})();
