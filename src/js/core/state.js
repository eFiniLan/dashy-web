// Reactive state store
// Depends on: eventBus (loaded before this file)

const state = {
    _data: {
        settings: {},
        localSettings: {},
        ui: {
            hudEnabled: true,
            hudStyle: 'tesla',
            hudModeEnabled: false,
            rainbowEnabled: false,
            leadStatsEnabled: true
        },
        files: {
            currentPath: '/',
            items: []
        }
    },

    get(path) {
        const keys = path.split('.');
        return keys.reduce((obj, key) => obj?.[key], this._data);
    },

    set(path, value) {
        const keys = path.split('.');
        const lastKey = keys.pop();
        const target = keys.reduce((obj, key) => {
            if (!obj[key]) obj[key] = {};
            return obj[key];
        }, this._data);

        const oldValue = target[lastKey];
        if (oldValue !== value) {
            target[lastKey] = value;
            eventBus.emit('state:change', { path, value, oldValue });
            eventBus.emit(`state:${path}`, value);
        }
    },

    subscribe(path, callback) {
        return eventBus.on(`state:${path}`, callback);
    }
};

// Expose to window so the separately-bundled theme code can read settings
// (e.g. ui.rainbowEnabled in ModelRenderer).
window.state = state;
