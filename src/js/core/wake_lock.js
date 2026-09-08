// --- Screen Wake Lock ---
//
// Keeps the screen awake while the user is viewing the visualization (the HUD),
// releasing it when a settings/files panel is open or the tab is hidden. Uses
// the Screen Wake Lock API, which requires a secure context (HTTPS or
// localhost) — over plain HTTP on the LAN `navigator.wakeLock` is absent and
// this degrades to a no-op.
//
// The lock is auto-released by the browser whenever the page is hidden, so we
// re-acquire on visibilitychange whenever the visualization is still wanted.

const WakeLock = {
    _sentinel: null,
    _want: false,   // true while the visualization is the active view

    async _acquire() {
        if (this._sentinel || !('wakeLock' in navigator)) return;
        try {
            this._sentinel = await navigator.wakeLock.request('screen');
            // Clear our handle if the browser releases it (e.g. tab hidden).
            this._sentinel.addEventListener('release', () => { this._sentinel = null; });
        } catch {
            // Denied (insecure context, not visible, policy) — leave it off.
            this._sentinel = null;
        }
    },

    _release() {
        if (this._sentinel) {
            this._sentinel.release().catch(() => {});
            this._sentinel = null;
        }
    },

    // Called when the view changes (panel open/close). Wanted = viewing the viz.
    setWanted(want) {
        this._want = !!want;
        this._apply();
    },

    _apply() {
        if (this._want && document.visibilityState === 'visible') {
            this._acquire();
        } else {
            this._release();
        }
    },

    init() {
        // A wake lock drops when the page hides; re-evaluate when it returns.
        document.addEventListener('visibilitychange', () => this._apply());
        this._want = true;   // the visualization is the default view on load
        this._apply();
    },
};

window.WakeLock = WakeLock;
