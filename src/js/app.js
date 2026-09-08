// --- Main Application Entry Point ---
// This file wires together all the modules and handles global event delegation
//
// Dependencies (loaded before this file in order):
// - core/debug.js
// - core/event_bus.js
// - core/state.js
// - core/utils.js
// - core/data_stream.js
// - pages/settings/config.js
// - pages/settings/ui.js
// - pages/settings/manager.js
// - pages/files/index.js
// - pages/hud/index.js

// --- DOM Element Acquisition ---
const hudPage = document.getElementById('hud-page');
const hudContent = document.getElementById('hud-page-content');
const uiCanvas = document.getElementById('uiCanvas');

// --- Event delegation for better performance ---
function setupGlobalEventDelegation() {

    // Single click handler for entire document
    document.addEventListener('click', (e) => {
        // Settings stepper buttons (DaisyUI join with stepper-value)
        if (e.target.matches('.join button') && e.target.parentElement.querySelector('.stepper-value')) {
            if (e.target.disabled) {
                e.preventDefault();
                return;
            }

            const stepper = e.target.parentElement;
            const valueEl = stepper.querySelector('.stepper-value');
            const step = parseFloat(e.target.dataset.step);
            const min = stepper.dataset.min !== undefined ? parseFloat(stepper.dataset.min) : -Infinity;
            const max = stepper.dataset.max !== undefined ? parseFloat(stepper.dataset.max) : Infinity;
            const isTextSpin = valueEl.dataset.isTextSpin === 'true';

            if (isTextSpin) {
                const textOptions = JSON.parse(stepper.dataset.textOptions || '[]');
                let currentIndex = parseInt(valueEl.dataset.actualValue || 0);

                if ((step < 0 && currentIndex <= 0) || (step > 0 && currentIndex >= textOptions.length - 1)) {
                    return;
                }

                let newIndex = currentIndex + step;
                newIndex = Math.max(0, Math.min(textOptions.length - 1, newIndex));

                if (newIndex === currentIndex) return;

                valueEl.dataset.actualValue = newIndex;
                valueEl.textContent = textOptions[newIndex];
                updateStepperButtons(stepper, newIndex, 0, textOptions.length - 1);
                handleOnChange(stepper.dataset.param, newIndex);

                const paramKey = stepper.dataset.param;
                if (paramKey && !stepper.dataset.storage) {
                    saveSettingToServer(paramKey, newIndex, true);
                }
            } else {
                const actualValueStr = valueEl.dataset.actualValue;
                if (actualValueStr === undefined || actualValueStr === '') {
                    console.error('actualValue not set for numeric spinner');
                    return;
                }
                let currentValue = parseFloat(actualValueStr);

                if (isNaN(currentValue)) {
                    console.error('Invalid numeric value:', actualValueStr);
                    return;
                }

                if ((step < 0 && currentValue <= min) || (step > 0 && currentValue >= max)) {
                    return;
                }

                let newValue = currentValue + step;
                if (String(step).includes('.')) {
                    newValue = parseFloat(newValue.toFixed(2));
                }
                newValue = Math.max(min, Math.min(max, newValue));

                if (newValue === currentValue) return;

                valueEl.dataset.actualValue = newValue;

                const suffix = valueEl.dataset.suffix || '';
                const specialValueText = valueEl.dataset.specialValueText || '';
                const minVal = valueEl.dataset.minVal !== '' ? parseFloat(valueEl.dataset.minVal) : min;

                if (specialValueText && newValue === minVal) {
                    valueEl.textContent = specialValueText;
                } else if (suffix) {
                    if (String(step).includes('.')) {
                        valueEl.textContent = newValue.toFixed(1) + suffix;
                    } else {
                        valueEl.textContent = newValue + suffix;
                    }
                } else {
                    if (String(step).includes('.')) {
                        valueEl.textContent = newValue.toFixed(1);
                    } else {
                        valueEl.textContent = newValue;
                    }
                }

                updateStepperButtons(stepper, newValue, min, max);
                handleOnChange(stepper.dataset.param, newValue);

                const paramKey = stepper.dataset.param;
                if (paramKey && !stepper.dataset.storage) {
                    saveSettingToServer(paramKey, newValue, true);
                }
            }

            const control = e.target.closest('[data-param]');
            if (control && control.dataset.storage === 'local') {
                setTimeout_tracked(() => {
                    const key = control.dataset.param;
                    const value = collectSettings(true)[key];
                    if (value !== undefined) {
                        saveLocalSetting(key, value);
                    }
                }, 50);
            }
            return;
        }

        // Settings button groups (DaisyUI join without stepper-value)
        if (e.target.matches('.join button') && !e.target.parentElement.querySelector('.stepper-value')) {
            const group = e.target.parentElement;
            group.querySelectorAll('button').forEach(btn => btn.classList.remove('btn-primary'));
            e.target.classList.add('btn-primary');

            const control = e.target.closest('[data-param]');
            if (control && control.dataset.storage === 'local') {
                setTimeout_tracked(() => {
                    const key = control.dataset.param;
                    const value = collectSettings(true)[key];
                    if (value !== undefined) {
                        saveLocalSetting(key, value);
                    }
                }, 50);
            }
            return;
        }

        // File explorer links (including DaisyUI breadcrumbs)
        if (e.target.matches('#files-table a, #files-breadcrumbs a, #files-breadcrumbs ul a')) {
            if (e.target.href && e.target.href.includes('/api/play')) {
                return;
            }

            const path = e.target.dataset.path;
            if (path !== undefined) {
                e.preventDefault();
                fetchFiles(path);
            }
            return;
        }
    });

    // Single change handler for checkboxes and inputs
    document.addEventListener('change', (e) => {
        const control = e.target.closest('[data-param]');
        if (!control) return;

        if (control.dataset.storage === 'local') {
            setTimeout_tracked(() => {
                const key = control.dataset.param;
                const value = collectSettings(true)[key];
                if (value !== undefined) {
                    saveLocalSetting(key, value);
                }
            }, 50);
        } else if (e.target.matches('input[type="checkbox"]')) {
            const paramKey = control.dataset.param;
            const value = e.target.checked;
            saveSettingToServer(paramKey, value, false);
            handleOnChange(paramKey, value ? 1 : 0);
        }
    });

    // Single input handler for text inputs
    document.addEventListener('input', (e) => {
        const control = e.target.closest('[data-param][data-storage="local"]');
        if (control && e.target.matches('.text-input')) {
            saveLocalSetting(control.dataset.param, e.target.value);
        }
    });

    // Select control handler (bottom sheet)
    document.addEventListener('select-change', (e) => {
        const { key, value } = e.detail;
        const control = e.target.closest('[data-param]');
        if (!control) return;

        if (control.dataset.storage === 'local') {
            saveLocalSetting(key, value);
        } else {
            saveSettingToServer(key, value, false);
            handleOnChange(key, value);
        }
    });
}

// --- Initialization ---
async function main() {
    // Set up reactive subscriptions BEFORE loading settings
    setupSettingsSubscriptions();

    // Load saved settings (triggers subscriptions for HUD mode, etc.)
    loadSettings();

    // Initialize HUD module (reads theme from state)
    initHUD({
        hudPage: hudPage,
        hudContent: hudContent,
        uiCanvas: uiCanvas
    });

    // Setup event handlers
    setupGlobalEventDelegation();

    // Keep the screen awake while viewing the visualization (released when a
    // panel is open or the tab is hidden). No-op outside a secure context.
    WakeLock.init();

    // Initialize connection state machine with retry function
    ConnectionState.init(findDeviceAndConnect);

    // Connect to device and check HUD availability
    await findDeviceAndConnect();

    // NOTE: WebSocket is started by findDeviceAndConnect() when not offroad
    // Video stall detection is handled by the theme via checkVideoStall()
}

// Register cleanup on page unload
window.addEventListener('beforeunload', cleanup);
window.addEventListener('unload', cleanup);

main();
