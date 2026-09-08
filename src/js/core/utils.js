// --- Utility Functions ---

// Helper function for element creation
function createElement(tag, className, attributes = {}) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    Object.entries(attributes).forEach(([key, value]) => {
        if (key === 'dataset') {
            Object.entries(value).forEach(([dataKey, dataValue]) => {
                el.dataset[dataKey] = dataValue;
            });
        } else {
            el[key] = value;
        }
    });
    return el;
}

// --- Memory management: Track active resources ---
const activeTimers = new Set();
const activeIntervals = new Set();

function setTimeout_tracked(fn, delay) {
    const id = setTimeout(() => {
        fn();
        activeTimers.delete(id);
    }, delay);
    activeTimers.add(id);
    return id;
}

function setInterval_tracked(fn, delay) {
    const id = setInterval(fn, delay);
    activeIntervals.add(id);
    return id;
}

function clearTimeout_tracked(id) {
    clearTimeout(id);
    activeTimers.delete(id);
}

function clearInterval_tracked(id) {
    clearInterval(id);
    activeIntervals.delete(id);
}

function clearAllTrackedTimers() {
    activeTimers.forEach(id => clearTimeout(id));
    activeTimers.clear();
    activeIntervals.forEach(id => clearInterval(id));
    activeIntervals.clear();
}

// --- Universal Modal Dialog (DaisyUI) ---
function showModal(options) {
    const {
        title = tr('Confirm'),
        message = '',
        confirmText = tr('Confirm'),
        cancelText = tr('Cancel'),
        confirmStyle = 'danger', // 'danger' (red) or 'primary' (blue)
        onConfirm = null,
        onCancel = null
    } = options;

    // Create DaisyUI modal (z-index higher than PanelOverlay's 300)
    const modal = createElement('dialog', 'modal modal-open');
    modal.style.zIndex = '500';

    const box = createElement('div', 'modal-box');

    const titleEl = createElement('h3', 'font-bold text-lg', { textContent: title });
    const messageEl = createElement('p', 'py-4 text-base-content/80', { textContent: message });

    const actions = createElement('div', 'modal-action');

    const cancelBtn = createElement('button', 'btn', { textContent: cancelText });
    const confirmBtn = createElement('button', `btn ${confirmStyle === 'danger' ? 'btn-error' : 'btn-primary'}`, {
        textContent: confirmText
    });

    const closeModal = () => {
        modal.classList.remove('modal-open');
        setTimeout(() => modal.remove(), 200);
    };

    cancelBtn.addEventListener('click', () => {
        closeModal();
        if (onCancel) onCancel();
    });

    confirmBtn.addEventListener('click', async () => {
        if (onConfirm) {
            confirmBtn.classList.add('loading');
            confirmBtn.disabled = true;
            try {
                await onConfirm();
            } finally {
                closeModal();
            }
        } else {
            closeModal();
        }
    });

    // Close on backdrop click
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeModal();
            if (onCancel) onCancel();
        }
    });

    actions.appendChild(cancelBtn);
    actions.appendChild(confirmBtn);
    box.appendChild(titleEl);
    box.appendChild(messageEl);
    box.appendChild(actions);
    modal.appendChild(box);

    document.body.appendChild(modal);

    return { close: closeModal };
}
