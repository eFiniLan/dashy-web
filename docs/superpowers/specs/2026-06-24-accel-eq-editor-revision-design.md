# Acceleration EQ — Editor UX Revision

**Date:** 2026-06-24
**Status:** Design — pending spec review
**Author:** Rick Lan (with Claude)
**Revises:** the shipped Accel-EQ editor (branch `accel-eq`) — `accel_eq_editor.js`
and `accel_eq_page.js`. The data model, params, persistence contract, and planner
rules are **unchanged**; this is a UX/interaction redesign of the editor surface.

## Why

The shipped editor works but reads as a settings form with a canvas in it, and its
add-point interaction (a "+ Point" button that drops a point at the largest gap)
disconnects intent from result. On a phone, targeting and precision are hard. This
revision makes the **curve the instrument**: direct manipulation, a live position
marker as the signature, phone-grade targeting, and unit-aware display — while
storing exactly what the planner consumes.

## Design thesis (the one bold thing)

You edit the **active** curve and feel the car change within ~1 frame, with a
marker showing **where you are on it right now**. The **live tracer riding the
active curve is the signature**; everything else stays quiet. Spend boldness here,
nowhere else.

## Invariants (unchanged from the shipped feature)

- Storage is always **m/s (bp) / m/s² (v)** — what `longitudinal_planner` consumes.
- Planner rules still enforced by the model: 2–8 points, adjacent speeds ≥ `MIN_GAP`
  (0.5 m/s), speed ∈ [0, 60], value ∈ [0, ceiling] (max 2.0, turn 4.0), `version:1`.
- Profiles POST as a JSON string (debounced); active POSTs as a bare name (immediate).
- All numeric/curve math stays in `AccelEqModel`; the editor is a view over it.

## Interaction model — touch-first direct manipulation

Replaces the `+ Point / − Point` button row entirely. The curve is the only control.
The model is built for imprecise touch: you can't accidentally add a point, and you
can always see what your finger is hiding.

- **Grab-priority acquisition.** On touch-down, test existing points **first**, using
  a **finger-sized pixel radius** (~24px), and if any point is in range, grab it
  (select + drag). This is a *pixel* radius, not `MIN_GAP` (0.5 m/s ≈ ~3px at full
  scale — far too small to be the touch target). Anywhere near a point grabs it.
- **Add requires intent — a bare tap never creates a point.** A point is born only
  when a touch lands in genuinely empty line area **and becomes a drag** (moves past
  a small threshold). A stationary tap in empty space does nothing (deselects). So:
  tap-near-point → grab it; tap-empty-and-lift → nothing; touch-empty-and-drag → a
  point is born on the line at the touch and you're now dragging it.
- **Ghost preview.** During an add-drag, the new point renders as a faint ghost that
  **commits only on release** — you see what you're about to create before lifting.
- **Shape = drag.** Clamped by `AccelEqModel.clampDragged` (neighbor ±MIN_GAP, range).
- **Remove = `Remove` on the selected point's stepper row** (one explicit tap).
  Replaces the earlier drag-off-bottom-edge idea, which collided with normal
  downward dragging (the value axis bottoms at 0, so lowering a point could sail
  into a delete). Disabled at 2 points (`MIN_PTS` floor).
- **At 8 points** (`MAX_PTS`), an add-drag is refused and a brief "Max 8 points" tick
  shows instead.
- **Fine entry = inline stepper** on the selected point: a contextual row (only when
  a point is selected) showing exact `speed → value` with `[−] [+]` steppers plus
  `Remove` (replaces `window.prompt()`). Coarse by touch, exact by stepper. Steppers
  edit in the active **display unit** and convert to m/s on commit.
- **Reset** stays as a small affordance (resets the channel to stock).

Gesture summary: **tap-near-point = grab · drag-from-point = shape · drag-from-empty =
add-and-shape (ghost → commit on release) · select → stepper for exact/Remove.**
No modes, no add/remove buttons, no accidental adds.

The model's `addPointAtLargestGap` may remain for tests/programmatic use but is not
surfaced in the UI.

## Reading position — graticule + magnifier loupe

- **Faint graticule** behind the curve: hairlines at major speed/accel ticks (reuse
  the luce dot-grid/scope language), major brighter than minor. The curve sits on top.
- **Magnifier loupe, only while dragging** (the primary "where am I moving to"
  feedback; replaces a separate readout chip):
  - A magnified bubble **offset above the finger** (flips below near the top edge) so
    the content isn't also under the thumb — the iOS text-cursor pattern.
  - Shows the **local curve neighborhood magnified ~2–2.5×** (the dragged point, its
    neighbors, the line segments, the stock ghost) **plus the live value**
    (`64 mph → 1.40 m/s²`) in the active display unit, in/under the bubble. One element
    answers both "where" (spatial) and "what value" (numeric).
  - **Shows the clamps as feedback:** dragging toward a neighbor, you see the point
    bump the ±MIN_GAP wall in the magnified view.
  - **Cheap to render:** blit the pixel region around the touch from the existing
    canvas, scaled up, into the bubble (`drawImage` from self) — no re-running the
    curve draw; only active during a drag, so it's fine on a low-end HUD.
  - A thin vertical drop-line from the dragged point to the speed axis stays, so you
    can read its speed against the axis labels; the loupe carries the rest.
- **Occupied-zone hints:** faint vertical guides at existing points' speeds so the
  "can't add here" (±MIN_GAP) bands are visible before tapping.

## Units — display is a view layer; storage is planner units

- **One primary, driver-facing speed unit** (drop the dual m/s+mph axis): **km/h or
  mph**, defaulted from the **`IsMetric` param** (`Api.getParam('IsMetric')` —
  allowlisted via the toggles mirror, same path as `LongitudinalPersonality`).
- **Quick unit toggle = a small chip on the axis**; tap to flip km/h ↔ mph instantly.
  (m/s as a third stop is **out** unless requested — driver-facing only.)
- **Y stays m/s²** (no `g` toggle for now — second unit system not worth the upkeep
  unless asked).
- **Storage never changes:** model, validation, and every POST stay m/s / m/s².
  Display unit is applied only to axis/readout labels and to converting stepper input
  back to m/s on commit. Conversions: `×3.6` (km/h), `×2.237` (mph).
- **Display-unit preference is NOT stored in the profile JSON** (that param is the
  planner contract). Keep it in `localStorage`, defaulting to `IsMetric`.

## Deferred — zoom/overview strip (NOT in v1)

A Kdenlive-style overview strip (mini-curve + draggable viewport, X-only) was
considered for phone precision, but the **grab-priority + add-on-drag + magnifier
loupe** model above solves the real fear (accidental adds / fat-finger acquisition)
more directly and with no extra chrome or vertical space. The loupe also magnifies
the local region *while dragging*, covering most of what zoom uniquely offered.

The one case the strip would still uniquely solve is separating two points placed
**closer than a fingertip apart** (sub-0.5 m/s) — an expert edge case the inline
stepper already handles (select-nearest → nudge exactly).

**Decision: cut from v1.** Revisit only if real use shows sub-finger clustering is a
genuine pain. If added later, it's a localized change (a `viewport {s0,s1}` state +
a strip widget; only `xForSpeed`/`speedForX` change from `[0,60]` to `[s0,s1]`, and
the loupe/tracer/curve inherit it for free).

## Restraint — what we are NOT building

- **No heat-fill gradient.** It was the most decorative layer; the channel color
  already distinguishes longitudinal vs lateral, the shape conveys aggression, and a
  gradient accent is a template reflex. Build a calm, single channel-colored curve so
  the tracer pops. (Heat stays a pocket option for later, gated on real use.)
- **No pinch-zoom/pan**, and **no zoom/overview strip in v1** (the grab-priority +
  add-on-drag + loupe model supersedes it — see Deferred). No axis warping (segments
  must look straight — the line *is* `np.interp`).

## Live tracer toggle

A small show/hide control (eye / eye-off icon on the chart corner) toggles the live
tracer — and its drop-line to the speed axis / at-rest hint — off, for a
distraction-free read of the curve's shape while editing.

- **Default: on** (the tracer is the signature; show it unless the user hides it).
- **Not stored** — ephemeral editor runtime state only: not written to the profile
  JSON (planner contract) and not to `localStorage`. It resets to on each time the
  editor opens. (The unit preference, by contrast, *is* remembered in `localStorage`;
  the tracer toggle deliberately is not.)

## At-rest (offroad) state

When offroad, `vEgo` is absent and the tracer would vanish, leaving the hero invisible
and the plot looking dead. Instead (when the tracer toggle is on): park a **dim tracer
at 0** with a quiet caption — *"Live position appears while driving."* The identity
stays present at rest. When the toggle is off, neither the marker nor the hint shows.

## Channels

"Max accel / Turn limit" become two **channels** with distinct color identity:
**longitudinal** (one accent) and **lateral/turn** (a cooler accent). Same data and
tabs; the curve color tells you which surface you're on without reading the label.

## Profile flow (page-level, supporting the editor)

- **Presets become a horizontal strip** (`★ STOCK · ECO · SPORT · +`), replacing the
  vertical list + per-row `Use/Rename/Del`. Tapping a chip makes it active **and** the
  edit target — **selection is unified** (active = editing). Big tap targets, usable
  onroad. *Tradeoff accepted: you cannot tune a profile that isn't active* — and that's
  the point, since editing the live curve while driving is the hero interaction.
- **Manage sheet (⚙):** rename, duplicate, delete, and the **personality binding**
  (toggle + 3 mappings) move off the main screen into a sheet. When binding is on, the
  preset strip shows a small lock/personality glyph and the active highlight follows
  the mapping — the override is shown where selection happens, not 300px below it.
- **Personality→profile pickers use the house bottom-sheet selector**
  (`showSelectSheet` from `pages/settings/ui.js`), the same control the vehicle-model
  and `text_spin_button_item` pickers already use — **not** native `<select>`
  (inconsistent and unreliable on the device browser). Each of the three rows
  (Aggressive / Standard / Relaxed) is a trigger that opens the sheet listing the
  current profile names; selecting writes that `personality_map` entry.
  - **Stacking note:** `showSelectSheet` hardcodes `z-index` 400/401 and the panel
    overlay is 300. The manage sheet must sit **below 400** (e.g. 350) so the selector
    opens above it — layer order: overlay (300) < manage sheet (350) < select sheet
    (400/401).

## Copy

Active, consistent verbs; no abbreviations; one name per action through its flow.
- `Del` → `Delete`; `+ New` → `Duplicate` (it seeds from the current profile — name it
  for what it does); `Use` disappears (the preset chip *is* the activate action).
- Saving is silent/debounced — add a small `Saved` tick so the user knows it took.
- At-rest caption: *"Live position appears while driving."*
- Max-points feedback: *"Max 8 points."*

## Component boundaries

- `accel_eq_model.js` — unchanged math; **add** pure display-unit helpers
  (`speedToDisplay(ms, unit)`, `displayToSpeed(val, unit)`, unit constants). No viewport
  logic here (view concern).
- `accel_eq_editor.js` — gains: grab-priority hit-testing (finger-sized pixel radius);
  add-on-drag with ghost preview; magnifier loupe (drawImage-from-self, drag-only);
  graticule + occupied-zone hints; unit-aware labels; contextual inline stepper with
  `Remove`; at-rest tracer; ephemeral live-tracer show/hide toggle. Loses: the
  `+/− Point` button row. Not in v1: the zoom/overview strip + viewport state.
- `accel_eq_page.js` — gains: preset strip, manage sheet, unit default from `IsMetric`,
  `Saved` tick, revised copy. Reuses `showSelectSheet` (ui.js) for the personality→
  profile pickers. Loses: vertical profile list + per-row buttons; the always-visible
  personality card (moves into the sheet); the native `<select>` mapping dropdowns.

## Testing

- **Model unit tests (bun):** add tests for the new display-unit helpers
  (km/h/mph round-trip to m/s; clamp interplay). Existing 31 model tests stay green.
- **Editor/page:** no JS DOM/canvas harness — verify by `bun run build` (lint clean)
  + on-device/browser manual checklist: tap-near-point grabs it; tap-empty-and-lift
  adds nothing; drag-from-empty adds (ghost → commit on release); `Remove` deletes
  (disabled at 2); 8-point cap flashes; the loupe appears while dragging (offset from
  finger, shows value + clamps); unit chip flips labels but POSTed bp stays m/s;
  tracer rides the curve while driving and shows the at-rest hint offroad; preset chip
  switches active+edit; manage sheet rename/duplicate/delete + personality mapping
  (via the bottom-sheet selector) persist.

## Acceptance checklist

- [ ] No `+ Point / − Point` buttons. Grab-priority: tap within a finger-sized pixel
      radius of a point grabs it. Add only via drag-from-empty (ghost → commit on
      release); bare tap in empty space adds nothing; 8-point add-drag flashes "Max 8
      points".
- [ ] Remove = `Remove` on the selected point's stepper row (disabled at 2 points);
      no drag-off-edge. Inline stepper edits exact speed/value; no `window.prompt()`.
- [ ] Magnifier loupe appears only while dragging, offset from the finger, shows the
      magnified local curve + live value, and reflects the ±MIN_GAP clamp.
- [ ] Graticule subtle; occupied-zone hints show before tapping.
- [ ] Speed unit defaults from `IsMetric`, quick-toggles km/h↔mph; **stored bp stays
      m/s** regardless of display; preference not written into the profile JSON.
- [ ] No heat-fill, no pinch-zoom, no zoom/overview strip (v1), no axis warp.
- [ ] Live-tracer toggle (eye icon): default on, hides tracer + drop-line + at-rest
      hint when off; ephemeral — not persisted to the profile JSON or localStorage,
      resets to on per editor open.
- [ ] Offroad (toggle on): dim tracer at 0 + "Live position appears while driving."
- [ ] Preset strip = unified active+edit selection; manage sheet holds rename/duplicate/
      delete + personality binding; binding-on shows the override on the strip.
- [ ] Personality→profile pickers use `showSelectSheet` (house bottom-sheet), not native
      `<select>`; manage sheet stacks below z-400 so the selector opens on top.
- [ ] Copy: Delete/Duplicate verbs, `Saved` tick, no abbreviations.
- [ ] Existing 31 model tests green; new display-unit tests added; build lints clean.
