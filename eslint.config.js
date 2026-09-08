import js from '@eslint/js';
import globals from 'globals';

export default [
    js.configs.recommended,
    {
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            globals: {
                ...globals.browser,
                // App globals (window exports)
                state: 'readonly',
                eventBus: 'readonly',
                dataStream: 'readonly',
                Api: 'readonly',
                StatusBar: 'readonly',
                SettingsButton: 'readonly',
                AlertRenderer: 'readonly',
                Icons: 'readonly',
                // Theme classes
                TeslaTheme: 'readonly',
                ModelRenderer: 'readonly',
                HudRenderer: 'readonly',
                // Cross-file utils (bundled together)
                setTimeout_tracked: 'readonly',
                setInterval_tracked: 'readonly',
                clearTimeout_tracked: 'readonly',
                clearInterval_tracked: 'readonly',
                clearAllTrackedTimers: 'readonly',
                showModal: 'readonly',
                createElement: 'readonly',
                // Settings module functions
                setupSettingsSubscriptions: 'readonly',
                loadSettings: 'readonly',
                updateStepperButtons: 'readonly',
                handleOnChange: 'readonly',
                saveSettingToServer: 'readonly',
                saveLocalSetting: 'readonly',
                collectSettings: 'readonly',
                toggleDependentSettings: 'readonly',
                // Files module
                fetchFiles: 'readonly',
                // HUD module
                initHUD: 'readonly',
                // UI functions
                showSelectSheet: 'readonly',
                showTextInputSheet: 'readonly',
                AccelEqEditor: 'readonly',
                // Settings config
                localSettingsConfig: 'readonly',
            }
        },
        rules: {
            // Catch undefined variables (the bug we just hit)
            'no-undef': 'error',
            // Catch unused variables
            'no-unused-vars': ['warn', {
                argsIgnorePattern: '^_',
                varsIgnorePattern: '^_'
            }],
            // Allow console for debugging
            'no-console': 'off',
            // Allow empty catch blocks (common pattern)
            'no-empty': ['error', { allowEmptyCatch: true }],
        }
    },
    {
        ignores: ['dist/**', 'node_modules/**', 'src/lib/**']
    }
];
