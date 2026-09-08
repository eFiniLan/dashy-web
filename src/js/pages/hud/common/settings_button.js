// ============================================
// SettingsButton - Floating Settings Button
// ============================================

const SettingsButton = {
    _button: null,

    create(container) {
        this.destroy();

        this._button = document.createElement('button');
        this._button.id = 'hud-settings-btn';
        this._button.className = 'btn btn-square btn-md md:btn-lg bg-base-300/90 hover:bg-base-200 border-base-content/10 focus:outline-none focus:ring-0 shadow-lg';
        this._button.style.cssText = `
            position: absolute;
            right: 12px;
            bottom: 16px;
            z-index: 200;
            pointer-events: auto;
        `;
        this._button.innerHTML = Icons.render('settings', 24);
        this._button.onclick = (e) => {
            e.stopPropagation();
            if (typeof PanelOverlay !== 'undefined') {
                PanelOverlay.show('settings');
            }
        };

        container.appendChild(this._button);
    },

    destroy() {
        if (this._button) {
            this._button.remove();
            this._button = null;
        }
    }
};

window.SettingsButton = SettingsButton;
