import { readFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, resolve } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Load a window-global source file (e.g. `const X={...}; window.X=X;`) into
// an isolated fake `window` and return that window. Mirrors how the browser
// bundle exposes modules, with no module.exports needed in the source.
export function loadGlobalModule(relPath) {
  const abs = resolve(__dirname, "..", relPath);
  const src = readFileSync(abs, "utf8");
  const win = {};
  // eslint-disable-next-line no-new-func
  new Function("window", src)(win);
  return win;
}
