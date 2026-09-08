// Tesla Theme - Main Theme Class
// Full-width data-driven HUD over telemetry (no map, no video).

class TeslaTheme {
    constructor() {
        this._enabled = true;
        this._canvas = null;
        this._ctx = null;
        this._alertRenderer = new AlertRenderer();
        this._clickOverlay = null;
        this._bootStartTs = 0;
        this._bootOverlay = null;
    }

    // Boot sequence timings (ms). Logo fades in, holds, fades out
    // while the HUD canvas elements stagger-reveal underneath.
    static BOOT_DURATION_MS = 900;
    static BOOT_LOGO_FADE_IN_MS = 250;
    static BOOT_LOGO_HOLD_MS = 350;
    static BOOT_LOGO_FADE_OUT_MS = 300;
    static BOOT_HUD_REVEAL_START_MS = 600;

    async init(canvas, ctx) {
        this._canvas = canvas;
        this._ctx = ctx;
        this._enabled = true;

        const hudContent = document.getElementById('hud-page-content');

        // Transparent full-width click overlay (canvas has pointer-events: none)
        this._clickOverlay = document.createElement('div');
        this._clickOverlay.style.cssText = `
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            height: 100%;
            z-index: 10;
            pointer-events: auto;
        `;
        this._clickOverlay.addEventListener('click', (e) => {
            const canvasRect = canvas.getBoundingClientRect();
            const scaleX = canvas.width / canvasRect.width;
            const scaleY = canvas.height / canvasRect.height;
            const x = (e.clientX - canvasRect.left) * scaleX;
            const y = (e.clientY - canvasRect.top) * scaleY;

            if (HudRenderer.hitTestSetSpeed(x, y)) {
                this._toggleExperimentalMode();
            }
        });
        hudContent.appendChild(this._clickOverlay);

        SettingsButton.create(hudContent);

        // Boot wordmark overlay — separate DOM layer with its own CSS
        // animation, removes itself after BOOT_DURATION_MS so it has
        // zero runtime cost during normal driving.
        this._bootStartTs = Date.now();
        this._bootOverlay = document.createElement('div');
        this._bootOverlay.className = 'tesla-boot-overlay';
        this._bootOverlay.innerHTML = `
            <img src="/icons/dashy.png" class="tesla-boot-logo" alt="DASHY">
            <div class="tesla-boot-subtitle">by dragonpilot</div>
        `;
        hudContent.appendChild(this._bootOverlay);
        setTimeout(() => {
            if (this._bootOverlay && this._bootOverlay.parentNode) {
                this._bootOverlay.parentNode.removeChild(this._bootOverlay);
                this._bootOverlay = null;
            }
        }, TeslaTheme.BOOT_DURATION_MS + 100);

        return true;
    }

    update(sm) {
        // Telemetry-only theme: nothing to update outside render().
    }

    render(ctx, w, h) {
        if (!this._enabled) return false;

        const timestamp = Date.now();
        const sm = window.sm || {};
        const rect = { x: 0, y: 0, width: w, height: h };

        // Cluster renders normally from frame 1. The boot wordmark
        // overlay is a separate DOM layer with its own CSS animation
        // and sits on top until ~900ms; canvas-gating was fragile
        // because the main draw loop early-returns when sm.frame
        // hasn't incremented.
        ModelRenderer.draw(ctx, rect, sm, timestamp, w);
        HudRenderer.draw(ctx, rect, sm, timestamp, w);
        this._alertRenderer.render(rect, sm);

        return false;
    }

    destroy() {
        this._enabled = false;
        if (this._clickOverlay && this._clickOverlay.parentNode) {
            this._clickOverlay.parentNode.removeChild(this._clickOverlay);
            this._clickOverlay = null;
        }
        if (this._bootOverlay && this._bootOverlay.parentNode) {
            this._bootOverlay.parentNode.removeChild(this._bootOverlay);
            this._bootOverlay = null;
        }
        if (this._alertRenderer) this._alertRenderer.destroy();
        // SettingsButton cleanup handled by orchestrator
    }

    async _toggleExperimentalMode() {
        if (!window.sm?.selfdriveState) return;

        const newMode = !window.sm.selfdriveState.experimentalMode;

        try {
            const response = await fetch('/api/settings/params/ExperimentalMode', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ value: newMode })
            });

            if (response.ok) {
                // Update local state immediately for responsive UI
                window.sm.selfdriveState.experimentalMode = newMode;
            }
        } catch (e) {
            console.error('[TeslaTheme] Failed to toggle experimental mode:', e);
        }
    }
}

window.TeslaTheme = TeslaTheme;
