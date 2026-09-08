# dashy-web

The frontend for dashy, dragonpilot's web-based dashboard for monitoring and
controlling your dragonpilot/openpilot device remotely (live driving view,
file browser, settings control).

This repo is the **frontend only**. The Python backend (`dashyd`, the process
that serves this bundle and streams live state to it) lives in the
`dragonpilot` repo, under `dragonpilot/dashy/`. This repo is **not runnable
standalone** — it needs a `dashyd` on the other end to talk to.

## Build

```bash
bun install
bun run build
```

Output goes to `dist/`.

## Deploy

```bash
./deploy.sh
```

This builds the frontend and copies `dist/` into
`dragonpilot/dashy/web/dist/` in a sibling `dragonpilot` checkout. By default
it targets `$HOME/dragonpilot`; override with the `DRAGONPILOT` environment
variable to point at a different checkout, e.g.:

```bash
DRAGONPILOT=/path/to/dragonpilot ./deploy.sh
```

`deploy.sh` only ever writes under `dragonpilot/dashy/web/dist/` — it never
touches any other file in the dragonpilot checkout.

## Licence

Original work here is under a non-commercial licence — see [LICENSE.md](LICENSE.md).
Note this is **not** an OSI-approved open-source licence: commercial use requires
written permission from the copyright holder.

Vendored third-party components under `src/lib/` (hls.js, Geist Mono) keep their
own licences and are not covered by the above — see [THIRD-PARTY.md](THIRD-PARTY.md).
