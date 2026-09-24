// --- HUD Page Orchestrator ---
// Depends on: state, eventBus, dataStream (core/data_stream.js)
// Tesla theme is fully self-contained (owns TeslaViz)

// --- HUD State ---

// Track when tab was hidden for background detection
let tabHiddenTime = 0;


// Create SubMaster-like object to match Python API
const sm = {
    'modelV2': null,
    'extrinsicsCalibration': null,
    'longitudinalPlan': null,
    'radarState': null,
    'radarTracks': null,
    'selfdriveState': null,
    'deviceState': null,
    'carState': null,
    'carParams': null,
    'controlsState': null,
    'controlsStateExt': { alkaActive: false },
    'narrowRoadCameraState': null,
    'driverStateV2': null,
    'driverMonitoringState': null,

    recv_frame: {},
    recv_time: {},
    updated: {},
    valid: {},
    seen: {},
    frame: 0
};

// Current theme instance
let currentTheme = null;

// Track timing for health checks
let startedTime = 0;
let startedFrame = 0;
let lastSelfdriveStateTime = 0;

// UI state object to match Python
const ui_state = {
    sm: sm,
    started_frame: 0,
    status: 'DISENGAGED',
    engaged: false
};

// Expose for debugging and theme access
window.ui_state = ui_state;
window.sm = sm;

// Expose current theme for settings access
window.getCurrentTheme = () => currentTheme;


// --- DOM References (set during init) ---
let _hudPage = null;
let _hudContent = null;
let _uiCanvas = null;
let _ctx = null;

// CSS-pixel logical dimensions of the canvas (the backing store is dpr× this).
let _logicalWidth = 0;
let _logicalHeight = 0;

// --- Resource tracking for cleanup ---
let _screenUnsubscribe = null;
let _stateUnsubscribers = [];  // Cleanup functions for state subscriptions
let _eventListenerCleanups = [];  // Cleanup functions for event listeners

async function initHUD(elements) {
    _hudPage = elements.hudPage;
    _hudContent = elements.hudContent;
    _uiCanvas = elements.uiCanvas;
    _ctx = _uiCanvas.getContext('2d');

    // Initialize WebSocket connection with callbacks
    dataStream.init({
        onStatus: updateStatus,
        onData: handleStreamData,
        // Not gated on the HUD: the stream also feeds the settings and eGPU
        // pages, and dashyd keeps publishing (at a low rate) with the HUD off.
        isEnabled: () => true
    });

    // Load and initialize Tesla theme
    await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = '/js/themes/tesla.js';
        script.onload = () => resolve();
        script.onerror = () => reject(new Error('Failed to load Tesla theme'));
        document.head.appendChild(script);
    });
    currentTheme = new TeslaTheme();
    if (_uiCanvas) _uiCanvas.style.pointerEvents = 'none';
    if (currentTheme.init) await currentTheme.init(_uiCanvas, _ctx);

    // Make sure Geist Mono is parsed before the canvas first paints with it;
    // otherwise the first ~50–150ms shows the fallback then snaps.
    if (document.fonts?.load) {
        try { await document.fonts.load('64px "Geist Mono"'); } catch (e) {}
    }

    window.animationFrameId = requestAnimationFrame(draw);

    // Subscribe to ScreenObserver for resize/orientation changes
    _screenUnsubscribe = ScreenObserver.subscribe((screenState) => {
        setCanvasSize(screenState);
    });

    // Handle clicks on canvas for themes that need it
    const canvasClickHandler = (e) => {
        if (currentTheme && currentTheme.handleClick) {
            const rect = _uiCanvas.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const y = e.clientY - rect.top;

            // If theme handles the click, stop it from bubbling to hudContent
            if (currentTheme.handleClick(x, y)) {
                e.stopPropagation();
            }
        }
    };
    _uiCanvas.addEventListener('click', canvasClickHandler);
    _eventListenerCleanups.push(() => _uiCanvas.removeEventListener('click', canvasClickHandler));

    // Restart draw loop and check stream connection when tab becomes visible again
    const visibilityHandler = () => {
        if (document.hidden) {
            // Track when tab was hidden
            tabHiddenTime = Date.now();
        } else if (state.get('ui.hudEnabled')) {
            // Tab became visible again
            const hiddenDuration = tabHiddenTime > 0 ? Date.now() - tabHiddenTime : 0;

            // Always cancel-then-restart on resume: mobile browsers can suspend
            // a scheduled RAF callback without firing it, leaving animationFrameId
            // pointing at a frame that will never run.
            if (window.animationFrameId) {
                cancelAnimationFrame(window.animationFrameId);
                window.animationFrameId = null;
            }
            window.animationFrameId = requestAnimationFrame(draw);

            // Force reconnect if tab was hidden for more than 3 seconds
            // Mobile browsers may suspend the WebSocket while in background.
            if (hiddenDuration > 3000) {
                console.log(`Tab was hidden for ${hiddenDuration}ms, forcing data-stream reconnect`);
                dataStream.connect();
            }
        }
    };
    document.addEventListener('visibilitychange', visibilityHandler);
    _eventListenerCleanups.push(() => document.removeEventListener('visibilitychange', visibilityHandler));

    // Start drawing immediately (don't wait for resize observer)
    setCanvasSize();
}

function setCanvasSize(screenState) {
    // CSS-pixel dimensions of the page area we draw into.
    const width = screenState?.width || _hudContent.getBoundingClientRect().width;
    const height = screenState?.height || _hudContent.getBoundingClientRect().height;
    const dpr = window.devicePixelRatio || 1;

    if (width <= 0) return;

    const backingW = Math.round(width * dpr);
    const backingH = Math.round(height * dpr);
    if (_uiCanvas.width === backingW && _uiCanvas.height === backingH) return;

    // Backing store at device-pixel resolution; CSS size at logical pixels;
    // ctx scaled so subsequent draw calls work in CSS-pixel coords.
    // Setting canvas.width resets all context state, so re-apply ctx.scale().
    _uiCanvas.width = backingW;
    _uiCanvas.height = backingH;
    _uiCanvas.style.width = width + 'px';
    _uiCanvas.style.height = height + 'px';
    _ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    _logicalWidth = width;
    _logicalHeight = height;

    if (currentTheme && currentTheme.onResize) {
        currentTheme.onResize(width, height, screenState || ScreenObserver.getState());
    }
}

/**
 * Handle data received from the WebSocket stream
 * Updates sm object and timing trackers
 */
function handleStreamData(topic, data) {
    const now = Date.now();

    // Update sm object
    sm[topic] = data;
    sm.recv_frame[topic] = sm.frame;
    sm.recv_time[topic] = now / 1000.0;
    sm.updated[topic] = true;
    sm.valid[topic] = data !== null;
    sm.seen[topic] = true;

    // Track selfdriveState for health checks
    if (topic === 'selfdriveState') {
        lastSelfdriveStateTime = now;
        if (startedTime === 0) {
            startedTime = now;
            startedFrame = sm.frame;
        }
    }

    sm.frame++;
}

function updateStatus(text, color) {
    StatusBar.updateStatus(text, color);
}

function cleanup() {
    // Clear data-stream resources
    dataStream.cleanup();

    if (window.animationFrameId) {
        cancelAnimationFrame(window.animationFrameId);
        window.animationFrameId = null;
    }

    // Clean up state subscriptions
    _stateUnsubscribers.forEach(unsubscribe => {
        if (typeof unsubscribe === 'function') {
            unsubscribe();
        }
    });
    _stateUnsubscribers = [];

    // Clean up event listeners
    _eventListenerCleanups.forEach(cleanup => {
        if (typeof cleanup === 'function') {
            cleanup();
        }
    });
    _eventListenerCleanups = [];

    // Unsubscribe from ScreenObserver
    if (_screenUnsubscribe) {
        _screenUnsubscribe();
        _screenUnsubscribe = null;
    }

    // Clean up settings button
    SettingsButton.destroy();

    // Clean up status bar
    StatusBar.cleanup();

    // Destroy current theme if active
    if (currentTheme && currentTheme.destroy) {
        currentTheme.destroy();
        currentTheme = null;
    }
}

// Store initial data for later stream connection
let _initialData = null;
let _initPollTimer = null;
let _lastOffroad = null;
let _lastDashyOn = null;

// Periodically refresh dp_dev_dashy + isOffroad so the client reacts
// to the car going on/offroad and to dashy being toggled, not just
// the initial /api/init reply. ConnectionState rules then handle the
// surface change (HUD vs settings overlay).
function _startInitRefreshPoll() {
    clearInterval_tracked(_initPollTimer);
    _initPollTimer = setInterval_tracked(async () => {
        try {
            const data = await Api.init();

            if (_lastDashyOn !== null && data.dp_dev_dashy !== _lastDashyOn) {
                ConnectionState.setDashyOn(data.dp_dev_dashy !== false);
            }
            _lastDashyOn = data.dp_dev_dashy !== false;

            if (_lastOffroad !== null && !!data.isOffroad !== _lastOffroad) {
                ConnectionState.setOffroad(!!data.isOffroad);
                // Ensure the stream is up across the transition in either
                // direction; connect() is a no-op when it already is.
                dataStream.connect();
            }
            _lastOffroad = !!data.isOffroad;
        } catch (e) {
            // Server went down — bail out of polling; findDeviceAndConnect
            // will retry from the top.
            clearInterval_tracked(_initPollTimer);
            _initPollTimer = null;
            ConnectionState.onServerFailed();
        }
    }, 5000);
}

async function findDeviceAndConnect() {
    const host = Api.getHost();
    dataStream.setHost(host);
    console.log('[Init] Connecting to device at:', host);

    try {
        _initialData = await Api.init();
        console.log('[Init] Device connected, fetching settings...');

        // Server connected first (before setDashyOn, to prevent double-render
        // when onServerConnected() calls reload() while settings tab is loading)
        ConnectionState.onServerConnected();

        // Check if HUD is enabled via dp_dev_dashy
        if (_initialData.dp_dev_dashy === false) {
            ConnectionState.setDashyOn(false);
        }

        // Track initial values so the refresh poll can detect transitions
        _lastDashyOn = _initialData.dp_dev_dashy !== false;
        _lastOffroad = !!_initialData.isOffroad;

        // Check if vehicle is offroad. The stream comes up either way: dashyd
        // publishes in both states, and the settings/eGPU pages read it while
        // parked - which is the only time the eGPU download has anything to say.
        ConnectionState.setOffroad(!!_initialData.isOffroad);
        dataStream.connect();

        // Keep refreshing both flags so offroad↔onroad and dashy
        // toggles take effect without a page reload.
        _startInitRefreshPoll();
    } catch (e) {
        console.error('[Init] Failed to connect:', e);
        ConnectionState.onServerFailed();
    }
}

function disableHudPage() {
    state.set('ui.hudEnabled', false);

    const hudPage = document.getElementById('hud-page');
    if (hudPage) {
        hudPage.style.display = 'none';
    }
}

// Track last rendered frame to avoid redundant renders
let _lastRenderedFrame = -1;

function draw() {
    // Only continue animation loop when HUD is enabled and tab is visible
    if (!state.get('ui.hudEnabled') || document.hidden) {
        window.animationFrameId = null;
        return;
    }

    // Schedule next frame
    window.animationFrameId = requestAnimationFrame(draw);

    // Skip render if no new data (dashyd sends at 20Hz, browser runs at 60Hz)
    if (sm.frame === _lastRenderedFrame) {
        return;
    }
    _lastRenderedFrame = sm.frame;

    _ctx.save();
    _ctx.clearRect(0, 0, _logicalWidth, _logicalHeight);

    // HUD mode flip is handled by CSS on #hud-page-content

    ui_state.frame = sm.frame;
    ui_state.started_frame = startedFrame;

    if (sm['selfdriveState']) {
        ui_state.engaged = sm['selfdriveState'].enabled || false;
        // Keep the settings panel's needs_restart toggles in sync (disabled while engaged).
        setSettingsEngaged(ui_state.engaged);
        if (sm['selfdriveState'].enabled) {
            ui_state.status = 'ENGAGED';
        } else if (sm['selfdriveState'].activeOverride) {
            ui_state.status = 'OVERRIDE';
        } else {
            ui_state.status = 'DISENGAGED';
        }
    }

    // Theme rendering - themes are fully self-contained and responsible for their own rendering
    if (currentTheme) {
        currentTheme.update(sm);
        currentTheme.render(_ctx, _logicalWidth, _logicalHeight);
    }

    // Status bar with health monitoring
    StatusBar.setLastDataTime(lastSelfdriveStateTime);
    StatusBar.draw(_ctx, _logicalWidth, _logicalHeight);
    _ctx.restore();

    for (const key in sm.updated) {
        sm.updated[key] = false;
    }
}
