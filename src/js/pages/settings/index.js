// --- Settings Page Orchestrator ---
// Depends on: createElement, setTimeout_tracked (from core/utils.js)
// Also depends on: config.js, ui.js, manager.js (loaded before this file)

// Store on_change configurations when settings are loaded
const onChangeConfig = {};
const initiallyEnabledByConfig = {};

// Safe expression evaluator for condition strings like "value > 0", "value == 1"
function evaluateCondition(condition, value) {
    const match = condition.trim().match(/^value\s*(===?|!==?|>=?|<=?)\s*(-?\d+(?:\.\d+)?|true|false)$/);
    if (!match) {
        console.warn('Unsafe condition pattern rejected:', condition);
        return false;
    }
    const op = match[1];
    let rhs = match[2];
    if (rhs === 'true') rhs = true;
    else if (rhs === 'false') rhs = false;
    else rhs = parseFloat(rhs);

    switch (op) {
        case '==':  return value == rhs;
        case '===': return value === rhs;
        case '!=':  return value != rhs;
        case '!==': return value !== rhs;
        case '>':   return value > rhs;
        case '>=':  return value >= rhs;
        case '<':   return value < rhs;
        case '<=':  return value <= rhs;
        default: return false;
    }
}

// --- Remote Settings State Management ---

function handleOnChange(paramKey, value) {
    // Normalize value to number for comparisons
    const numValue = typeof value === 'string' ? parseFloat(value) : value;

    // Handle remote settings on_change config
    const config = onChangeConfig[paramKey];
    if (config) {
        config.forEach(effect => {
            const targetKey = effect.target;
            const action = effect.action;
            const condition = effect.condition;

            if (action === 'set_enabled' && condition) {
                const isEnabled = evaluateCondition(condition, numValue);
                toggleDependentSettings(paramKey, isEnabled);
            }
        });
    }

    // Also check for local settings dependsOn (unified handling)
    // For toggles, value is boolean; convert to check
    const isEnabled = value === true || numValue === 1 || numValue > 0;
    toggleDependentSettings(paramKey, isEnabled);
}

const saveTimers = {};

async function saveSettingToServer(key, value, debounce = false) {
    if (debounce) {
        if (saveTimers[key]) {
            clearTimeout(saveTimers[key]);
        }
        saveTimers[key] = setTimeout_tracked(() => {
            saveSettingToServerImmediate(key, value);
            delete saveTimers[key];
        }, 500);
    } else {
        saveSettingToServerImmediate(key, value);
    }
}

async function saveSettingToServerImmediate(key, value) {
    try {
        await Api.saveParam(key, value);
    } catch (error) {
        console.error(`Failed to save setting ${key}:`, error);
    }
}

// --- Model Selector (with searchable bottom sheet) ---

async function fetchAndRenderModelSelector(container, insertAtTop = false) {
    try {
        const data = await Api.getModels();
        if (!data.model_list || Object.keys(data.model_list).length === 0) {
            console.warn('No models available');
            return false;
        }

        renderModelSelector(container, data.model_list, data.selected_model, insertAtTop);
        return true;
    } catch (e) {
        console.warn('Error fetching model list:', e.message);
        return false;
    }
}

function renderModelSelector(container, modelList, selectedModel, insertAtTop = false) {
    // Section header
    const header = createElement('div', 'text-xs text-base-content/60 font-semibold mb-2 flex items-center gap-1.5 px-1');
    header.innerHTML = `${Icons.render('car', 14, 'inline-block')} ${tr('VEHICLE')}`;

    // Card for model selection (matches nav search style)
    const card = createElement('div', 'card bg-base-200 divide-y divide-base-content/10 mb-4 model-selector-card');
    const content = createElement('div', 'p-3 hover:bg-base-100 transition-colors');

    // Row: Label + Trigger button
    const row = createElement('div', 'flex justify-between items-center gap-4');

    const info = createElement('div', 'flex-1');
    info.appendChild(createElement('p', 'font-medium text-sm', { textContent: tr('Vehicle Model') }));
    info.appendChild(createElement('p', 'text-xs text-base-content/50 mt-0.5', {
        textContent: tr('Select your vehicle or use AUTO for detection.')
    }));
    row.appendChild(info);

    // Trigger button (opens bottom sheet)
    const trigger = createElement('button',
        'btn btn-ghost bg-base-200/50 justify-between gap-2 min-w-32 ' +
        'border border-base-content/10 hover:border-primary/30'
    );
    // Track current selection on the trigger element
    trigger.dataset.value = selectedModel || '';

    const labelSpan = createElement('span', 'select-label truncate max-w-24', {
        textContent: selectedModel || '[AUTO]'
    });
    const chevron = createElement('span', 'text-base-content/50', { textContent: '▼' });
    trigger.appendChild(labelSpan);
    trigger.appendChild(chevron);

    // Convert modelList to grouped format for bottom sheet
    // Add AUTO option at the top
    const groupedOptions = {
        '': [{ value: '', label: '[AUTO]' }]
    };

    Object.keys(modelList).sort().forEach(brand => {
        groupedOptions[brand] = modelList[brand].sort().map(model => ({
            value: model,
            label: model
        }));
    });

    trigger.addEventListener('click', () => {
        showSelectSheet({
            title: tr('Select Vehicle Model'),
            options: groupedOptions,
            currentValue: trigger.dataset.value,
            searchable: true,
            grouped: true,
            onSelect: async (value, label) => {
                trigger.dataset.value = value;
                labelSpan.textContent = label;
                await saveModelSelection(value);
            }
        });
    });

    row.appendChild(trigger);
    content.appendChild(row);
    card.appendChild(content);

    // Insert at top or append (header + card)
    if (insertAtTop && container.firstChild) {
        container.insertBefore(card, container.firstChild);
        container.insertBefore(header, card);
    } else {
        container.appendChild(header);
        container.appendChild(card);
    }
}

async function saveModelSelection(model) {
    try {
        await Api.selectModel(model);
    } catch (e) {
        console.error('Error saving model selection:', e);
    }
}

function getControlValue(control, fallback) {
    if (fallback === undefined) fallback = 0;
    const stepperVal = control.querySelector('.stepper-value');
    if (stepperVal) return parseFloat(stepperVal.dataset.actualValue) || 0;
    const checkbox = control.matches('input[type="checkbox"]')
        ? control : control.querySelector('input[type="checkbox"]');
    if (checkbox) return checkbox.checked ? 1 : 0;
    if (control.dataset.value !== undefined) {
        const v = control.dataset.value;
        if (v === 'true') return 1;
        if (v === 'false') return 0;
        return parseFloat(v) || 0;
    }
    return fallback;
}

function applyInitiallyEnabledBy(container) {
    const root = container || document;

    // 1. Handle remote settings with initially_enabled_by config
    for (const [key, config] of Object.entries(initiallyEnabledByConfig)) {
        const sourceControl = root.querySelector(`[data-param="${config.param}"]`);
        const targetControl = root.querySelector(`[data-param="${key}"]`);

        if (sourceControl && targetControl) {
            const sourceValue = getControlValue(sourceControl, config.default || 0);
            const isEnabled = evaluateCondition(config.condition, sourceValue);
            const targetItem = targetControl.closest('[data-depends-on]');
            if (targetItem) {
                targetItem.style.display = isEnabled ? '' : 'none';
            }
        }
    }

    // 2. Handle all dependsOn relationships (local and remote)
    root.querySelectorAll('[data-depends-on]').forEach(item => {
        const parentKey = item.dataset.dependsOn;
        if (!parentKey) return;

        const parentControl = root.querySelector(`[data-param="${parentKey}"]`);
        if (!parentControl) return;

        const parentValue = getControlValue(parentControl);
        item.style.display = parentValue > 0 ? '' : 'none';
    });
}


