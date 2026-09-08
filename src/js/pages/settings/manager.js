// --- Settings Manager ---
// Depends on: state (from core/state.js), setTimeout_tracked (from core/utils.js)
// Also depends on: index.js for toggleDependentSettings

function collectSettings(local = true) {
    const settings = {};
    const selector = local ? '[data-param][data-storage="local"]' : '[data-param]:not([data-storage="local"])';
    document.querySelectorAll(selector).forEach(el => {
        const key = el.dataset.param;
        if (el.matches('input[type="checkbox"]')) {
            settings[key] = el.checked;
        } else if (el.matches('.join') && el.querySelector('.stepper-value')) {
            // Stepper control (join with stepper-value)
            settings[key] = parseFloat(el.querySelector('.stepper-value').textContent);
        } else if (el.matches('.join') && !el.querySelector('.stepper-value')) {
            // Button group control (join without stepper-value)
            const activeBtn = el.querySelector('button.btn-primary');
            if (activeBtn) {
                settings[key] = activeBtn.dataset.value;
            }
        } else if (el.matches('.text-input')) {
            settings[key] = el.value;
        }
    });
    return settings;
}

function saveLocalSetting(key, value) {
    try {
        let localSettings = JSON.parse(localStorage.getItem('dashySettings')) || {};
        localSettings[key] = value;
        localStorage.setItem('dashySettings', JSON.stringify(localSettings));
        applyLocalSetting(key, value);
    } catch (e) {
        console.error("Error saving local setting:", e);
    }
}

function applyLocalSetting(key, value) {
    // Update state
    state.set(`ui.${key.charAt(0).toLowerCase() + key.slice(1)}`, value);

    // Toggle dependent settings visibility (unified approach)
    toggleDependentSettings(key, value);
}

function loadSettings() {
    try {
        const localSettings = JSON.parse(localStorage.getItem('dashySettings')) || {};
        for (const [key, value] of Object.entries(localSettings)) {
            const control = document.querySelector(`[data-param="${key}"][data-storage="local"]`);
            if (control) {
                if (control.matches('input[type="checkbox"]')) {
                    control.checked = value;
                } else if (control.matches('.join') && control.querySelector('.stepper-value')) {
                    // Stepper control
                    control.querySelector('.stepper-value').textContent = value;
                } else if (control.matches('.join') && !control.querySelector('.stepper-value')) {
                    // Button group control
                    control.querySelectorAll('button').forEach(btn => btn.classList.remove('btn-primary'));
                    const activeButton = control.querySelector(`[data-value="${value}"]`);
                    if (activeButton) activeButton.classList.add('btn-primary');
                } else if (control.matches('.text-input')) {
                    control.value = value;
                }
            }
            applyLocalSetting(key, value);
        }
    } catch (e) {
        console.error("Error loading local settings:", e);
    }
}

// Set up reactive subscriptions for settings
function setupSettingsSubscriptions() {
    // HUD mode subscription
    state.subscribe('ui.hudModeEnabled', (value) => {
        // Toggle HUD content flip (flips video, canvas, map, everything)
        const hudContent = document.getElementById('hud-page-content');
        if (hudContent) {
            if (value) {
                hudContent.classList.add('hud-mode');
            } else {
                hudContent.classList.remove('hud-mode');
            }
        }

        // Toggle dependent settings visibility
        toggleDependentSettings('HudModeEnabled', value);
    });
}
