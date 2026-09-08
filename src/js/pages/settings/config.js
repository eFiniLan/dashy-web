// --- Settings Configuration ---

const localSettingsConfig = {
    // No standalone local sections. The browser-local HUD visual toggles below
    // are injected into the remote "Device" section as dependents of
    // dp_dev_dashy ("Enable dashy Visual") — indented, shown only when it's on.
    sections: [],

    dashyVisual: [
        {
            id: 'HudModeEnabled',
            type: 'toggle',
            label: tr_noop('Heads-up Display (HUD) Mode'),
            description: tr_noop('Mirror the display for windshield projection.'),
            defaultValue: false,
            storage: 'local',
            dependsOn: 'dp_dev_dashy'
        },
        {
            id: 'RainbowEnabled',
            type: 'toggle',
            label: tr_noop('Rainbow Road'),
            description: tr_noop('Animated rainbow gradient on the driving path. Scrolls with vehicle speed.'),
            defaultValue: false,
            storage: 'local',
            dependsOn: 'dp_dev_dashy'
        },
        {
            id: 'LeadStatsEnabled',
            type: 'toggle',
            label: tr_noop('Lead Stats Panel'),
            description: tr_noop('Show distance, speed, and TTC for the lead vehicle at the bottom of the HUD.'),
            defaultValue: true,
            storage: 'local',
            dependsOn: 'dp_dev_dashy'
        }
    ]
};
