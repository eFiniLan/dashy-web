// ============================================
// StatusBar - Connection/Health Status Display
// ============================================
const StatusBar = {
    // Status state
    _text: '',
    _color: '#f56565',
    _timeout: null,

    // Health check state
    _lastHealthCheckTime: 0,
    _cachedHealthWarnings: [],
    HEALTH_CHECK_INTERVAL: 500,

    // Rendering cache
    _lastText: '',
    _lastColor: '',
    _dirty: true,
    _offscreenCanvas: null,
    _offscreenCtx: null,
    _canvasSize: null,
    _currentWidth: 0,
    _currentHeight: 0,

    // Pre-allocated warning object
    _warningDataStale: { text: 'Data stale', severity: 'critical' },

    // Timing reference (set externally)
    _lastDataTime: 0,

    updateStatus(text, color) {
        this._text = text;
        const colorMap = { green: '#48bb78', yellow: '#f6e05e', red: '#f56565' };
        this._color = colorMap[color] || colorMap.red;
        this._dirty = true;

        clearTimeout_tracked(this._timeout);
        this._timeout = setTimeout_tracked(() => {
            this._text = '';
            this._dirty = true;
        }, 5000);
    },

    setLastDataTime(time) {
        this._lastDataTime = time;
    },

    checkHealth() {
        const now = Date.now();

        if (now - this._lastHealthCheckTime < this.HEALTH_CHECK_INTERVAL) {
            return this._cachedHealthWarnings;
        }

        this._lastHealthCheckTime = now;
        this._cachedHealthWarnings.length = 0;

        // Show warning if no data received for 3 seconds
        if (this._lastDataTime > 0 && (now - this._lastDataTime) > 3000) {
            this._cachedHealthWarnings.push(this._warningDataStale);
        }

        return this._cachedHealthWarnings;
    },

    draw(ctx, canvasWidth, canvasHeight) {
        const text = this._text;
        const color = this._color;

        if (text !== this._lastText || color !== this._lastColor) {
            this._dirty = true;
            this._lastText = text;
            this._lastColor = color;
        }

        // Check health and show warnings if no status text
        const warnings = this.checkHealth();
        if (warnings.length > 0 && !text) {
            const critical = warnings.find(w => w.severity === 'critical');
            const warning = critical || warnings[0];
            this.updateStatus(warning.text, warning.severity === 'critical' ? 'red' : 'yellow');
            return;
        }

        if (!text) return;

        // Check canvas size change
        if (!this._canvasSize ||
            this._canvasSize.width !== canvasWidth ||
            this._canvasSize.height !== canvasHeight) {
            this._dirty = true;
            this._canvasSize = { width: canvasWidth, height: canvasHeight };
        }

        if (this._dirty) {
            this._dirty = false;

            const paddingX = 1.5 * 8;
            const paddingY = 0.5 * 8;
            const fontSize = 1.5 * 8;

            ctx.font = `${fontSize}px Arial`;
            const textWidth = ctx.measureText(text).width;
            const rectWidth = textWidth + paddingX * 2 + 6 + 4;
            const rectHeight = fontSize + paddingY * 2;

            // Pre-allocate a fixed-size canvas
            const MAX_STATUS_WIDTH = 400;
            const MAX_STATUS_HEIGHT = 40;
            if (!this._offscreenCanvas) {
                this._offscreenCanvas = document.createElement('canvas');
                this._offscreenCanvas.width = MAX_STATUS_WIDTH;
                this._offscreenCanvas.height = MAX_STATUS_HEIGHT;
                this._offscreenCtx = this._offscreenCanvas.getContext('2d');
            }

            this._currentWidth = Math.min(rectWidth, MAX_STATUS_WIDTH);
            this._currentHeight = rectHeight;

            this._offscreenCtx.clearRect(0, 0, this._currentWidth, this._currentHeight);

            const borderRadius = 5;
            this._offscreenCtx.fillStyle = "rgba(0, 0, 0, 0.7)";
            this._offscreenCtx.beginPath();
            this._offscreenCtx.roundRect(0, 0, this._currentWidth, this._currentHeight, borderRadius);
            this._offscreenCtx.fill();

            const lightRadius = 3;
            const lightX = paddingX + lightRadius;
            const lightY = this._currentHeight / 2;

            this._offscreenCtx.fillStyle = color;
            this._offscreenCtx.beginPath();
            this._offscreenCtx.arc(lightX, lightY, lightRadius, 0, Math.PI * 2);
            this._offscreenCtx.fill();

            this._offscreenCtx.fillStyle = "white";
            this._offscreenCtx.font = `${fontSize}px Arial`;
            this._offscreenCtx.textAlign = "left";
            this._offscreenCtx.textBaseline = "middle";
            const textX = lightX + lightRadius + 4;
            this._offscreenCtx.fillText(text, textX, lightY);
        }

        if (this._offscreenCanvas && this._currentWidth > 0) {
            const centerX = canvasWidth / 2;
            const bottomOffset = 15;
            const x = centerX - this._currentWidth / 2;
            const y = canvasHeight - this._currentHeight - bottomOffset;
            ctx.drawImage(
                this._offscreenCanvas,
                0, 0, this._currentWidth, this._currentHeight,
                x, y, this._currentWidth, this._currentHeight
            );
        }
    },

    cleanup() {
        clearTimeout_tracked(this._timeout);
        this._timeout = null;
        this._offscreenCanvas = null;
        this._offscreenCtx = null;
        this._text = '';
        this._lastText = '';
        this._lastColor = '';
        this._dirty = true;
        this._canvasSize = null;
        this._currentWidth = 0;
        this._currentHeight = 0;
        this._lastHealthCheckTime = 0;
        this._cachedHealthWarnings = [];
        this._lastDataTime = 0;
    }
};

window.StatusBar = StatusBar;
