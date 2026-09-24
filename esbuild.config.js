import esbuild from 'esbuild';
import https from 'https';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ESLint } from 'eslint';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// License banner for all JS bundles
const LICENSE_BANNER = `/*
 * Copyright (c) 2026, Rick Lan
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, and/or sublicense,
 * for non-commercial purposes only, subject to the following conditions:
 *
 * - The above copyright notice and this permission notice shall be included in
 *   all copies or substantial portions of the Software.
 * - Commercial use (e.g. use in a product, service, or activity intended to
 *   generate revenue) is prohibited without explicit written permission from
 *   the copyright holder.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
 * INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A
 * PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
 * HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
 * OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
 * SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */
`;

// Lint combined bundle - catches undefined variables before runtime
async function lintBundle(code, bundleName) {
  const eslint = new ESLint({
    overrideConfigFile: true,
    overrideConfig: {
      languageOptions: {
        ecmaVersion: 2022,
        sourceType: 'script',
        globals: {
          // Browser globals
          window: 'readonly',
          document: 'readonly',
          console: 'readonly',
          localStorage: 'readonly',
          sessionStorage: 'readonly',
          fetch: 'readonly',
          setTimeout: 'readonly',
          setInterval: 'readonly',
          clearTimeout: 'readonly',
          clearInterval: 'readonly',
          requestAnimationFrame: 'readonly',
          cancelAnimationFrame: 'readonly',
          navigator: 'readonly',
          location: 'readonly',
          history: 'readonly',
          URLSearchParams: 'readonly',
          URL: 'readonly',
          Blob: 'readonly',
          FileReader: 'readonly',
          Image: 'readonly',
          Date: 'readonly',
          Math: 'readonly',
          JSON: 'readonly',
          Promise: 'readonly',
          Map: 'readonly',
          Set: 'readonly',
          WeakMap: 'readonly',
          Array: 'readonly',
          Object: 'readonly',
          String: 'readonly',
          Number: 'readonly',
          Boolean: 'readonly',
          Error: 'readonly',
          TypeError: 'readonly',
          ReferenceError: 'readonly',
          ResizeObserver: 'readonly',
          MutationObserver: 'readonly',
          IntersectionObserver: 'readonly',
          Event: 'readonly',
          CustomEvent: 'readonly',
          HTMLElement: 'readonly',
          Node: 'readonly',
          // Server-Sent Events
          EventSource: 'readonly',
          // Encoding
          TextDecoder: 'readonly',
          TextEncoder: 'readonly',
          // Fetch
          AbortController: 'readonly',
          AbortSignal: 'readonly',
          // Canvas
          Path2D: 'readonly',
          // App globals from other bundles (themes load after app)
          TeslaTheme: 'readonly',
          AlertRenderer: 'readonly',
          SettingsButton: 'readonly',
          StatusBar: 'readonly',
          Icons: 'readonly',
          ScreenObserver: 'readonly',
          ConnectionState: 'readonly',
          // i18n helpers (defined in core/i18n.js, loaded first)
          tr: 'readonly',
          tr_noop: 'readonly',
          applyI18n: 'readonly',
          WakeLock: 'readonly',
        }
      },
      rules: {
        'no-undef': 'error',
        'no-unused-vars': 'off',  // Too noisy for combined bundle
        'no-empty': 'off',
        'no-console': 'off',
      }
    }
  });

  const results = await eslint.lintText(code, { filePath: `${bundleName}.js` });
  const errors = results[0]?.messages.filter(m => m.severity === 2) || [];

  if (errors.length > 0) {
    console.error(`\n❌ Lint errors in ${bundleName}:`);
    for (const err of errors) {
      console.error(`   Line ${err.line}: ${err.message}`);
    }
    return false;
  }
  return true;
}

// Helper to download file from URL
async function downloadFile(url, dest) {
  const dir = path.dirname(dest);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(dest);
    https.get(url, (response) => {
      response.pipe(file);
      file.on('finish', () => {
        file.close(resolve);
      });
    }).on('error', (err) => {
      fs.unlink(dest, () => {});
      reject(err);
    });
  });
}

// Clean dist directory
if (fs.existsSync('dist')) {
  fs.rmSync('dist', { recursive: true });
}
fs.mkdirSync('dist', { recursive: true });
fs.mkdirSync('dist/js', { recursive: true });
fs.mkdirSync('dist/lib', { recursive: true });
fs.mkdirSync('dist/css', { recursive: true });
fs.mkdirSync('dist/icons', { recursive: true });
fs.mkdirSync('dist/pages', { recursive: true });
fs.mkdirSync('dist/fonts', { recursive: true });

// Ensure src/lib directory exists
const srcLibDir = 'src/lib';
const srcFontsDir = 'src/lib/fonts';
if (!fs.existsSync(srcLibDir)) {
  fs.mkdirSync(srcLibDir, { recursive: true });
}
if (!fs.existsSync(srcFontsDir)) {
  fs.mkdirSync(srcFontsDir, { recursive: true });
}

// Download libraries to src/js/lib if they don't exist
console.log('📦 Checking external libraries...');

// HLS.js minified version
const hlsMinPath = path.join(srcLibDir, 'hls.min.js');
if (!fs.existsSync(hlsMinPath)) {
  console.log('  Downloading hls.min.js to src/lib...');
  const hlsMinUrl = 'https://unpkg.com/hls.js@1.6.11/dist/hls.min.js';
  await downloadFile(hlsMinUrl, hlsMinPath);
  console.log('  ✅ HLS.js saved to src/lib');
}

// Geist Mono variable font (used by the Tesla HUD for that instrument-cluster feel)
const geistMonoPath = path.join(srcFontsDir, 'GeistMono-Variable.woff2');
if (!fs.existsSync(geistMonoPath)) {
  console.log('  Downloading Geist Mono variable to src/lib/fonts...');
  const geistMonoUrl = 'https://cdn.jsdelivr.net/npm/geist@1.4.2/dist/fonts/geist-mono/GeistMono-Variable.woff2';
  await downloadFile(geistMonoUrl, geistMonoPath);
  console.log('  ✅ Geist Mono saved to src/lib/fonts');
}

console.log('🔨 Building JavaScript bundles...');

// Copy libraries to dist/lib (player.html loads /lib/hls.js directly)
console.log('  Processing libraries...');
fs.copyFileSync(hlsMinPath, 'dist/lib/hls.min.js');
fs.copyFileSync(geistMonoPath, 'dist/fonts/GeistMono-Variable.woff2');

// Build main app bundle with all original functionality
console.log('  Building main app bundle...');

// Load order matters - dependencies first
const appFiles = [
  // Core modules (order matters: i18n first so tr()/tr_noop() exist before any
  // module uses them at load time, then debug, event_bus, state which uses eventBus)
  'src/js/core/i18n.js',
  'src/js/core/wake_lock.js',
  'src/js/core/debug.js',
  'src/js/core/event_bus.js',
  'src/js/core/state.js',
  'src/js/core/utils.js',
  'src/js/core/screen_observer.js',
  'src/js/core/connection_state.js',  // Central state machine for connection UI
  'src/js/core/data_stream.js',
  'src/js/core/api.js',

  // Settings page
  'src/js/pages/settings/config.js',
  'src/js/pages/settings/ui.js',
  'src/js/pages/settings/manager.js',
  'src/js/pages/settings/index.js',
  'src/js/pages/settings/overlay.js',

  // Files page
  'src/js/pages/files/index.js',

  // HUD common components
  'src/js/pages/hud/common/icons.js',
  'src/js/pages/hud/common/status_bar.js',
  'src/js/pages/hud/common/settings_button.js',
  'src/js/pages/hud/common/alert_renderer.js',

  // HUD orchestrator (themes loaded separately)
  'src/js/pages/hud/index.js',

  // Acceleration EQ (model loads before widgets that use it)
  'src/js/pages/settings/accel_eq_model.js',
  'src/js/pages/settings/accel_eq_editor.js',
  'src/js/pages/settings/accel_eq_page.js',

  // Chestnut (eGPU)
  'src/js/pages/settings/chestnut_page.js',

  // Main app (wires everything together)
  'src/js/app.js'
];

let appBundle = '// Main app bundle\n';
appBundle += '(function() {\n';
appBundle += '"use strict";\n\n';

// Add all the app files
for (const file of appFiles) {
  if (fs.existsSync(file)) {
    appBundle += `// === ${file} ===\n`;
    appBundle += fs.readFileSync(file, 'utf8') + '\n\n';
  }
}

appBundle += '\n})();';

// Lint combined bundle before transform
console.log('  Linting app bundle...');
if (!await lintBundle(appBundle, 'app')) {
  process.exit(1);
}

// Transform app bundle
const minifiedApp = await esbuild.transform(appBundle, {
  minify: true,
  target: 'es2020'
});
fs.writeFileSync('dist/js/app.js', LICENSE_BANNER + minifiedApp.code);

// Build theme bundles separately
console.log('  Building theme bundles...');
fs.mkdirSync('dist/js/themes', { recursive: true });

const themes = [
  {
    name: 'tesla',
    files: [
      'src/js/pages/hud/themes/tesla/viz/model_renderer.js',
      'src/js/pages/hud/themes/tesla/viz/hud_renderer.js',
      'src/js/pages/hud/themes/tesla/index.js'
    ]
  }
];

for (const theme of themes) {
  // Wrap theme in IIFE to allow re-declaration when reloading
  // Classes/const at top level create non-deletable globals, but window.X = X is deletable
  let themeBundle = `// Theme: ${theme.name}\n`;
  themeBundle += '(function() {\n';
  themeBundle += '"use strict";\n\n';

  for (const file of theme.files) {
    if (fs.existsSync(file)) {
      themeBundle += `// === ${file} ===\n`;
      themeBundle += fs.readFileSync(file, 'utf8') + '\n\n';
    }
  }

  // Theme files already have window.X = X exports at the end
  // The IIFE wrapper makes class declarations local, and window.X assignments deletable
  themeBundle += '})();\n';

  // Lint theme bundle
  console.log(`  Linting ${theme.name} theme...`);
  if (!await lintBundle(themeBundle, `theme-${theme.name}`)) {
    process.exit(1);
  }

  const minifiedTheme = await esbuild.transform(themeBundle, {
    minify: true,
    target: 'es2020'
  });
  fs.writeFileSync(`dist/js/themes/${theme.name}.js`, LICENSE_BANNER + minifiedTheme.code);
  const themeSize = fs.statSync(`dist/js/themes/${theme.name}.js`).size;
  console.log(`   themes/${theme.name}.js: ${(themeSize / 1024).toFixed(1)}KB`);
}

// CSS is now handled by Tailwind (npm run build:css)
console.log('🎨 CSS built by Tailwind...');

console.log('📄 Copying HTML and assets...');

// Copy HTML files
const htmlContent = fs.readFileSync('src/index.html', 'utf8')
  .replace(/\/js\/main\.js/g, '/js/app.js')
  .replace(/type="module"\s*/g, '');
fs.writeFileSync('dist/index.html', htmlContent);

// Copy player.html if it exists
if (fs.existsSync('src/pages/player.html')) {
  const playerContent = fs.readFileSync('src/pages/player.html', 'utf8');
  fs.writeFileSync('dist/pages/player.html', playerContent);
}

// Copy icons
if (fs.existsSync('src/icons/icon-192x192.png')) {
  fs.copyFileSync('src/icons/icon-192x192.png', 'dist/icons/icon-192x192.png');
}
if (fs.existsSync('src/icons/dashy.png')) {
  fs.copyFileSync('src/icons/dashy.png', 'dist/icons/dashy.png');
}

// Copy experimental mode icons
if (fs.existsSync('src/icons/exp')) {
  fs.mkdirSync('dist/icons/exp', { recursive: true });
  for (const file of fs.readdirSync('src/icons/exp')) {
    if (file.endsWith('.png')) {
      fs.copyFileSync(`src/icons/exp/${file}`, `dist/icons/exp/${file}`);
    }
  }
}

console.log('✅ Build complete! Files are in dist/');
console.log('📊 Bundle sizes:');
const appSize = fs.statSync('dist/js/app.js').size;
const hlsSize = fs.statSync('dist/lib/hls.min.js').size;

console.log(`   js/app.js: ${(appSize / 1024).toFixed(0)}KB`);
console.log(`   lib/hls.min.js: ${(hlsSize / 1024).toFixed(0)}KB (used only by /pages/player.html)`);
