# Third-party components

This repository vendors the components below. They are **not** covered by
[`LICENSE.md`](LICENSE.md) — each remains under its own licence, reproduced in
full alongside the file it covers.

| Component | Version | Files | Licence | Full text |
|---|---|---|---|---|
| [hls.js](https://github.com/video-dev/hls.js) | 1.6.11 | `src/lib/hls.min.js` | Apache-2.0 | [`src/lib/hls.LICENSE.txt`](src/lib/hls.LICENSE.txt) |
| [Geist Mono](https://github.com/vercel/geist-font) | variable | `src/lib/fonts/GeistMono-Variable.woff2` | OFL-1.1 | [`src/lib/fonts/GeistMono.LICENSE.txt`](src/lib/fonts/GeistMono.LICENSE.txt) |

Both are vendored unmodified. `hls.min.js` is the upstream minified build; its
banner comment did not survive minification, which is why the Apache-2.0 text
travels beside it as a separate file rather than inside it.

Build-time dependencies (esbuild, tailwindcss, daisyui, eslint, canvas, sharp)
are declared in `package.json`, fetched from npm, and not redistributed here —
their licences are their own and are not reproduced in this repository.

## Adding another

Vendoring anything else means: commit the upstream licence text beside the file,
add a row above, and confirm the licence actually permits redistribution in this
context. Attribution-only licences (MIT, BSD, Apache-2.0, OFL) are fine.
Copyleft (GPL, AGPL) is not — it would conflict with this repository's licence.
