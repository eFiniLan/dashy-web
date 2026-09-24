// --- Chestnut (eGPU) — page controller ---
// The big driving model is ~1.7GB, so dragonpilot ships a metafile and the
// device downloads the chunks into a cache outside the git tree. That download
// only runs while parked, which is exactly when someone is looking at dashy.
//
// Polls /api/chestnut/info rather than reading the dashyState stream: the
// endpoint is served by serverd, which is always up, so the page still answers
// when dashyd is not running. Nothing here moves fast enough to need the stream.
const ChestnutPage = {
    POLL_MS: 2000,

    render(container) {
        const ctx = { timer: null, info: null, failed: false };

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

        function headline(info) {
            if (!info.present && !info.ready) return { text: tr('No eGPU detected'), cls: 'text-base-content/60' };
            if (info.ready) return { text: tr('Model ready'), cls: 'text-success' };
            if (!info.enabled) return { text: tr('Download disabled'), cls: 'text-base-content/60' };
            if (info.bytesTotal && info.bytesDone >= info.bytesTotal) return { text: tr('Verifying'), cls: 'text-info' };
            return { text: tr('Downloading'), cls: 'text-info' };
        }

        function renderStatus(info) {
            const pct = info.bytesTotal ? Math.floor((info.bytesDone / info.bytesTotal) * 100) : 0;
            const h = headline(info);
            // The bar is hidden once ready: a permanently full progress bar reads
            // like something is still happening.
            const bar = info.ready ? '' : `
                <progress class="progress progress-info w-full mt-3" value="${pct}" max="100"></progress>
                <div class="flex justify-between text-xs text-base-content/60 mt-1">
                    <span>${fmtMB(info.bytesDone)} / ${fmtMB(info.bytesTotal)}</span>
                    <span>${info.chunksDone} / ${info.chunksTotal} ${tr('chunks')} &middot; ${pct}%</span>
                </div>`;
            const detail = info.detail ? `<div class="text-sm text-base-content/70 mt-2">${info.detail}</div>` : '';
            statusCard.innerHTML = `<div class="text-lg font-semibold ${h.cls}">${h.text}</div>${detail}${bar}`;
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

        async function poll() {
            try {
                const info = await Api.get('/api/chestnut/info');
                if (!info || info.error) throw new Error('unavailable');
                ctx.info = info;
                ctx.failed = false;
                renderStatus(info);
                renderDetail(info);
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
        ctx.timer = setInterval_tracked(poll, ChestnutPage.POLL_MS);

        return {
            destroy() {
                if (ctx.timer) { clearInterval_tracked(ctx.timer); ctx.timer = null; }
            },
        };
    },
};

window.ChestnutPage = ChestnutPage;
