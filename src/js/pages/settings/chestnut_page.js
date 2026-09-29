// --- Chestnut (eGPU) — page controller ---
// The big driving model is ~1.7GB, so dragonpilot ships a metafile and the
// device downloads the chunks into a cache outside the git tree. That download
// only runs while parked, which is exactly when someone is looking at dashy.
//
// Two sources, deliberately. chestnutStateExt on the stream is what chestnutd is
// doing right now, and updates as it happens. /api/chestnut/info is what is
// actually on disk - bytes verified against the metafile's sizes, whether the
// manifest was written, which build is pinned - and it answers even if chestnutd
// is not running, which is also what gates the tab existing at all.
const ChestnutPage = {
    POLL_MS: 10000,   // disk re-read
    PAINT_MS: 500,    // repaint from the stream

    // What to say first. `state` is chestnutd's live word when the stream has one
    // (idle/checking/downloading/ready/blocked/failed); without it the disk
    // reading has to be interpreted.
    headline(info) {
        if (info.ready || info.state === 'ready') return { text: tr('Model ready'), cls: 'text-success' };
        if (info.state === 'failed') return { text: tr('Download failed'), cls: 'text-error' };
        if (info.state === 'blocked') return { text: tr('Download blocked'), cls: 'text-warning' };
        if (!info.present) return { text: tr('No eGPU detected'), cls: 'text-base-content/60' };
        if (!info.enabled) return { text: tr('Download disabled'), cls: 'text-base-content/60' };
        if (info.state === 'checking') return { text: tr('Checking'), cls: 'text-info' };
        if (info.bytesTotal && info.bytesDone >= info.bytesTotal) return { text: tr('Verifying'), cls: 'text-info' };
        return { text: tr('Downloading'), cls: 'text-info' };
    },

    // Live stream state overlaid on the last disk reading. A live 0 is a real
    // value (a fresh download after a superseded model), so only null/undefined
    // fall back to disk.
    merge(info, live) {
        if (!live) return info;
        return {
            ...info,
            state: live.state,
            detail: live.detail || info.detail,
            chunksDone: live.chunksDone ?? info.chunksDone,
            chunksTotal: live.chunksTotal ?? info.chunksTotal,
            bytesDone: live.bytesDone ?? info.bytesDone,
            bytesTotal: live.bytesTotal ?? info.bytesTotal,
            ready: live.state === 'ready' || info.ready,
        };
    },

    render(container) {
        const ctx = { timer: null, paintTimer: null, info: null, failed: false };

        container.innerHTML = '';
        const root = createElement('div', 'w-full');
        container.appendChild(root);

        const header = createElement('div', 'hud-section-title mb-3 flex items-center gap-1.5 px-1');
        header.innerHTML = `${Icons.render('activity', 14, 'inline-block')} ${tr('eGPU MODEL')}`;
        root.appendChild(header);

        const statusCard = createElement('div', 'card bg-base-200 p-4 mb-3');
        root.appendChild(statusCard);

        const detailCard = createElement('div', 'card bg-base-200 p-4');
        root.appendChild(detailCard);

        const fmtMB = (b) => `${Math.round((b || 0) / 1048576)} MB`;

        function renderStatus(info) {
            const pct = info.bytesTotal ? Math.floor((info.bytesDone / info.bytesTotal) * 100) : 0;
            const h = ChestnutPage.headline(info);
            // The bar is hidden once ready: a permanently full progress bar reads
            // like something is still happening.
            const bar = info.ready ? '' : `
                <progress class="progress progress-info w-full mt-3" value="${pct}" max="100"></progress>
                <div class="flex justify-between text-xs text-base-content/60 mt-1">
                    <span>${fmtMB(info.bytesDone)} / ${fmtMB(info.bytesTotal)}</span>
                    <span>${info.chunksDone} / ${info.chunksTotal} ${tr('chunks')} &middot; ${pct}%</span>
                </div>`;
            statusCard.innerHTML = `<div class="text-lg font-semibold ${h.cls}">${h.text}</div>${bar}`;
            if (info.detail) {
                // detail carries chestnutd's last error text, which quotes the
                // server's reply - never markup, so it goes in as text.
                const d = createElement('div', 'text-sm text-base-content/70 mt-1', { textContent: info.detail });
                statusCard.insertBefore(d, statusCard.children[1] || null);
            }
        }

        function row(label, value) {
            return `<div class="flex justify-between py-1 border-b border-base-300 last:border-0">
                        <span class="text-base-content/60">${label}</span>
                        <span class="font-mono text-right break-all">${value}</span>
                    </div>`;
        }

        function renderDetail(info) {
            detailCard.innerHTML = `<div class="text-sm">
                ${row(tr('eGPU attached'), info.present ? tr('yes') : tr('no'))}
                ${row(tr('Auto download'), info.enabled ? tr('on') : tr('off'))}
                ${row(tr('Cached'), `${fmtMB(info.bytesDone)} / ${fmtMB(info.bytesTotal)}`)}
                ${row(tr('Chunks'), `${info.chunksDone} / ${info.chunksTotal}`)}
                ${row(tr('Pinned build'), (info.commit || '').slice(0, 10) || '&mdash;')}
            </div>`;
        }

        function paint() {
            // Absent live state (stream not up yet) just means we show disk truth.
            const info = ctx.info && ChestnutPage.merge(ctx.info, (window.sm || {})['chestnutStateExt']);
            if (!info) return;
            renderStatus(info);
            renderDetail(info);
        }

        async function poll() {
            try {
                const info = await Api.get('/api/chestnut/info');
                if (!info || info.error) throw new Error('unavailable');
                ctx.info = info;
                ctx.failed = false;
                paint();
            } catch {
                // Keep the last good values on a transient failure; only say so
                // when we never had any.
                if (!ctx.info && !ctx.failed) {
                    ctx.failed = true;
                    statusCard.innerHTML = `<div class="text-base-content/60">${tr('eGPU status unavailable')}</div>`;
                    detailCard.innerHTML = '';
                }
            }
        }

        statusCard.innerHTML = '<div class="text-center p-4"><span class="loading loading-spinner loading-md"></span></div>';
        poll();
        // Repaint from the stream often; re-read disk rarely - it costs an HTTP
        // round trip and a directory stat per chunk, and none of it moves fast.
        ctx.paintTimer = setInterval_tracked(paint, ChestnutPage.PAINT_MS);
        ctx.timer = setInterval_tracked(poll, ChestnutPage.POLL_MS);

        return {
            destroy() {
                if (ctx.timer) { clearInterval_tracked(ctx.timer); ctx.timer = null; }
                if (ctx.paintTimer) { clearInterval_tracked(ctx.paintTimer); ctx.paintTimer = null; }
            },
        };
    },
};

window.ChestnutPage = ChestnutPage;
