// --- Settings UI Generation ---
// Depends on: createElement (from core/utils.js)
// Unified UI controls for both local and remote settings

// --- Get saved value from localStorage for local settings ---
function getLocalStorageValue(key, defaultValue) {
    try {
        const settings = JSON.parse(localStorage.getItem('dashySettings') || '{}');
        if (settings[key] !== undefined) {
            return settings[key];
        }
    } catch {}
    return defaultValue;
}

// --- Engaged guard for needs_restart toggles ---
// Params flagged needs_restart trigger an openpilot restart on change, so —
// like the native UI — they're disabled while engaged (can't cycle mid-drive).
// The HUD pushes live engaged state here; we reflect it onto rendered toggles.
let _settingsEngaged = false;
function setSettingsEngaged(engaged) {
    engaged = !!engaged;
    if (engaged === _settingsEngaged) return;
    _settingsEngaged = engaged;
    document.querySelectorAll('input[data-needs-restart]').forEach((el) => {
        el.disabled = engaged;
    });
}

// --- Toggle Control (DaisyUI) ---
function createToggleControl(setting) {
    const key = setting.id || setting.key;
    let rawValue = setting.defaultValue ?? setting.current_value ?? false;

    // Normalize value to boolean (API might return "true", "false", 1, 0, etc.)
    let checked = rawValue === true || rawValue === 'true' || rawValue === 1 || rawValue === '1';

    // For local settings, read saved value from localStorage
    if (setting.storage === 'local') {
        checked = getLocalStorageValue(key, checked) === true;
    }

    const input = createElement('input', 'toggle toggle-primary toggle-lg', {
        type: 'checkbox',
        dataset: { param: key }
    });
    if (setting.storage) input.dataset.storage = setting.storage;
    input.checked = checked;  // Explicitly set checked state

    return input;
}

// --- Stepper/Spin Button Control (DaisyUI join) ---
function createStepperControl(setting) {
    const key = setting.id || setting.key;
    const isTextSpin = setting.type === 'text_spin_button_item';
    const isRemote = !!setting.key;

    const stepper = createElement('div', 'join bg-base-300/50 rounded-lg', {
        dataset: { param: key }
    });

    // Setup min/max
    if (isTextSpin) {
        stepper.dataset.min = 0;
        stepper.dataset.max = setting.options.length - 1;
        stepper.dataset.textOptions = JSON.stringify(setting.options);
    } else {
        const minVal = setting.min ?? setting.min_val ?? setting.minVal;
        const maxVal = setting.max ?? setting.max_val ?? setting.maxVal;
        if (minVal !== undefined) stepper.dataset.min = minVal;
        if (maxVal !== undefined) stepper.dataset.max = maxVal;
    }

    const step = setting.step || 1;

    const minusBtn = createElement('button', 'btn btn-ghost btn-md join-item text-lg min-w-12 min-h-12', {
        dataset: { step: isTextSpin ? -1 : -step },
        textContent: isTextSpin ? '‹' : '−'
    });

    let displayValue;
    let actualValue;
    const currentValue = setting.defaultValue ?? setting.current_value ?? 0;

    if (isTextSpin) {
        const currentIndex = currentValue || 0;
        displayValue = setting.options[currentIndex] || setting.options[0];
        actualValue = currentIndex;
    } else {
        const isFloat = String(step).includes('.') || setting.type === 'double_spin_button_item';
        actualValue = currentValue;

        const minVal = setting.min ?? setting.min_val;
        if (setting.special_value_text && currentValue === minVal) {
            displayValue = setting.special_value_text;
        } else if (setting.suffix) {
            displayValue = (isFloat ? currentValue.toFixed(1) : currentValue) + setting.suffix;
        } else {
            displayValue = isFloat ? currentValue.toFixed(1) : currentValue;
        }
    }

    const value = createElement('span', 'btn btn-md join-item min-w-24 min-h-12 pointer-events-none stepper-value bg-base-100/50 border-none font-medium text-base', {
        textContent: displayValue
    });
    value.dataset.actualValue = actualValue;

    if (isTextSpin) {
        value.dataset.isTextSpin = 'true';
    } else if (isRemote) {
        value.dataset.suffix = setting.suffix || '';
        value.dataset.specialValueText = setting.special_value_text || '';
        value.dataset.minVal = setting.min_val !== undefined ? setting.min_val : '';
    }

    const plusBtn = createElement('button', 'btn btn-ghost btn-md join-item text-lg min-w-12 min-h-12', {
        dataset: { step: isTextSpin ? 1 : step },
        textContent: isTextSpin ? '›' : '+'
    });

    stepper.appendChild(minusBtn);
    stepper.appendChild(value);
    stepper.appendChild(plusBtn);
    return stepper;
}

// --- Button Group Control (DaisyUI join) ---
function createButtonGroupControl(setting) {
    const key = setting.id || setting.key;
    let currentValue = setting.defaultValue ?? setting.current_value;

    // For local settings, read saved value from localStorage
    if (setting.storage === 'local') {
        currentValue = getLocalStorageValue(key, currentValue);
    }

    const group = createElement('div', 'join bg-base-300/50 rounded-lg', {
        dataset: { param: key }
    });
    if (setting.storage) group.dataset.storage = setting.storage;

    setting.options.forEach(option => {
        const optionValue = option.value ?? option;
        const optionText = option.label ?? option.text ?? option;
        const btn = createElement('button', 'btn btn-md join-item min-w-24', {
            dataset: { value: optionValue },
            textContent: optionText
        });
        if (optionValue === currentValue) {
            btn.classList.add('btn-primary');
        } else {
            btn.classList.add('btn-ghost');
        }
        group.appendChild(btn);
    });
    return group;
}

// --- Convert text_spin_button_item to select format ---
function createSelectFromTextSpin(setting) {
    // Convert text options array to {value, label} format
    // where value is the index and label is the text
    const options = (setting.options || []).map((text, idx) => ({
        value: idx,
        label: text
    }));

    const convertedSetting = {
        ...setting,
        options: options,
        defaultValue: setting.current_value ?? setting.defaultValue ?? 0
    };

    return createSelectControl(convertedSetting);
}

// --- Select Control (Bottom Sheet for mobile) ---
function createSelectControl(setting) {
    const key = setting.id || setting.key;
    let currentValue = setting.defaultValue ?? setting.current_value;

    // For local settings, read saved value from localStorage
    if (setting.storage === 'local') {
        currentValue = getLocalStorageValue(key, currentValue);
    }

    const options = setting.options || [];

    // Find current option label
    const currentOption = options.find(opt => (opt.value ?? opt) === currentValue);
    const currentLabel = currentOption ? (currentOption.label ?? currentOption.text ?? currentOption) : currentValue;

    // Trigger button
    const trigger = createElement('button',
        'btn btn-ghost bg-base-300/50 justify-between gap-2 min-w-36 ' +
        'border border-base-content/10 hover:border-primary/30',
        { dataset: { param: key, value: currentValue } }
    );
    if (setting.storage) trigger.dataset.storage = setting.storage;

    const label = createElement('span', 'select-label', { textContent: currentLabel });
    const chevron = createElement('span', 'text-base-content/50', { textContent: '▼' });
    trigger.appendChild(label);
    trigger.appendChild(chevron);

    // Open bottom sheet on click
    trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        showSelectSheet({
            title: setting.label,
            options: options,
            currentValue: trigger.dataset.value,
            onSelect: (value, optLabel) => {
                trigger.dataset.value = value;
                label.textContent = optLabel;
                // Trigger change event for settings save
                trigger.dispatchEvent(new CustomEvent('select-change', {
                    bubbles: true,
                    detail: { key, value }
                }));
            }
        });
    });

    return trigger;
}

// --- Bottom Sheet for Select Options ---
let activeSheet = null;

function showSelectSheet({ title, options, currentValue, onSelect, searchable = false, grouped = false }) {
    // Close any existing sheet
    if (activeSheet) {
        closeSelectSheet();
    }

    // Backdrop (z-index higher than PanelOverlay's 300)
    const backdrop = createElement('div',
        'fixed inset-0 bg-black/60 animate-fade-in'
    );
    backdrop.style.zIndex = '400';

    // Sheet container
    const sheet = createElement('div',
        'fixed bottom-0 left-0 right-0 ' +
        'bg-base-200 rounded-t-2xl ' +
        'max-h-[80vh] flex flex-col ' +
        'animate-slide-up shadow-2xl'
    );
    sheet.style.zIndex = '401';

    // Handle bar
    const handle = createElement('div', 'flex justify-center pt-3 pb-2');
    handle.appendChild(createElement('div', 'w-10 h-1 bg-base-content/20 rounded-full'));
    sheet.appendChild(handle);

    // Title
    if (title) {
        const titleEl = createElement('div',
            'px-4 pb-3 text-lg font-semibold text-center',
            { textContent: title }
        );
        sheet.appendChild(titleEl);
    }

    // Search input (optional)
    let searchInput = null;
    if (searchable) {
        const searchWrapper = createElement('div', 'px-4 pb-3');
        searchInput = createElement('input',
            'input input-bordered w-full bg-base-300 placeholder:text-base-content/50',
            { type: 'text', placeholder: tr('Search...') }
        );
        searchWrapper.appendChild(searchInput);
        sheet.appendChild(searchWrapper);
    }

    // Divider
    sheet.appendChild(createElement('div', 'border-b border-base-content/10'));

    // Options list
    const list = createElement('div', 'overflow-y-auto flex-1 py-2');

    function renderOptions(filterText = '') {
        list.innerHTML = '';
        // Split search into terms and filter empty strings (handles trailing spaces)
        const terms = filterText.toLowerCase().trim().split(/\s+/).filter(t => t);

        // Match function: all terms must appear in the searchable text
        const matchesFilter = (searchText) => {
            if (terms.length === 0) return true;
            const text = searchText.toLowerCase();
            return terms.every(term => text.includes(term));
        };

        if (grouped) {
            // Options are grouped: { groupName: [options] }
            Object.entries(options).forEach(([groupName, groupOptions]) => {
                const filteredOptions = groupOptions.filter(opt => {
                    const label = opt.label ?? opt.text ?? opt;
                    return matchesFilter(label);
                });

                if (filteredOptions.length === 0) return;

                // Group header
                const header = createElement('div',
                    'px-6 py-2 text-sm font-semibold text-primary/70 bg-base-300/30',
                    { textContent: groupName }
                );
                list.appendChild(header);

                // Group items
                filteredOptions.forEach(option => {
                    const optValue = option.value ?? option;
                    const optLabel = option.label ?? option.text ?? option;
                    const isSelected = String(optValue) === String(currentValue);

                    const item = createOptionItem(optValue, optLabel, isSelected, onSelect);
                    list.appendChild(item);
                });
            });
        } else {
            // Flat options array
            const filteredOptions = options.filter(opt => {
                const label = opt.label ?? opt.text ?? opt;
                return matchesFilter(String(label));
            });

            filteredOptions.forEach(option => {
                const optValue = option.value ?? option;
                const optLabel = option.label ?? option.text ?? option;
                const isSelected = String(optValue) === String(currentValue);

                const item = createOptionItem(optValue, optLabel, isSelected, onSelect);
                list.appendChild(item);
            });
        }

        // No results message
        if (list.children.length === 0) {
            const noResults = createElement('div',
                'px-6 py-8 text-center text-base-content/50',
                { textContent: tr('No results found') }
            );
            list.appendChild(noResults);
        }
    }

    // Initial render
    renderOptions();

    // Search handler
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            renderOptions(e.target.value);
        });
        // Focus search input after animation
        setTimeout(() => searchInput.focus(), 300);
    }

    sheet.appendChild(list);

    // Cancel button
    const cancelBtn = createElement('button',
        'w-full py-4 text-center font-medium text-base-content/70 ' +
        'border-t border-base-content/10 hover:bg-base-300/50 shrink-0',
        { textContent: tr('Cancel') }
    );
    cancelBtn.addEventListener('click', closeSelectSheet);
    sheet.appendChild(cancelBtn);

    // Close on backdrop tap
    backdrop.addEventListener('click', closeSelectSheet);

    // Add to DOM
    document.body.appendChild(backdrop);
    document.body.appendChild(sheet);

    activeSheet = { backdrop, sheet };

    // Prevent body scroll
    document.body.style.overflow = 'hidden';

    // Scroll to selected item after animation
    setTimeout(() => {
        const selectedItem = list.querySelector('[data-selected="true"]');
        if (selectedItem) {
            selectedItem.scrollIntoView({ block: 'center', behavior: 'instant' });
        }
    }, 50);
}

function createOptionItem(value, label, isSelected, onSelect) {
    const item = createElement('button',
        'w-full px-6 py-4 flex items-center justify-between ' +
        'hover:bg-base-300/50 active:bg-base-300 transition-colors ' +
        (isSelected ? 'text-primary' : 'text-base-content')
    );
    if (isSelected) {
        item.dataset.selected = 'true';
    }

    const labelEl = createElement('span', 'text-base text-left', { textContent: label });
    item.appendChild(labelEl);

    if (isSelected) {
        const check = createElement('span', 'text-primary text-lg', { textContent: '✓' });
        item.appendChild(check);
    }

    item.addEventListener('click', () => {
        onSelect(value, label);
        closeSelectSheet();
    });

    return item;
}

function closeSelectSheet() {
    if (!activeSheet) return;

    const { backdrop, sheet } = activeSheet;

    // Animate out
    backdrop.classList.add('animate-fade-out');
    sheet.classList.add('animate-slide-down');

    setTimeout(() => {
        backdrop.remove();
        sheet.remove();
        document.body.style.overflow = '';
        activeSheet = null;
    }, 200);
}

// Bottom-sheet text input — a reliable, on-device-friendly replacement for
// window.prompt() (native prompt is flaky in the embedded webview). Matches
// showSelectSheet's look and reuses its open/close machinery.
// onConfirm(value): return a string to show an inline error and keep the sheet
// open; return anything else (or nothing) to accept and close.
function showTextInputSheet({ title, value = '', placeholder = '', confirmLabel = 'Save', onConfirm }) {
    if (activeSheet) closeSelectSheet();

    const backdrop = createElement('div', 'fixed inset-0 bg-black/60 animate-fade-in');
    backdrop.style.zIndex = '400';

    const sheet = createElement('div',
        'fixed bottom-0 left-0 right-0 bg-base-200 rounded-t-2xl flex flex-col animate-slide-up shadow-2xl');
    sheet.style.zIndex = '401';

    const handle = createElement('div', 'flex justify-center pt-3 pb-2');
    handle.appendChild(createElement('div', 'w-10 h-1 bg-base-content/20 rounded-full'));
    sheet.appendChild(handle);

    if (title) {
        sheet.appendChild(createElement('div', 'px-4 pb-3 text-lg font-semibold text-center', { textContent: title }));
    }
    sheet.appendChild(createElement('div', 'border-b border-base-content/10'));

    const wrap = createElement('div', 'px-4 py-4');
    const input = createElement('input',
        'input input-bordered w-full bg-base-300 placeholder:text-base-content/50',
        { type: 'text', value, placeholder });
    wrap.appendChild(input);
    sheet.appendChild(wrap);

    const err = createElement('div', 'px-4 -mt-2 pb-3 text-sm text-error hidden');
    sheet.appendChild(err);

    function submit() {
        const res = onConfirm(input.value);
        if (typeof res === 'string') {            // validation message → keep open
            err.textContent = res;
            err.classList.remove('hidden');
            input.focus();
            return;
        }
        closeSelectSheet();
    }

    const saveBtn = createElement('button',
        'w-full py-4 text-center font-medium text-primary border-t border-base-content/10 hover:bg-base-300/50 shrink-0',
        { textContent: confirmLabel });
    saveBtn.addEventListener('click', submit);
    sheet.appendChild(saveBtn);

    const cancelBtn = createElement('button',
        'w-full py-4 text-center font-medium text-base-content/70 border-t border-base-content/10 hover:bg-base-300/50 shrink-0',
        { textContent: 'Cancel' });
    cancelBtn.addEventListener('click', closeSelectSheet);
    sheet.appendChild(cancelBtn);

    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); submit(); }
        else if (e.key === 'Escape') closeSelectSheet();
    });

    backdrop.addEventListener('click', closeSelectSheet);

    document.body.appendChild(backdrop);
    document.body.appendChild(sheet);
    activeSheet = { backdrop, sheet };
    document.body.style.overflow = 'hidden';

    setTimeout(() => { input.focus(); input.select(); }, 300);
}

// --- Text Input Control (DaisyUI) ---
function createTextInputControl(setting) {
    const key = setting.id || setting.key;
    return createElement('input', 'input input-bordered w-full max-w-xs', {
        type: 'text',
        placeholder: setting.placeholder || '',
        dataset: { param: key }
    });
}

// --- Helper: pulse a button through a transient state (Saving/Done/Error)
function _pulseBtn(btn, label, klass, restoreMs = 1200) {
    if (!btn._origText) btn._origText = btn.textContent;
    btn.textContent = label;
    btn.classList.add(klass);
    setTimeout_tracked(() => {
        btn.textContent = btn._origText;
        btn.classList.remove('btn-disabled', 'btn-error', 'btn-success');
    }, restoreMs);
}

// --- Refresh text_display_item / text_input_item values after an action ---
// Called after a successful action so e.g. ssh_key_set's effect on
// GithubSshKeys is visible without forcing the user to reopen settings.
async function refreshDisplayItems() {
    const tasks = [];

    document.querySelectorAll('[data-item-type="text_display_item"][data-param]').forEach(el => {
        tasks.push((async () => {
            try {
                const resp = await Api.getParam(el.dataset.param);
                const v = resp?.value;
                el.textContent = (v === '' || v == null) ? tr('(empty)') : String(v);
            } catch (err) {
                console.warn('[settings] refresh display failed:', el.dataset.param, err);
            }
        })());
    });

    document.querySelectorAll('input[data-item-type="text_input_item"][data-param]').forEach(el => {
        tasks.push((async () => {
            if (document.activeElement === el) return; // don't stomp user typing
            try {
                const resp = await Api.getParam(el.dataset.param);
                el.value = resp?.value ?? '';
            } catch {}
        })());
    });

    await Promise.all(tasks);
}

// --- Text Input Item (typed value → POSTs to /api/action/{action}, or to
// /api/settings/params/{key} if no action is declared). Used by dashy
// mirrors of upstream settings that need a side effect on save.
function createTextInputItem(setting) {
    const key = setting.id || setting.key;
    const action = setting.action;
    const initial = setting.current_value ?? '';

    const wrap = createElement('div', 'flex items-center gap-2 mt-3 w-full');

    const input = createElement('input', 'input input-bordered flex-1 min-w-0', {
        type: 'text',
        placeholder: setting.placeholder || '',
        dataset: { param: key, itemType: 'text_input_item' }
    });
    input.value = initial;
    if (action) input.dataset.action = action;

    const saveBtn = createElement('button', 'btn btn-primary btn-sm shrink-0', {
        textContent: tr('Save')
    });

    async function commit() {
        const value = input.value.trim();
        if (!value) return;
        if (saveBtn.classList.contains('btn-disabled')) return;
        saveBtn.classList.add('btn-disabled');
        saveBtn.textContent = tr('Saving…');
        try {
            if (action) {
                await Api.callAction(action, { value });
            } else {
                await Api.saveParam(key, value);
            }
            await refreshDisplayItems();
            _pulseBtn(saveBtn, tr('Saved'), 'btn-success');
        } catch (err) {
            console.error('[settings] text_input save failed:', err);
            _pulseBtn(saveBtn, tr('Error'), 'btn-error', 2000);
        }
    }

    saveBtn.addEventListener('click', commit);
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); commit(); }
    });

    wrap.appendChild(input);
    wrap.appendChild(saveBtn);
    return wrap;
}

// --- Text Display Item (read-only render of a param value)
function createTextDisplayItem(setting) {
    const key = setting.id || setting.key;
    const initial = setting.current_value ?? '';
    const text = (initial === '' || initial == null) ? '(empty)' : String(initial);
    return createElement('pre',
        'mt-2 p-3 bg-base-300/50 rounded text-xs whitespace-pre-wrap break-all ' +
        'max-h-40 overflow-auto font-mono',
        {
            textContent: text,
            dataset: { param: key, itemType: 'text_display_item' }
        }
    );
}

// --- Action Item (button that POSTs to /api/action/{action} with no body)
// Known destructive actions get an error-styled button so users recognize
// the side effect at a glance.
const _DESTRUCTIVE_ACTIONS = new Set(['ssh_key_clear']);
function createActionItem(setting) {
    const key = setting.id || setting.key;
    const action = setting.action || key;
    const isDestructive = _DESTRUCTIVE_ACTIONS.has(action);
    const klass = isDestructive
        ? 'btn btn-error btn-sm'
        : 'btn btn-outline btn-sm';
    const btn = createElement('button', klass, {
        textContent: setting.button_label || setting.title || setting.label || tr('Run'),
        dataset: { param: key, action, itemType: 'action_item' }
    });
    btn.addEventListener('click', async () => {
        if (btn.classList.contains('btn-disabled')) return;
        btn.classList.add('btn-disabled');
        const orig = btn.textContent;
        btn._origText = orig;
        btn.textContent = 'Running…';
        try {
            await Api.callAction(action);
            await refreshDisplayItems();
            _pulseBtn(btn, 'Done', 'btn-success');
        } catch (err) {
            console.error('[settings] action_item run failed:', err);
            _pulseBtn(btn, 'Error', 'btn-error', 2000);
        }
    });
    return btn;
}

// --- Setting Item Container (Tesla-style list item) ---
function createSettingItem(setting) {
    const key = setting.id || setting.key;
    const isRemote = !!setting.key;
    const isDependent = setting.dependsOn || setting.initially_enabled_by;
    const type = setting.type;
    const isToggle = type === 'toggle' || type === 'toggle_item';

    const item = createElement('div', 'p-4 hover:bg-base-100 transition-colors duration-200');

    // Add dependent class for child settings (nested inset card style)
    if (isDependent) {
        item.classList.add('ml-4', 'mr-2', 'my-1', 'rounded-lg', 'bg-base-300/50');
        item.dataset.dependsOn = setting.dependsOn || setting.initially_enabled_by?.param;
    }

    // Row 1: Title + Control on the same line
    const topRow = createElement('div', 'flex justify-between items-center gap-4');

    // Remote settings arrive already translated (server-side, as HTML); local
    // settings carry English literals, so translate them client-side via tr().
    const labelStr = setting.label || setting.title;
    const labelText = createElement('p', 'font-medium flex-1 min-w-0 text-base', {
        [isRemote ? 'innerHTML' : 'textContent']: isRemote ? labelStr : tr(labelStr)
    });
    topRow.appendChild(labelText);

    // Row 2: Description spanning full width
    const description = setting.description;
    let descRow = null;
    if (description) {
        descRow = createElement('p', 'text-sm text-base-content/50 mt-0.5', {
            [isRemote ? 'innerHTML' : 'textContent']: isRemote ? description : tr(description)
        });
    }

    // needs_restart params (upstream TogglesLayout) restart openpilot on change;
    // note it in the description and, below, block the toggle while engaged.
    if (setting.needs_restart) {
        const note = tr('Changing this setting will restart openpilot if the car is powered on.');
        if (!descRow) {
            descRow = createElement('p', 'text-sm text-base-content/50 mt-0.5', { textContent: note });
        } else {
            descRow.append((descRow.textContent ? ' ' : '') + note);
        }
    }

    let controlElement;

    switch (type) {
        case 'toggle':
        case 'toggle_item':
            controlElement = createToggleControl(setting);
            if (setting.needs_restart) {
                controlElement.dataset.needsRestart = 'true';
                controlElement.disabled = _settingsEngaged;
            }
            topRow.appendChild(controlElement);
            item.appendChild(topRow);
            if (descRow) item.appendChild(descRow);
            // Make entire row tappable for toggles
            item.classList.add('cursor-pointer', 'active:bg-base-100/50');
            item.addEventListener('click', (e) => {
                if (controlElement.disabled) return;  // needs_restart toggle blocked while engaged
                // Don't toggle if clicking the toggle itself
                if (e.target.matches('input[type="checkbox"]')) return;
                controlElement.checked = !controlElement.checked;
                controlElement.dispatchEvent(new Event('change', { bubbles: true }));
            });
            break;
        case 'stepper':
        case 'spin_button_item':
        case 'double_spin_button_item':
            controlElement = createStepperControl(setting);
            topRow.appendChild(controlElement);
            item.appendChild(topRow);
            if (descRow) item.appendChild(descRow);
            return item;
        case 'text_spin_button_item':
            // Use bottom sheet selector for text options (more mobile-friendly)
            controlElement = createSelectFromTextSpin(setting);
            topRow.appendChild(controlElement);
            item.appendChild(topRow);
            if (descRow) item.appendChild(descRow);
            return item;
        case 'btn-group':
        case 'button-group':
            controlElement = createButtonGroupControl(setting);
            topRow.appendChild(controlElement);
            item.appendChild(topRow);
            if (descRow) item.appendChild(descRow);
            return item;
        case 'text-input':
            controlElement = createTextInputControl(setting);
            topRow.appendChild(controlElement);
            item.appendChild(topRow);
            if (descRow) item.appendChild(descRow);
            break;
        case 'select':
            controlElement = createSelectControl(setting);
            topRow.appendChild(controlElement);
            item.appendChild(topRow);
            if (descRow) item.appendChild(descRow);
            return item;
        case 'text_input_item':
            // Title + description stacked; input+save button on a third
            // full-width row underneath since the input needs room.
            item.appendChild(topRow);
            if (descRow) item.appendChild(descRow);
            item.appendChild(createTextInputItem(setting));
            return item;
        case 'text_display_item':
            item.appendChild(topRow);
            if (descRow) item.appendChild(descRow);
            item.appendChild(createTextDisplayItem(setting));
            return item;
        case 'action_item': {
            // Single-button row — title becomes the button label so we
            // don't repeat it both in the label column and the button.
            controlElement = createActionItem(setting);
            const actionRow = createElement('div', 'flex justify-end');
            actionRow.appendChild(controlElement);
            item.appendChild(actionRow);
            if (descRow) item.appendChild(descRow);
            return item;
        }
        default:
            item.appendChild(topRow);
            if (descRow) item.appendChild(descRow);
    }

    return item;
}

// --- Toggle Dependent Settings Visibility ---
function toggleDependentSettings(parentKey, isEnabled) {
    // Match both old class and new DaisyUI card class
    const dependents = document.querySelectorAll(`[data-depends-on="${parentKey}"]`);
    dependents.forEach(item => {
        item.style.display = isEnabled ? '' : 'none';
    });
}

// --- Update Stepper Button States (DaisyUI) ---
function updateStepperButtons(stepper, value, min, max) {
    const buttons = stepper.querySelectorAll('button');
    const minusBtn = buttons[0];
    const plusBtn = buttons[buttons.length - 1];

    if (minusBtn) {
        minusBtn.disabled = value <= min;
        minusBtn.classList.toggle('btn-disabled', value <= min);
    }

    if (plusBtn) {
        plusBtn.disabled = value >= max;
        plusBtn.classList.toggle('btn-disabled', value >= max);
    }
}

// --- Check if setting has dependents ---
function hasChildren(setting, allSettings) {
    const key = setting.id || setting.key;
    return allSettings.some(s =>
        s.dependsOn === key || s.initially_enabled_by?.param === key
    );
}

// --- Render Section Content (shared between mobile/desktop) ---
// Items are rendered directly into container (card with dividers)
function renderSectionContent(section, container) {
    const allSettings = section.settings;
    let currentGroup = null;
    let currentParentKey = null;

    allSettings.forEach(setting => {
        const item = createSettingItem(setting);
        const key = setting.id || setting.key;
        const isDependent = setting.dependsOn || setting.initially_enabled_by;
        const parentKey = setting.dependsOn || setting.initially_enabled_by?.param;

        // Initialize stepper button states
        const stepper = item.querySelector('.join[data-param]');
        if (stepper && stepper.querySelector('.stepper-value')) {
            const valueEl = stepper.querySelector('.stepper-value');
            const currentValue = parseFloat(valueEl.dataset.actualValue);
            const min = stepper.dataset.min !== undefined ? parseFloat(stepper.dataset.min) : -Infinity;
            const max = stepper.dataset.max !== undefined ? parseFloat(stepper.dataset.max) : Infinity;
            updateStepperButtons(stepper, currentValue, min, max);
        }

        if (isDependent && currentGroup && parentKey === currentParentKey) {
            item.style.display = 'none';
            currentGroup.appendChild(item);
        } else if (hasChildren(setting, allSettings)) {
            currentGroup = createElement('div', '');
            currentGroup.dataset.parentKey = key;
            currentParentKey = key;
            currentGroup.appendChild(item);
            container.appendChild(currentGroup);
        } else if (isDependent) {
            const existingGroup = container.querySelector(`[data-parent-key="${parentKey}"]`);
            if (existingGroup) {
                item.style.display = 'none';
                existingGroup.appendChild(item);
            } else {
                item.style.display = 'none';
                container.appendChild(item);
            }
            currentGroup = null;
            currentParentKey = null;
        } else {
            container.appendChild(item);
            currentGroup = null;
            currentParentKey = null;
        }
    });
}

