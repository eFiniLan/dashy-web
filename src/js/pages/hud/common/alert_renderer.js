// Alert Renderer - DOM-based overlay for alerts
// Works for all themes by rendering above everything

// Base font sizes for different alert types (reference: 1080p)
const ALERT_FONT_FULL_TEXT1_LONG = 100;
const ALERT_FONT_FULL_TEXT1_SHORT = 120;
const ALERT_FONT_FULL_TEXT2 = 72;
const ALERT_FONT_MID_TEXT1 = 64;
const ALERT_FONT_MID_TEXT2 = 44;

// Get scaled font size using ScreenObserver
function getScaledFontSize(basePx) {
    const scale = window.ScreenObserver ? ScreenObserver.getState().scale : 1;
    return Math.round(basePx * scale);
}

const SELFDRIVE_STATE_TIMEOUT = 5; // Seconds
const SELFDRIVE_UNRESPONSIVE_TIMEOUT = 10; // Seconds

// Alert sizes
const AlertSize = {
    none: 'none',
    small: 'small',
    mid: 'mid',
    full: 'full'
};

// Alert statuses
const AlertStatus = {
    normal: 'normal',
    userPrompt: 'userPrompt',
    critical: 'critical'
};

// Alert colors
const ALERT_COLORS = {
    [AlertStatus.normal]: 'rgba(0, 0, 0, 0.92)',
    [AlertStatus.userPrompt]: 'rgba(254, 140, 52, 0.92)',
    [AlertStatus.critical]: 'rgba(201, 34, 49, 0.92)'
};

// Pre-defined alerts
const ALERT_STARTUP_PENDING = {
    text1: tr_noop('openpilot Unavailable'),
    text2: tr_noop('Waiting to start'),
    size: AlertSize.mid,
    status: AlertStatus.normal
};

const ALERT_CRITICAL_TIMEOUT = {
    text1: tr_noop('TAKE CONTROL IMMEDIATELY'),
    text2: tr_noop('System Unresponsive'),
    size: AlertSize.full,
    status: AlertStatus.critical
};

const ALERT_CRITICAL_REBOOT = {
    text1: tr_noop('System Unresponsive'),
    text2: tr_noop('Reboot Device'),
    size: AlertSize.full,
    status: AlertStatus.critical
};

class AlertRenderer {
    constructor() {
        this.started_time = 0;
        this.last_selfdrive_time = 0;

        this._overlay = null;
        this._text1 = null;
        this._text2 = null;
        this._cachedAlert = null;
    }

    render(rect, sm) {
        // Create overlay if needed
        if (!this._overlay) {
            this._createOverlay();
        }

        const alert = this._getAlert(sm);

        if (!alert) {
            this._overlay.style.display = 'none';
            this._cachedAlert = null;
            return false;
        }

        // Check if rect changed (for caching)
        const rectKey = `${rect.x},${rect.width}`;

        // Skip if alert and rect unchanged
        if (this._cachedAlert &&
            this._cachedAlert.text1 === alert.text1 &&
            this._cachedAlert.text2 === alert.text2 &&
            this._cachedAlert.size === alert.size &&
            this._cachedAlert.status === alert.status &&
            this._cachedAlert.rectKey === rectKey) {
            return true;
        }

        this._cachedAlert = { ...alert, rectKey };

        // Get background color
        const bgColor = ALERT_COLORS[alert.status] || ALERT_COLORS[AlertStatus.normal];

        // Use rect to constrain alert position (e.g., Tesla viz area)
        const left = rect.x || 0;
        const width = rect.width || '100%';
        const widthStyle = typeof width === 'number' ? `${width}px` : width;

        // Update overlay style based on alert size
        if (alert.size === AlertSize.full) {
            this._overlay.style.cssText = `
                position: absolute;
                top: 0; left: ${left}px; width: ${widthStyle}; bottom: 0;
                background: ${bgColor};
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                z-index: 300;
                pointer-events: none;
            `;
            const isLong = alert.text1.length > 15;
            this._text1.style.fontSize = getScaledFontSize(isLong ? ALERT_FONT_FULL_TEXT1_LONG : ALERT_FONT_FULL_TEXT1_SHORT) + 'px';
            this._text2.style.fontSize = getScaledFontSize(ALERT_FONT_FULL_TEXT2) + 'px';
        } else {
            // small/mid - bottom of constrained area with padding
            const padV = getScaledFontSize(32);
            const padH = getScaledFontSize(16);
            this._overlay.style.cssText = `
                position: absolute;
                left: ${left}px; width: ${widthStyle}; bottom: 0;
                padding: ${padV}px ${padH}px;
                background: ${bgColor};
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                z-index: 300;
                pointer-events: none;
                box-sizing: border-box;
            `;
            this._text1.style.fontSize = getScaledFontSize(ALERT_FONT_MID_TEXT1) + 'px';
            this._text2.style.fontSize = getScaledFontSize(ALERT_FONT_MID_TEXT2) + 'px';
        }

        // Update text
        this._text1.textContent = tr(alert.text1);
        this._text2.textContent = alert.text2 ? tr(alert.text2) : '';
        this._text2.style.display = alert.text2 ? '' : 'none';
        this._text2.style.marginTop = getScaledFontSize(8) + 'px';

        this._overlay.style.display = '';
        return true;
    }

    _createOverlay() {
        const hudContent = document.getElementById('hud-page-content');
        if (!hudContent) return;

        this._overlay = document.createElement('div');
        this._overlay.id = 'alert-overlay';
        this._overlay.style.display = 'none';

        this._text1 = document.createElement('div');
        this._text1.style.cssText = 'color: white; font-family: Arial, sans-serif; font-weight: bold; text-align: center; padding: 0 20px;';

        this._text2 = document.createElement('div');
        this._text2.style.cssText = 'color: white; font-family: Arial, sans-serif; font-weight: bold; text-align: center; padding: 0 20px; margin-top: 8px;';

        this._overlay.appendChild(this._text1);
        this._overlay.appendChild(this._text2);
        hudContent.appendChild(this._overlay);
    }

    _getAlert(sm) {
        const now = Date.now();

        // Track started time
        if (this.started_time === 0 && sm['selfdriveState']) {
            this.started_time = now;
        }

        // Check for missing selfdriveState
        if (!sm['selfdriveState']) {
            if (this.started_time > 0 && (now - this.started_time) > 5000) {
                return ALERT_STARTUP_PENDING;
            }
            return null;
        }

        // Update last received time
        if (sm.updated && sm.updated['selfdriveState']) {
            this.last_selfdrive_time = now;
        }

        // Check for timeout (only on supported devices)
        const deviceState = sm['deviceState'];
        const isSupportedDevice = deviceState &&
            ['tici', 'tizi', 'mici'].includes(deviceState.deviceType);

        if (isSupportedDevice && this.last_selfdrive_time > 0) {
            const ss_missing = (now - this.last_selfdrive_time) / 1000;
            if (ss_missing > SELFDRIVE_STATE_TIMEOUT) {
                const ss = sm['selfdriveState'];
                if (ss && ss.enabled &&
                    (ss_missing - SELFDRIVE_STATE_TIMEOUT) < SELFDRIVE_UNRESPONSIVE_TIMEOUT) {
                    return ALERT_CRITICAL_TIMEOUT;
                }
                return ALERT_CRITICAL_REBOOT;
            }
        }

        // Get alert from selfdriveState
        const ss = sm['selfdriveState'];
        if (!ss || ss.alertSize === AlertSize.none || !ss.alertText1) {
            return null;
        }

        return {
            text1: ss.alertText1,
            text2: ss.alertText2 || '',
            size: ss.alertSize,
            status: ss.alertStatus || AlertStatus.normal
        };
    }

    destroy() {
        if (this._overlay && this._overlay.parentNode) {
            this._overlay.parentNode.removeChild(this._overlay);
        }
        this._overlay = null;
        this._text1 = null;
        this._text2 = null;
        this._cachedAlert = null;
    }
}

window.AlertRenderer = AlertRenderer;
