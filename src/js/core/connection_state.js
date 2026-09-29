// Connection State Machine
// Central manager for server / data-stream connection states and UI visibility

const ConnectionState = {
    // State
    _serverUp: false,
    _streamUp: false,
    _streamEverConnected: false,  // Track if the stream was ever connected (for auto-open logic)
    _dashyOn: true,  // dp_dev_dashy, set during init
    _isOffroad: false,

    // UI elements (set during init)
    _loadingScreen: null,
    _loadingStatus: null,

    // Retry
    _retryTimeout: null,
    _retryFn: null,

    init(retryFn) {
        this._loadingScreen = document.getElementById('loading-screen');
        this._loadingStatus = document.getElementById('loading-status');
        this._retryFn = retryFn;
    },

    // Setters
    setServerUp(up) {
        this._serverUp = up;
        this._update();
    },

    setStreamUp(up) {
        this._streamUp = up;
        this._update();
    },

    setDashyOn(on) {
        this._dashyOn = on;
        this._update();
    },

    setOffroad(offroad) {
        this._isOffroad = offroad;
        this._update();
    },

    // Getters
    isServerUp() { return this._serverUp; },
    isStreamUp() { return this._streamUp; },
    isDashyOn() { return this._dashyOn; },
    isOffroad() { return this._isOffroad; },

    // Show loading with message and start retry
    showLoading(message = 'Connecting to device...') {
        if (this._loadingScreen) {
            this._loadingScreen.style.display = 'flex';
        }
        if (this._loadingStatus) {
            this._loadingStatus.textContent = message;
        }
    },

    hideLoading() {
        if (this._loadingScreen) {
            this._loadingScreen.style.display = 'none';
        }
    },

    startRetry(delay = 2000) {
        clearTimeout(this._retryTimeout);
        if (this._retryFn) {
            this._retryTimeout = setTimeout(() => {
                this._retryFn();
            }, delay);
        }
    },

    stopRetry() {
        clearTimeout(this._retryTimeout);
    },

    // Central state update - determines what to show
    _update() {
        console.log('[ConnectionState] _update: server=' + this._serverUp + ', stream=' + this._streamUp + ', dashy=' + this._dashyOn + ', offroad=' + this._isOffroad);

        // Rule 1: Server down -> loading overlay
        if (!this._serverUp) {
            this.showLoading('Server unavailable. Retrying...');
            // Settings panel can stay open underneath, but loading is on top
            return;
        }

        // Server is up - hide loading
        this.hideLoading();

        // Rule 2: dashy OFF -> settings with no close button
        if (!this._dashyOn) {
            if (window.PanelOverlay) {
                PanelOverlay.setHudEnabled(false);
                if (!PanelOverlay._isOpen) {
                    PanelOverlay.show('settings');
                }
            }
            return;
        }

        // Rule 2.5: offroad -> settings with no close button. Same surface as
        // Rule 2: there is no HUD to close to, so the button hides rather than
        // showing the "reconnecting" spinner (the stream is fine, just idle).
        if (this._isOffroad) {
            if (window.PanelOverlay) {
                PanelOverlay.setConnected(this._streamUp);
                PanelOverlay.setHudEnabled(false);
                if (!PanelOverlay._isOpen) {
                    PanelOverlay.show('settings');
                }
            }
            return;
        }

        // Rule 3 & 4: dashy ON - close button depends on the stream
        if (window.PanelOverlay) {
            // Set connected state FIRST (before setHudEnabled which also calls _updateCloseButton)
            PanelOverlay.setConnected(this._streamUp);
            PanelOverlay.setHudEnabled(true);

            // Only auto-open settings if the stream was connected before and then disconnected
            // (not on initial load - let user see HUD directly)
            if (!this._streamUp && this._streamEverConnected && !PanelOverlay._isOpen) {
                PanelOverlay.show('settings');
            }
        }

        // Rule 5: dashy ON, stream ON, panel not open -> HUD is visible
        // (handled by user closing panel)
    },

    // Called when server connection attempt fails
    onServerFailed() {
        console.log('[ConnectionState] onServerFailed');
        this._streamUp = false;  // Server down means the stream is also down
        this.setServerUp(false);
        this.startRetry();
    },

    // Called when server connection succeeds
    onServerConnected() {
        console.log('[ConnectionState] onServerConnected');
        // The data stream may have connected before the server was marked up.
        // Coerce to boolean — dataStream.isConnected() can short-circuit to
        // null before the WS is created.
        this._streamUp = !!(window.dataStream && dataStream.isConnected());

        // Snapshot panel state BEFORE setServerUp triggers _update — if
        // _update opens the panel (Rules 2 / 2.5 / 3-initial-show), the
        // freshly-opened panel already loaded its tab content. A second
        // reload() here would race with that initial load and double-render.
        const wasOpen = !!(window.PanelOverlay && PanelOverlay._isOpen);
        this.setServerUp(true);
        this.stopRetry();
        if (wasOpen) {
            PanelOverlay.reload();
        }
    },

    // Called when the data stream connects
    onStreamConnected() {
        console.log('[ConnectionState] onStreamConnected, serverUp=' + this._serverUp);
        if (this._serverUp) {
            this._streamEverConnected = true;
            this.setStreamUp(true);
        }
    },

    // Called when the data stream disconnects
    onStreamDisconnected() {
        console.log('[ConnectionState] onStreamDisconnected');
        this.setStreamUp(false);
    }
};

window.ConnectionState = ConnectionState;
