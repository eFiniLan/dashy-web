// PanelOverlay - Fullscreen panel overlay (Tesla-style)
// Contains Settings and Files tabs

const PanelOverlay = {
    // State
    _overlay: null,
    _contentContainer: null,
    _closeBtn: null,
    _currentTab: 'settings',
    _chestnutPage: null,
    _isOpen: false,
    _isConnected: false,  // Start disconnected, set to true when the data stream connects
    _hudEnabled: true,  // false when there is no HUD to close to: dp_dev_dashy off, or offroad
    _keyHandler: null,

    // Show the overlay with optional initial tab
    async show(initialTab = 'settings') {
        console.log('[PanelOverlay] show() called, _isOpen=' + this._isOpen);
        if (this._isOpen) return;
        this._isOpen = true;
        WakeLock.setWanted(false);   // panel is up — no longer viewing the visualization

        // The Accel tab only works when the planner side is deployed (the
        // dp_lon_accel_profiles param is registered). Check before building the
        // tabs so we never show a tab whose edits can't be saved. Cache only a
        // positive result (availability is deploy-time) — re-probe otherwise so
        // a transient failure on a disconnected first open can recover.
        // Probed together, and without retries: these are reads, and with the
        // server flaky the panel must still appear promptly (retries would hold
        // it for 3 attempts x 5s each, twice over).
        [this._accelEqAvailable, this._chestnutAvailable] = await Promise.all([
            this._accelEqAvailable === true || this._fetchAccelEqAvailable(),
            this._chestnutAvailable === true || this._fetchChestnutAvailable(),
        ]);
        if (initialTab === 'accel' && !this._accelEqAvailable) initialTab = 'settings';
        if (initialTab === 'chestnut' && !this._chestnutAvailable) initialTab = 'settings';
        this._currentTab = initialTab;

        this._createOverlay();
        document.body.appendChild(this._overlay);

        // Update close button state
        console.log('[PanelOverlay] show() calling _updateCloseButton');
        this._updateCloseButton();

        // Load initial tab content
        await this._loadTabContent(this._currentTab);
    },

    // Accel tab is available iff serverd serves the accel-eq config — which it
    // only does when the planner lib imported AND the profiles param is
    // registered (so saves work). 404 / error → unavailable.
    async _fetchAccelEqAvailable() {
        try {
            const cfg = await Api.get('/api/accel_eq/config', { retries: 0 });
            return !!(cfg && !cfg.error);
        } catch {
            return false;
        }
    },

    // The eGPU tab is available iff serverd can find the big-model metafile,
    // which only exists on builds with the chestnut feature. 404 → no eGPU
    // hardware support on this build → tab hidden, exactly like Accel EQ.
    async _fetchChestnutAvailable() {
        try {
            const info = await Api.get('/api/chestnut/info', { retries: 0 });
            return !!(info && !info.error);
        } catch {
            return false;
        }
    },

    // Hide the overlay. Closing means "show the HUD", so it needs a HUD to show:
    // the toggle on, a drive in progress, and the stream up. The X button is
    // hidden or a spinner in the other states, but Escape lands here too.
    hide() {
        if (!this._isOpen) return;
        if (!this._hudEnabled || !this._isConnected) return;

        this._isOpen = false;
        WakeLock.setWanted(true);   // back to the visualization — keep the screen awake

        if (this._accelPage) { this._accelPage.destroy(); this._accelPage = null; }
        if (this._chestnutPage) { this._chestnutPage.destroy(); this._chestnutPage = null; }
        if (this._keyHandler) { document.removeEventListener('keydown', this._keyHandler); this._keyHandler = null; }

        if (this._overlay && this._overlay.parentNode) {
            this._overlay.classList.add('animate-fade-out');
            setTimeout(() => {
                if (this._overlay && this._overlay.parentNode) {
                    this._overlay.parentNode.removeChild(this._overlay);
                }
                this._overlay = null;
                this._contentContainer = null;
                this._contentWrapper = null;
                this._closeBtn = null;
            }, 200);
        }
    },

    // Set connection state (called by the data-stream module)
    setConnected(connected) {
        this._isConnected = connected;
        this._updateCloseButton();
    },

    // Set HUD enabled state (false when dp_dev_dashy is off or the car is offroad)
    setHudEnabled(enabled) {
        this._hudEnabled = enabled;
        this._updateCloseButton();
    },

    // Update close button: X when connected, spinner when reconnecting, hidden when HUD disabled
    _updateCloseButton() {
        console.log('[PanelOverlay] _updateCloseButton: _closeBtn=' + !!this._closeBtn + ', _isConnected=' + this._isConnected + ', _hudEnabled=' + this._hudEnabled);
        if (!this._closeBtn) return;

        if (!this._hudEnabled) {
            // No HUD behind the panel (dp_dev_dashy off, or offroad): settings is the main view
            this._closeBtn.style.display = 'none';
        } else if (this._isConnected) {
            // Connected: show X, can close
            this._closeBtn.style.display = '';
            this._closeBtn.disabled = false;
            this._closeBtn.innerHTML = Icons.render('x', 20);
            console.log('[PanelOverlay] showing X');
        } else {
            // Reconnecting: show spinner, can't close
            this._closeBtn.style.display = '';
            this._closeBtn.disabled = true;
            this._closeBtn.innerHTML = '<span class="loading loading-spinner loading-sm"></span>';
            console.log('[PanelOverlay] showing spinner');
        }
    },

    // Reload current tab content (called when server reconnects)
    reload() {
        if (this._isOpen) {
            this._loadTabContent(this._currentTab);
        }
    },

    // Create the overlay DOM
    _createOverlay() {
        this._overlay = document.createElement('div');
        // Surface uses the HUD deep-dark var so panel + cluster share the
        // same background floor instead of clashing with daisyUI's base-300.
        this._overlay.className = 'fixed inset-0 z-[300] flex flex-col hud-panel-surface';
        this._overlay.style.animation = 'fadeIn 0.2s ease-out';

        // Header with close button and tabs. Tabs stack an icon over a small
        // label (two rows) so each is icon-width, not word-width — legible and
        // tappable on a phone. The Accel tab only appears when the planner side
        // is available (see show()).
        const header = document.createElement('div');
        header.className = 'flex items-center gap-2 p-2 border-b border-base-content/10 hud-mono';
        const tabBtn = (id, icon, label) =>
            `<button class="panel-tab-btn btn ${this._currentTab === id ? 'hud-tab-active' : 'btn-ghost'} h-auto py-2 px-1 flex-1 min-w-0 max-w-24 flex flex-col items-center gap-1 hud-mono" data-tab="${id}">
                ${Icons.render(icon, 20)}
                <span class="text-[10px] leading-none uppercase tracking-wide truncate max-w-full">${label}</span>
            </button>`;
        header.innerHTML = `
            <button class="btn btn-ghost btn-sm btn-circle panel-close-btn shrink-0">
                ${Icons.render('x', 20)}
            </button>
            <div class="flex-1 flex gap-1">
                ${tabBtn('settings', 'settings', tr('Settings'))}
                ${tabBtn('files', 'folder', tr('Files'))}
                ${this._accelEqAvailable ? tabBtn('accel', 'gauge', tr('Accel EQ')) : ''}
                ${this._chestnutAvailable ? tabBtn('chestnut', 'activity', tr('eGPU')) : ''}
            </div>
        `;

        // Close button handler
        this._closeBtn = header.querySelector('.panel-close-btn');
        this._closeBtn.addEventListener('click', () => this.hide());

        // Tab button handlers
        header.querySelectorAll('.panel-tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const tab = btn.dataset.tab;
                this._switchTab(tab);
            });
        });

        // Content area
        this._contentWrapper = document.createElement('div');
        this._contentWrapper.className = 'flex-1 overflow-y-auto p-3';

        this._contentContainer = document.createElement('div');
        this._contentContainer.className = 'max-w-2xl mx-auto';
        this._contentContainer.innerHTML = '<div class="text-center p-8"><span class="loading loading-spinner loading-md"></span></div>';

        this._contentWrapper.appendChild(this._contentContainer);

        this._overlay.appendChild(header);
        this._overlay.appendChild(this._contentWrapper);

        // Close on escape key (removed in hide(), whichever way the panel closes)
        this._keyHandler = (e) => { if (e.key === 'Escape') this.hide(); };
        document.addEventListener('keydown', this._keyHandler);

        // Add animations if not present
        if (!document.getElementById('panel-overlay-styles')) {
            const style = document.createElement('style');
            style.id = 'panel-overlay-styles';
            style.textContent = `
                @keyframes fadeIn {
                    from { opacity: 0; }
                    to { opacity: 1; }
                }
                .animate-fade-out {
                    animation: fadeOut 0.2s ease-out forwards;
                }
                @keyframes fadeOut {
                    from { opacity: 1; }
                    to { opacity: 0; }
                }
            `;
            document.head.appendChild(style);
        }
    },

    // Switch tab
    async _switchTab(tab) {
        if (tab === this._currentTab) return;
        this._currentTab = tab;

        // Update tab buttons — keep the same hud-tab-active class the
        // initial render uses so switching away actually removes the
        // Tesla-blue underline.
        this._overlay.querySelectorAll('.panel-tab-btn').forEach(btn => {
            if (btn.dataset.tab === tab) {
                btn.classList.remove('btn-ghost');
                btn.classList.add('hud-tab-active');
            } else {
                btn.classList.remove('hud-tab-active');
                btn.classList.add('btn-ghost');
            }
        });

        // Load content
        await this._loadTabContent(tab);
    },

    // Load tab content
    async _loadTabContent(tab) {
        if (!this._contentContainer) return;
        // Tear down the accel editor when leaving its tab — it registers window
        // listeners + a debounced save that must be released/flushed (destroy()).
        // (Re-entering 'accel' destroys+recreates in _loadAccelEqTab.)
        if (this._accelPage && tab !== 'accel') {
            this._accelPage.destroy();
            this._accelPage = null;
        }
        // Same for the eGPU page: it holds a poll interval.
        if (this._chestnutPage && tab !== 'chestnut') {
            this._chestnutPage.destroy();
            this._chestnutPage = null;
        }
        // Reset to default scrollable layout (settings tab overrides this)
        this._contentWrapper.className = 'flex-1 overflow-y-auto p-3';
        this._contentContainer.className = 'max-w-2xl mx-auto';
        this._contentContainer.innerHTML = '<div class="text-center p-8"><span class="loading loading-spinner loading-md"></span></div>';

        switch (tab) {
            case 'settings':
                await this._loadSettingsTab();
                break;
            case 'files':
                await this._loadFilesTab();
                break;
            case 'accel':
                await this._loadAccelEqTab();
                break;
            case 'chestnut':
                await this._loadChestnutTab();
                break;
        }
    },

    // Load Settings tab (split-pane: sidebar + content)
    async _loadSettingsTab() {
        if (!this._contentContainer) return;

        // Override wrapper for split-pane (flex container, children scroll independently)
        this._contentWrapper.className = 'flex-1 flex flex-col min-h-0 overflow-hidden';
        this._contentContainer.className = 'flex flex-1 min-h-0 min-w-0 w-full';
        this._contentContainer.innerHTML = '';

        // --- Sidebar --- (width set by the collapse logic below)
        const sidebar = createElement('div',
            'shrink-0 border-r border-base-content/10 overflow-y-auto py-2'
        );

        // --- Content area ---
        const contentArea = createElement('div',
            'flex-1 min-w-0 overflow-y-auto overflow-x-hidden p-3 md:p-4');

        // Fetch settings (the response also carries language-switcher metadata).
        let remoteSections = [];
        let langInfo = null;
        try {
            const data = await Api.getSettings();
            langInfo = data.languages || null;
            if (data.settings && Array.isArray(data.settings)) {
                remoteSections = data.settings;
                // Store on_change and initially_enabled_by configs
                remoteSections.forEach(section => {
                    section.settings.forEach(setting => {
                        if (setting.on_change) onChangeConfig[setting.key] = setting.on_change;
                        if (setting.initially_enabled_by) initiallyEnabledByConfig[setting.key] = setting.initially_enabled_by;
                    });
                });
            }
        } catch (e) {
            console.error('[PanelOverlay] Error loading settings:', e);
            if (window.ConnectionState) ConnectionState.onServerFailed();
            return;
        }

        // Language switch — only where serverd offers it (comma 4). Placed into
        // the Device section below, styled as one of its rows.
        const langAvailable = !!(langInfo && langInfo.available && langInfo.list
            && Object.keys(langInfo.list).length);

        // Nest the browser-local HUD visual toggles under "Enable dashy Visual"
        // (dp_dev_dashy) in the Device section — injected right after it so the
        // dependent system indents them and shows/hides them with the toggle.
        const deviceSection = remoteSections.find(s => s && s.title === 'Device' && Array.isArray(s.settings));
        if (deviceSection && Array.isArray(localSettingsConfig.dashyVisual)) {
            const idx = deviceSection.settings.findIndex(s => (s.key || s.id) === 'dp_dev_dashy');
            if (idx >= 0) deviceSection.settings.splice(idx + 1, 0, ...localSettingsConfig.dashyVisual);
        }

        // Build all sections: remote + local
        const allSections = [
            ...remoteSections,
            ...localSettingsConfig.sections
        ];

        // Render each section into a hidden container (all in DOM for dependency system)
        const sectionContainers = [];
        let deviceContainer = null;
        allSections.forEach((section, i) => {
            const container = createElement('div', '');
            container.style.display = i === 0 ? '' : 'none';

            // Settings card (section title is in sidebar, not repeated here)
            const card = createElement('div',
                'card bg-base-200 divide-y divide-base-content/10 min-w-0');
            renderSectionContent(section, card);
            // Language switch lives in the Device section (a row in its card).
            if (langAvailable && section.title === 'Device') {
                card.appendChild(this._buildLanguageRow(langInfo));
            }
            container.appendChild(card);
            if (section.title === 'Device') deviceContainer = container;

            sectionContainers.push(container);
            contentArea.appendChild(container);
        });

        // Vehicle model selector now lives in the Device section (below its card)
        // rather than as its own sidebar entry.
        const vehicleHost = deviceContainer || contentArea;
        const vehicleBlock = createElement('div', 'mt-4');
        const hasModels = await fetchAndRenderModelSelector(vehicleBlock, false);
        if (!hasModels) {
            vehicleBlock.appendChild(createElement('div',
                'text-sm text-base-content/60 p-4 text-center',
                { textContent: tr('No vehicle models available. Set dp_dev_model_list on the device to populate this list.') }
            ));
        }
        vehicleHost.appendChild(vehicleBlock);

        // Apply dependency system (scoped to contentArea so it works before DOM insertion)
        applyInitiallyEnabledBy(contentArea);

        // --- Sidebar nav (icons + collapsible) ---
        // Section name → icon. Section titles are stable English (serverd doesn't
        // translate section headers), so this map is reliable; unknown/brand
        // sections fall back to a generic icon.
        const SECTION_ICONS = {
            Device: 'smartphone', Lateral: 'move-horizontal', Longitudinal: 'move-vertical',
            UI: 'palette', Openpilot: 'brand-comma', Developer: 'code',
            // Brand sections use the actual marque (HKG → Hyundai, VAG → VW).
            'Toyota / Lexus': 'brand-toyota', Honda: 'brand-honda', HKG: 'brand-hyundai',
            VAG: 'brand-vw', Mazda: 'brand-mazda',
        };
        const sectionIcon = (title) => SECTION_ICONS[title] || 'sliders';

        const navItem = (iconName, labelText, onClick, danger = false) => {
            const btn = createElement('button',
                'nav-item w-full px-3 py-3 text-sm transition-colors hud-mono uppercase flex items-center gap-3 ' +
                (danger ? 'text-error hover:bg-error/10' : 'text-base-content/70 hover:bg-base-100'));
            const ic = createElement('span', 'shrink-0 flex items-center');
            ic.innerHTML = Icons.render(iconName, 22, 'inline-block');
            btn.appendChild(ic);
            btn.appendChild(createElement('span', 'nav-label truncate', { textContent: labelText }));
            btn.addEventListener('click', onClick);
            return btn;
        };

        // Collapse state: remembered (localStorage), else auto — collapsed on a
        // phone-width screen, expanded on desktop. Only icons show when collapsed.
        const NAV_KEY = 'dashy.settingsNavCollapsed';
        let navCollapsed;
        try {
            const v = localStorage.getItem(NAV_KEY);
            navCollapsed = v === '1' ? true : v === '0' ? false : window.innerWidth < 640;
        } catch { navCollapsed = window.innerWidth < 640; }

        function applyCollapsed() {
            sidebar.classList.toggle('w-48', !navCollapsed);
            sidebar.classList.toggle('w-14', navCollapsed);
            sidebar.querySelectorAll('.nav-label').forEach(l => l.classList.toggle('hidden', navCollapsed));
            sidebar.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('justify-center', navCollapsed));
            toggleBtn.innerHTML = Icons.render(navCollapsed ? 'chevrons-right' : 'chevrons-left', 22, 'inline-block');
        }

        const toggleBtn = createElement('button',
            'w-full px-3 py-2 mb-1 text-base-content/50 hover:bg-base-100 flex items-center justify-center');
        toggleBtn.addEventListener('click', () => {
            navCollapsed = !navCollapsed;
            try { localStorage.setItem(NAV_KEY, navCollapsed ? '1' : '0'); } catch { /* ignore */ }
            applyCollapsed();
        });
        sidebar.appendChild(toggleBtn);

        // --- Build sidebar items ---
        let activeIndex = 0;
        const sidebarItems = [];

        function switchSection(index) {
            sectionContainers[activeIndex].style.display = 'none';
            sectionContainers[index].style.display = '';
            sidebarItems[activeIndex].classList.remove('hud-sidebar-active', 'font-semibold');
            sidebarItems[activeIndex].classList.add('text-base-content/70');
            sidebarItems[index].classList.add('hud-sidebar-active', 'font-semibold');
            sidebarItems[index].classList.remove('text-base-content/70');
            activeIndex = index;
            contentArea.scrollTop = 0;
        }

        allSections.forEach((section, i) => {
            const item = navItem(sectionIcon(section.title), section.title, () => switchSection(i));
            if (i === 0) {
                item.classList.add('hud-sidebar-active', 'font-semibold');
                item.classList.remove('text-base-content/70');
            }
            sidebar.appendChild(item);
            sidebarItems.push(item);
        });

        // (Vehicle model selector now lives inside the Device section.)

        // --- Device actions (footer): Force Offroad + Reboot ---
        sidebar.appendChild(createElement('div', 'divider my-1 mx-3'));

        // Force Offroad (was the Controls tab) — a state-aware action: tap to
        // go offroad (confirmed, it disables driving), tap again to resume.
        let offroadOn = false;
        const offroadBtn = navItem('square-parking', tr('Force Offroad'), () => {
            if (offroadOn) {
                Api.saveParam('dp_dev_go_off_road', false)
                    .then(() => { offroadOn = false; refreshOffroad(); })
                    .catch((e) => console.error('[PanelOverlay] offroad off failed:', e));
            } else {
                showModal({
                    title: tr('Force Offroad?'),
                    message: tr('This temporarily disables driving mode so you can update the system. Tap again to resume.'),
                    confirmText: tr('Confirm'),
                    cancelText: tr('Cancel'),
                    confirmStyle: 'warning',
                    onConfirm: async () => { await Api.saveParam('dp_dev_go_off_road', true); offroadOn = true; refreshOffroad(); }
                });
            }
        });
        function refreshOffroad() {
            const lbl = offroadBtn.querySelector('.nav-label');
            if (lbl) lbl.textContent = offroadOn ? tr('Resume Onroad') : tr('Force Offroad');
            offroadBtn.classList.toggle('text-warning', offroadOn);
            offroadBtn.classList.toggle('text-base-content/70', !offroadOn);
            offroadBtn.title = offroadOn ? tr('Currently offroad — tap to resume') : tr('Force offroad to update');
        }
        Api.getParam('dp_dev_go_off_road')
            .then((d) => { offroadOn = !!(d && (d.value === true || d.value === 'true' || d.value === '1')); refreshOffroad(); })
            .catch(() => { /* server down — leave default */ });
        sidebar.appendChild(offroadBtn);

        const rebootBtn = navItem('power', tr('Reboot Device'), () => {
            showModal({
                title: tr('Reboot Device?'),
                message: tr('This will reboot the device to apply changes.'),
                confirmText: tr('Reboot'),
                cancelText: 'Cancel',
                confirmStyle: 'danger',
                onConfirm: async () => { await Api.saveParam('DoReboot', true); }
            });
        }, true);
        sidebar.appendChild(rebootBtn);

        applyCollapsed();   // set initial width + label visibility

        this._contentContainer.appendChild(sidebar);
        this._contentContainer.appendChild(contentArea);
    },

    // Language switch (comma-4 only; gated by serverd). A row inside the Device
    // section's card — matches the house setting-item layout (title + control on
    // one line, description below). Picking a language writes the device
    // LanguageSetting param via the generic param endpoint, then reloads the tab.
    _buildLanguageRow(langInfo) {
        const langs = langInfo.list;                      // { displayName: code }
        const codeToName = {};
        Object.entries(langs).forEach(([name, code]) => { codeToName[code] = name; });
        const current = langInfo.current;

        const item = createElement('div', 'p-4');
        const topRow = createElement('div', 'flex justify-between items-center gap-4');
        topRow.appendChild(createElement('p', 'font-medium flex-1 text-base',
            { textContent: langInfo.title || tr('Change Language') }));

        const trigger = createElement('button',
            'btn btn-ghost bg-base-300/50 justify-between gap-2 min-w-36 border border-base-content/10 shrink-0');
        trigger.append(
            createElement('span', '', { textContent: codeToName[current] || current || tr('Default') }),
            createElement('span', 'text-base-content/50', { textContent: '▾' }),
        );
        trigger.addEventListener('click', () => {
            showSelectSheet({
                title: langInfo.dialog || tr('Select a language'),
                searchable: true,
                options: Object.entries(langs).map(([name, code]) => ({ value: code, label: name })),
                currentValue: current,
                onSelect: async (code) => {
                    // bare code (e.g. "ko") — matches multilang.change_language
                    try { await Api.saveParam('LanguageSetting', code); }
                    catch (e) { console.error('[PanelOverlay] set language failed:', e); return; }
                    this._loadSettingsTab();   // re-fetch + re-render translated
                },
            });
        });

        topRow.appendChild(trigger);
        item.appendChild(topRow);
        return item;
    },

    // Load Files tab
    async _loadFilesTab() {
        if (!this._contentContainer) return;
        // Full width for file browser
        this._contentContainer.className = 'w-full';
        this._contentContainer.innerHTML = '';

        // Section header
        const header = createElement('div', 'hud-section-title mb-3 flex items-center gap-1.5 px-1');
        header.innerHTML = `${Icons.render('briefcase', 14, 'inline-block')} ${tr('FILE BROWSER')}`;
        this._contentContainer.appendChild(header);

        // Breadcrumbs
        const breadcrumbs = createElement('div', 'breadcrumbs text-sm mb-4');
        breadcrumbs.appendChild(createElement('ul'));
        this._contentContainer.appendChild(breadcrumbs);

        // Files table
        const tableWrapper = createElement('div', 'overflow-x-auto card bg-base-200');
        const table = createElement('table', 'table table-zebra w-full');
        table.innerHTML = `
            <thead>
                <tr>
                    <th class="w-12"></th>
                    <th>${tr('Name')}</th>
                    <th>${tr('Last Modified')}</th>
                    <th class="text-right">${tr('Size')}</th>
                </tr>
            </thead>
            <tbody></tbody>
        `;
        tableWrapper.appendChild(table);
        this._contentContainer.appendChild(tableWrapper);

        // Initialize files browser with custom elements
        initFilesWithElements(breadcrumbs, table);
    },

    // Load Accel EQ tab
    async _loadAccelEqTab() {
        if (!this._contentContainer) return;
        this._contentContainer.className = 'w-full';
        this._contentContainer.innerHTML = '';
        // Tear down any previous page instance (live ticker / timers).
        if (this._accelPage) { this._accelPage.destroy(); this._accelPage = null; }
        this._accelPage = AccelEqPage.render(this._contentContainer);
    },

    // Load eGPU tab
    async _loadChestnutTab() {
        if (!this._contentContainer) return;
        this._contentContainer.className = 'w-full';
        this._contentContainer.innerHTML = '';
        if (this._chestnutPage) { this._chestnutPage.destroy(); this._chestnutPage = null; }
        this._chestnutPage = ChestnutPage.render(this._contentContainer);
    }
};

window.PanelOverlay = PanelOverlay;
