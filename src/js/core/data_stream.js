// Data Stream Connection Manager
// Handles the Server-Sent Events connection to serverd /api/stream for telemetry.

// --- Connection State ---
let _es = null;
let _dataWatchdogInterval = null;
let _retryTimeout = null;
let _connecting = false;
let _host = null;
let _lastDataReceivedTime = 0;

// Exponential backoff for reconnection (LAN optimized)
const RETRY_INITIAL_DELAY = 1000;
const RETRY_MAX_DELAY = 5000;
const RETRY_MULTIPLIER = 2;
let _currentRetryDelay = RETRY_INITIAL_DELAY;

// Pre-compiled regexes for non-JSON literals Python emits by default.
// JSON.parse rejects NaN and Infinity, so swap to null before parsing.
const NAN_REGEX = /\bNaN\b/g;
const INFINITY_REGEX = /-?\bInfinity\b/g;

// --- Callbacks (set via init) ---
let _callbacks = {
    onStatus: null,           // (text, color) => void
    onData: null,             // (topic, data) => void
    isEnabled: null,          // () => boolean
};

// --- Public API ---

const dataStream = {
    init(callbacks) {
        _callbacks = { ..._callbacks, ...callbacks };
    },

    setHost(host) {
        _host = host;
    },

    connect() {
        if (_connecting) {
            console.log('[SSE] Connection already in progress, skipping');
            return;
        }

        const host = _host || window.location.hostname;
        this.cleanup();

        _currentRetryDelay = RETRY_INITIAL_DELAY;
        _connecting = true;

        _startStream(host).finally(() => {
            _connecting = false;
        });
    },

    stop() {
        console.log('[SSE] Stopping connection');
        clearTimeout(_retryTimeout);
        if (_es) {
            _es.close();
            _es = null;
        }
    },

    cleanup() {
        clearTimeout(_retryTimeout);
        clearInterval_tracked(_dataWatchdogInterval);
        _dataWatchdogInterval = null;
        _connecting = false;
        if (_es) {
            // Detach handlers so the imminent close cannot schedule a
            // stale retry that would tear down the next connection.
            _es.onopen = null;
            _es.onmessage = null;
            _es.onerror = null;
            _es.close();
            _es = null;
        }
    },

    isConnecting() {
        return _connecting;
    },

    getLastDataTime() {
        return _lastDataReceivedTime;
    },

    isConnected() {
        // Force a boolean — _es is null initially and `null && anything`
        // returns null, which then poisons ConnectionState._streamUp.
        return !!(_es && _es.readyState === EventSource.OPEN);
    },
};

// --- Internal Functions ---

async function _startStream(host) {
    _updateStatus('Connecting...', 'yellow');
    clearTimeout(_retryTimeout);
    _lastDataReceivedTime = Date.now();

    try {
        const url = `${window.location.protocol}//${window.location.host}/api/stream`;
        console.log('[SSE] Connecting to:', url);

        _es = new EventSource(url);

        _es.onopen = () => {
            console.log('[SSE] Connected');
            _updateStatus(tr('Connected'), 'green');
            if (window.ConnectionState) ConnectionState.onStreamConnected();
            _currentRetryDelay = RETRY_INITIAL_DELAY;
            _lastDataReceivedTime = Date.now();
            _startWatchdog();
        };

        _es.onmessage = (e) => {
            _processMessage(e.data);
        };

        // EventSource auto-reconnects on error; we don't want its timer fighting
        // ours, so close it and drive reconnection through the app's own retry
        // (mirrors the old WS onclose path, keeping the state machine in control).
        _es.onerror = () => {
            console.log('[SSE] Error/closed');
            if (window.ConnectionState) ConnectionState.onStreamDisconnected();
            _updateStatus('Disconnected. Reconnecting...', 'red');
            if (_es) { _es.close(); _es = null; }
            if (_isEnabled()) {
                _retryTimeout = setTimeout_tracked(() => {
                    _connecting = false;
                    dataStream.connect();
                    _currentRetryDelay = Math.min(_currentRetryDelay * RETRY_MULTIPLIER, RETRY_MAX_DELAY);
                }, _currentRetryDelay);
            }
        };
    } catch (err) {
        console.error('[SSE] Connection error:', err);
        _updateStatus('Error. Reconnecting...', 'red');
        if (_isEnabled()) {
            _retryTimeout = setTimeout_tracked(() => {
                _connecting = false;
                dataStream.connect();
                _currentRetryDelay = Math.min(_currentRetryDelay * RETRY_MULTIPLIER, RETRY_MAX_DELAY);
            }, _currentRetryDelay);
        }
    }
}

function _processMessage(jsonString) {
    // Mark activity first so a single bad payload doesn't pin the
    // watchdog into thinking the stream has died.
    _lastDataReceivedTime = Date.now();

    // If the watchdog had previously marked the stream down (dashyd off
    // → no data → onStreamDisconnected), flip it back up now that
    // messages are arriving again. Keeps the WS open across the gap.
    if (window.ConnectionState && !ConnectionState.isStreamUp()) {
        _updateStatus(tr('Connected'), 'green');
        ConnectionState.onStreamConnected();
    }

    try {
        let cleaned = jsonString;
        if (cleaned.includes('NaN')) cleaned = cleaned.replace(NAN_REGEX, 'null');
        if (cleaned.includes('Infinity')) cleaned = cleaned.replace(INFINITY_REGEX, 'null');
        const msg = JSON.parse(cleaned);

        if (msg.ts !== undefined && _callbacks.onData) {
            for (const topic of Object.keys(msg)) {
                if (topic === 'ts' || topic === 'display') continue;
                _callbacks.onData(topic, msg[topic]);
            }
        }
    } catch (err) {
        console.warn('[SSE] message parse failed:', err.message);
    }
}

function _startWatchdog() {
    clearInterval_tracked(_dataWatchdogInterval);
    _lastDataReceivedTime = Date.now();

    setTimeout_tracked(() => {
        _dataWatchdogInterval = setInterval_tracked(() => {
            const stale = (Date.now() - _lastDataReceivedTime) > 3000;
            if (!stale) return;

            if (!_es || _es.readyState !== EventSource.OPEN) {
                // Stream actually dead — full reconnect.
                console.warn('[SSE] Data stalled and stream not open, reconnecting...');
                _updateStatus('Data stalled. Reconnecting...', 'yellow');
                _connecting = false;
                dataStream.connect();
            } else if (window.ConnectionState && ConnectionState.isStreamUp()) {
                // Socket open but no telemetry — dashyd is off or paused.
                // Mark the stream down so the UI reacts: Rule 3/4 sees
                // !_streamUp && _streamEverConnected and opens settings
                // with a spinner X. _processMessage flips it back up
                // when data resumes.
                console.warn('[SSE] Socket open but no data — marking stream down');
                _updateStatus(tr('No data from dashyd'), 'yellow');
                ConnectionState.onStreamDisconnected();
            }
        }, 1000);
    }, 1000);
}

function _updateStatus(text, color) {
    if (_callbacks.onStatus) {
        _callbacks.onStatus(text, color);
    }
}

function _isEnabled() {
    return _callbacks.isEnabled ? _callbacks.isEnabled() : true;
}

// Export
window.dataStream = dataStream;
