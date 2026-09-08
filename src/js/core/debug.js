// Debug mode can be enabled via URL parameter: ?debug=true
// Or via localStorage: localStorage.setItem('debug', 'true')
const urlParams = new URLSearchParams(window.location.search);
const urlDebug = urlParams.get('debug') === 'true';
const storedDebug = localStorage.getItem('debug') === 'true';

window.debug = urlDebug || storedDebug || false;

// If URL parameter is set, update localStorage
if (urlDebug !== storedDebug) {
    if (urlDebug) {
        localStorage.setItem('debug', 'true');
    } else if (urlParams.has('debug')) {
        localStorage.removeItem('debug');
    }
}

// Store original console.log
window._originalConsoleLog = console.log;

// Override console.log to conditionally log
console.log = function(...args) {
    if (window.debug) {
        window._originalConsoleLog(...args);
    }
};

// Add debug indicator
if (window.debug) {
    window._originalConsoleLog('%c Debug Mode Enabled', 'color: #00ff00; font-weight: bold; font-size: 16px');
    window._originalConsoleLog('To disable: add ?debug=false to URL or run dashy.debug(false)');

    // Add visual debug indicator
    const debugIndicator = document.createElement('div');
    debugIndicator.id = 'debug-indicator';
    debugIndicator.textContent = 'DEBUG';
    debugIndicator.style.cssText = `
        position: fixed;
        top: 10px;
        right: 10px;
        background: rgba(255, 0, 0, 0.8);
        color: white;
        padding: 5px 10px;
        border-radius: 5px;
        font-family: monospace;
        font-size: 12px;
        z-index: 10000;
        pointer-events: none;
    `;
    document.addEventListener('DOMContentLoaded', () => {
        document.body.appendChild(debugIndicator);
    });
}

// Global debug helper
window.dashy = {
    debug: function(enable = true) {
        window.debug = enable;
        if (enable) {
            localStorage.setItem('debug', 'true');
            window._originalConsoleLog('%c Debug Mode Enabled', 'color: #00ff00; font-weight: bold');
            window._originalConsoleLog('Refresh page to see all debug logs');
        } else {
            localStorage.removeItem('debug');
            window._originalConsoleLog('%c Debug Mode Disabled', 'color: #ff0000; font-weight: bold');
            // Remove debug indicator if it exists
            const indicator = document.getElementById('debug-indicator');
            if (indicator) indicator.remove();
        }
        return enable ? 'Debug enabled' : 'Debug disabled';
    },

    // Show current performance metrics
    perf: function() {
        const metrics = {
            fps: window._fps || 0,
            frameTime: window._frameTime || 0,
            drawCalls: window._drawCalls || 0,
            canvasOps: window._canvasOps || 0
        };
        window._originalConsoleLog('%cPerformance Metrics', 'color: #00aaff; font-weight: bold');
        window._originalConsoleLog(metrics);
        return metrics;
    },

    // Show help
    help: function() {
        window._originalConsoleLog('%cDashy Debug Commands:', 'color: #ffaa00; font-weight: bold; font-size: 14px');
        window._originalConsoleLog('dashy.debug(true/false) - Enable/disable debug mode');
        window._originalConsoleLog('dashy.perf() - Show performance metrics');
        window._originalConsoleLog('dashy.help() - Show this help');
        window._originalConsoleLog('\nURL Parameters:');
        window._originalConsoleLog('?debug=true - Enable debug mode');
        window._originalConsoleLog('?debug=false - Disable debug mode');
    }
};

// Debug toggle - 5 taps/clicks on bottom-right corner (works on both mobile and desktop)
(function setupDebugToggle() {
    let tapCount = 0;
    let tapTimer = null;
    let lastEventTime = 0;

    // Helper function to handle the tap/click
    function handleDebugToggle(x, y, eventType) {
        // Only work when HUD is enabled and visible
        if (!state.get('ui.hudEnabled') || (window.PanelOverlay && PanelOverlay._isOpen)) {
            return;
        }

        const w = window.innerWidth;
        const h = window.innerHeight;

        // Check if tap/click is in bottom-right corner (100x100 pixel area)
        if (x > w - 100 && y > h - 100) {
            // Debounce to prevent double events (touch + click)
            const now = Date.now();
            if (now - lastEventTime < 100) {
                return;
            }
            lastEventTime = now;

            tapCount++;

            // Clear previous timer
            if (tapTimer) clearTimeout(tapTimer);

            // Reset count after 1 second
            tapTimer = setTimeout(() => {
                tapCount = 0;
            }, 1000);

            // Toggle debug on 5 taps/clicks
            if (tapCount === 5) {
                tapCount = 0;
                const newDebugState = !window.debug;
                window.dashy.debug(newDebugState);

                // Show visual feedback
                const feedback = document.createElement('div');
                feedback.textContent = newDebugState ? 'Debug Enabled' : 'Debug Disabled';
                feedback.style.cssText = `
                    position: fixed;
                    top: 50%;
                    left: 50%;
                    transform: translate(-50%, -50%);
                    background: ${newDebugState ? 'rgba(0, 255, 0, 0.9)' : 'rgba(255, 0, 0, 0.9)'};
                    color: white;
                    padding: 20px 40px;
                    border-radius: 10px;
                    font-size: 24px;
                    font-weight: bold;
                    z-index: 10001;
                    pointer-events: none;
                `;
                document.body.appendChild(feedback);

                // Vibrate if available (mobile feedback)
                if (navigator.vibrate) {
                    navigator.vibrate(newDebugState ? [100, 50, 100] : [200]);
                }

                // Remove feedback and reload
                setTimeout(() => {
                    feedback.remove();
                    location.reload();
                }, 1500);
            }
        }
    }

    // Handle touch events (mobile) - use touchend instead of touchstart
    document.addEventListener('touchend', (e) => {
        const touch = e.changedTouches[0];
        // Only handle if touch is in the debug corner area
        if (touch.clientX > window.innerWidth - 100 && touch.clientY > window.innerHeight - 100) {
            handleDebugToggle(touch.clientX, touch.clientY, 'Touch');
        }
    });

    // Handle mouse clicks (desktop)
    document.addEventListener('click', (e) => {
        // Only handle if it's in the corner area to avoid preventing all clicks
        if (e.clientX > window.innerWidth - 100 && e.clientY > window.innerHeight - 100) {
            handleDebugToggle(e.clientX, e.clientY, 'Click');
        }
    });
})();
