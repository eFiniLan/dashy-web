# Acceleration EQ — Editor UX Revision Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rework the shipped Accel-EQ editor into a touch-first instrument — direct-manipulation curve editing (grab-priority + add-on-drag + magnifier loupe), unit-aware display that stores planner units, a live-tracer signature with an at-rest state, and a decluttered preset-strip + manage flow — without touching the data model contract.

**Architecture:** Three existing files change: `accel_eq_model.js` gains pure display-unit helpers (still storing m/s); `accel_eq_editor.js` is substantially rewritten (gesture model, contextual stepper, loupe, unit labels, tracer toggle); `accel_eq_page.js` swaps the vertical profile list for a preset strip and moves rename/duplicate/delete + personality binding into a collapsible "Manage" disclosure that uses the house `showSelectSheet` picker. All numeric/curve rules stay in the model.

**Tech Stack:** Vanilla JS (IIFE global-object modules concatenated by esbuild), Canvas 2D, the existing `Api` client + `window.sm` (`dashyState` feed), `bun test`.

**Spec:** `docs/superpowers/specs/2026-06-24-accel-eq-editor-revision-design.md`

## Global Constraints

- Storage is always **m/s (bp) / m/s² (v)** — what `longitudinal_planner` consumes. Display unit is a view layer only; never persist display unit into the profile JSON.
- Planner rules enforced by `AccelEqModel` (unchanged): 2–8 points (`MIN_PTS`/`MAX_PTS`), adjacent speeds ≥ `MIN_GAP` (0.5 m/s), speed ∈ [0, `SPEED_CEIL`=60], value ∈ [0, ceiling] (`MAX_ACCEL_CEIL`=2.0 / `TURN_ACCEL_CEIL`=4.0), `version:1`.
- Profiles POST as a JSON string (debounced ~400 ms); active POSTs as a bare name (immediate). All curve/doc math stays in `AccelEqModel`; the editor is a view over it.
- Conversions: km/h = m/s × 3.6; mph = m/s × 2.237.
- Touch model: grab existing point within a **finger-sized pixel radius** (~24px), not `MIN_GAP`. A bare tap never adds; a point is born only on drag-from-empty (ghost commits on release). Remove via an explicit `Remove` control, never drag-off-edge.
- No heat-fill, no pinch-zoom, no zoom/overview strip (v1), no axis warp.
- Modules are global objects (`window.X = X`), concatenated by esbuild and ESLint-linted in the bundle — only `window` + declared globals (`AccelEqModel`, `AccelEqEditor`, `AccelEqPage`, `Api`, `Icons`, `createElement`, `setTimeout_tracked`, `showSelectSheet`, standard browser globals incl. `setInterval`/`clearInterval`/`clearTimeout`/`localStorage`) are available. Build with `cd web && bun run build`; run model tests with `cd web && bun test`.

## Deviation from spec (flagged)

The spec says rename/duplicate/delete + personality binding live in a **manage sheet**. This plan implements that as an **inline collapsible "Manage" disclosure** (default collapsed) rather than a modal sheet, because: (a) `showModal` is a fixed confirm-dialog, not a flexible content sheet — a new sheet component would be net work; (b) a real sheet reintroduces the z-index juggling the spec itself flagged (manage sheet must sit below `showSelectSheet`'s 400). A disclosure lives at the overlay's content level (z-300), so the personality `showSelectSheet` (z-400) opens cleanly above it with zero stacking work. The decluttering goal (off the always-visible main view) is met by default-collapsed. If you want a true sliding sheet instead, say so before Task 5.

## File Structure

- `web/src/js/pages/settings/accel_eq_model.js` — **modify:** add display-unit helpers. No view/viewport logic.
- `web/test/accel_eq_model.test.js` — **modify:** add unit-helper tests.
- `web/src/js/pages/settings/accel_eq_editor.js` — **rewrite:** gesture model, contextual stepper, loupe, graticule, unit labels + chip, tracer toggle, at-rest.
- `web/src/js/pages/settings/accel_eq_page.js` — **modify:** preset strip, Manage disclosure, unit default from `IsMetric`, `Saved` tick, copy. Personality pickers via `showSelectSheet`.
- `web/src/js/pages/hud/common/icons.js` — **modify:** add `eye` / `eye-off` icons for the tracer toggle.

---

### Task 1: Model — display-unit helpers

**Files:**
- Modify: `web/src/js/pages/settings/accel_eq_model.js`
- Test: `web/test/accel_eq_model.test.js`

**Interfaces:**
- Consumes: existing `AccelEqModel` (`SPEED_CEIL`, `_clamp`).
- Produces, on `AccelEqModel`:
  - `MS_TO_KMH = 3.6` (constant; `MS_TO_MPH = 2.237` already exists).
  - `speedUnitLabel(unit) -> 'km/h' | 'mph'` (`unit` ∈ `'kmh' | 'mph'`).
  - `speedToDisplay(ms, unit) -> number` — m/s → display unit.
  - `displayToSpeed(val, unit) -> number` — display unit → m/s.

- [ ] **Step 1: Add failing tests**

Append to `web/test/accel_eq_model.test.js`:

```js
test("speedToDisplay converts m/s to km/h and mph", () => {
  expect(M.speedToDisplay(10, "kmh")).toBeCloseTo(36, 6);
  expect(M.speedToDisplay(10, "mph")).toBeCloseTo(22.37, 6);
});

test("displayToSpeed is the inverse of speedToDisplay", () => {
  for (const u of ["kmh", "mph"]) {
    expect(M.displayToSpeed(M.speedToDisplay(27.0, u), u)).toBeCloseTo(27.0, 6);
  }
});

test("speedUnitLabel maps unit keys to labels", () => {
  expect(M.speedUnitLabel("kmh")).toBe("km/h");
  expect(M.speedUnitLabel("mph")).toBe("mph");
});

test("unknown unit falls back to m/s identity", () => {
  expect(M.speedToDisplay(10, "ms")).toBe(10);
  expect(M.displayToSpeed(10, "ms")).toBe(10);
  expect(M.speedUnitLabel("ms")).toBe("m/s");
});
```

- [ ] **Step 2: Run to verify failure**

Run: `cd /home/ricklan/op/dashy/web && bun test test/accel_eq_model.test.js`
Expected: FAIL — `speedToDisplay`/`displayToSpeed`/`speedUnitLabel` undefined.

- [ ] **Step 3: Implement the helpers**

In `accel_eq_model.js`, add `MS_TO_KMH: 3.6,` next to `MS_TO_MPH: 2.237,`, and add these methods (next to `msToMph`):

```js
    speedUnitLabel(unit) {
        if (unit === 'kmh') return 'km/h';
        if (unit === 'mph') return 'mph';
        return 'm/s';
    },

    speedToDisplay(ms, unit) {
        if (unit === 'kmh') return ms * this.MS_TO_KMH;
        if (unit === 'mph') return ms * this.MS_TO_MPH;
        return ms;
    },

    displayToSpeed(val, unit) {
        if (unit === 'kmh') return val / this.MS_TO_KMH;
        if (unit === 'mph') return val / this.MS_TO_MPH;
        return val;
    },
```

- [ ] **Step 4: Run to verify pass**

Run: `cd /home/ricklan/op/dashy/web && bun test test/accel_eq_model.test.js`
Expected: all tests PASS (prior 31 + 4 new = 35).

- [ ] **Step 5: Commit**

```bash
git add web/src/js/pages/settings/accel_eq_model.js web/test/accel_eq_model.test.js
git commit -m "feat(accel-eq): model display-unit helpers (m/s↔km/h/mph)"
```

---

### Task 2: Add `eye` / `eye-off` icons

**Files:**
- Modify: `web/src/js/pages/hud/common/icons.js`

**Interfaces:**
- Produces: `Icons.render('eye', size, cls)` and `Icons.render('eye-off', size, cls)` return inline SVG (same shape as existing entries like `sliders`).

- [ ] **Step 1: Add the icons**

In `icons.js`, add two entries to the icon map (alongside `settings`/`sliders`), using Feather-style paths consistent with the others:

```js
  eye: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/></svg>`,
  'eye-off': `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>`,
```

- [ ] **Step 2: Build to verify it lints + the keys exist**

Run: `cd /home/ricklan/op/dashy/web && bun run build`
Expected: "Build complete!", no lint errors.
Run: `grep -c "eye-off" dist/js/app.js`
Expected: ≥ 1.

- [ ] **Step 3: Commit**

```bash
git add web/src/js/pages/hud/common/icons.js
git commit -m "feat(icons): add eye / eye-off for the accel-eq tracer toggle"
```

---

### Task 3: Editor — touch-first interaction + contextual stepper + unit labels

**Files:**
- Rewrite: `web/src/js/pages/settings/accel_eq_editor.js`

**Interfaces:**
- Consumes: `AccelEqModel` (`clampDragged`, `interpValue`, `addPointAtSpeed`, `removePoint`, `curveToPoints`, `MIN_PTS`, `MAX_PTS`, `SPEED_CEIL`, `MIN_GAP`, `speedToDisplay`, `displayToSpeed`, `speedUnitLabel`), `createElement`, `setTimeout_tracked`.
- Produces: `window.AccelEqEditor.create(opts) -> api`.
  - `opts = { ceil, stock, points, onChange, unit='kmh', onUnitChange }`. `onChange(points)` fires on point release / add-commit / remove / reset. `onUnitChange(unit)` fires when the user flips the unit chip.
  - `api = { element, setPoints(points), getPoints(), setCeil(c), setStockGhost(curve), setLiveSpeed(ms|null), setUnit(unit), destroy() }`.

This task covers the **input model + controls + labels**; Task 4 adds the loupe and tracer toggle. Verified by build + manual (no canvas unit harness).

- [ ] **Step 1: Rewrite the editor — input model, stepper, units**

Replace the entire contents of `accel_eq_editor.js` with the following. (This removes the `+ Point / − Point` buttons, the `window.prompt` numeric entry, and the dbl-click/long-press add; adds grab-priority, add-on-drag with ghost, the contextual stepper row with `Remove`, and unit-aware labels + a unit chip. The loupe + tracer toggle are stubbed as no-ops here and filled in Task 4.)

```js
// --- Acceleration EQ — canvas curve editor widget ---
// Touch-first: grab-priority acquisition, add-only-on-drag (ghost commits on
// release), explicit Remove on the selected point, unit-aware labels.
// All numeric rules come from AccelEqModel; storage stays m/s / m/s².
const AccelEqEditor = {
    PAD: { left: 44, right: 16, top: 16, bottom: 34 },
    GRAB_RADIUS_PX: 24,     // finger-sized; NOT MIN_GAP (which is ~3px on screen)
    ADD_DRAG_THRESHOLD_PX: 6,

    create(opts) {
        const M = window.AccelEqModel;
        const state = {
            ceil: opts.ceil,
            stock: opts.stock ? M.curveToPoints(opts.stock) : null,
            points: (opts.points || []).map((p) => ({ ...p })),
            onChange: opts.onChange || (() => {}),
            onUnitChange: opts.onUnitChange || (() => {}),
            unit: opts.unit || 'kmh',
            liveSpeed: null,
            tracerOn: true,             // ephemeral; Task 4 wires the toggle
            dragIndex: -1,
            selIndex: -1,
            pendingAdd: null,           // {x0,y0,added:bool} during an empty-area press
        };

        const wrap = createElement('div', 'accel-eq-editor');
        const canvas = createElement('canvas', 'w-full rounded-lg bg-base-300/40 touch-none', {});
        wrap.appendChild(canvas);

        // Control row: unit chip (left) + flash tick (right). Stepper row is
        // appended/removed contextually below.
        const ctrlRow = createElement('div', 'flex items-center justify-between gap-2 mt-2');
        const unitChip = createElement('button', 'btn btn-xs btn-ghost hud-mono',
            { textContent: M.speedUnitLabel(state.unit) });
        const tickEl = createElement('div', 'text-xs text-base-content/50 hud-mono', { textContent: '' });
        ctrlRow.append(unitChip, tickEl);
        wrap.appendChild(ctrlRow);

        // Contextual stepper row (hidden until a point is selected)
        const stepRow = createElement('div', 'flex items-center gap-2 mt-2 hidden');
        const stepReadout = createElement('div', 'text-sm hud-mono text-base-content/80 flex-1', { textContent: '' });
        const spdMinus = createElement('button', 'btn btn-xs', { textContent: '−spd' });
        const spdPlus = createElement('button', 'btn btn-xs', { textContent: '+spd' });
        const valMinus = createElement('button', 'btn btn-xs', { textContent: '−val' });
        const valPlus = createElement('button', 'btn btn-xs', { textContent: '+val' });
        const removeBtn = createElement('button', 'btn btn-xs btn-error', { textContent: 'Remove' });
        const resetBtn = createElement('button', 'btn btn-xs btn-ghost', { textContent: 'Reset' });
        stepRow.append(stepReadout, spdMinus, spdPlus, valMinus, valPlus, removeBtn, resetBtn);
        wrap.appendChild(stepRow);

        const ctx = canvas.getContext('2d');
        let W = 300, H = 190;

        // --- domain<->pixel mapping (full range; no viewport) ---
        const innerW = () => W - AccelEqEditor.PAD.left - AccelEqEditor.PAD.right;
        const innerH = () => H - AccelEqEditor.PAD.top - AccelEqEditor.PAD.bottom;
        function xForSpeed(s) { return AccelEqEditor.PAD.left + (s / M.SPEED_CEIL) * innerW(); }
        function yForValue(v) { return AccelEqEditor.PAD.top + (1 - v / state.ceil) * innerH(); }
        function speedForX(x) { return ((x - AccelEqEditor.PAD.left) / innerW()) * M.SPEED_CEIL; }
        function valueForY(y) { return (1 - (y - AccelEqEditor.PAD.top) / innerH()) * state.ceil; }

        function draw() {
            ctx.clearRect(0, 0, W, H);
            _drawGraticule();
            _drawAxes();
            _drawOccupiedHints();
            if (state.stock) {
                ctx.strokeStyle = 'rgba(255,255,255,0.18)';
                ctx.setLineDash([4, 4]); ctx.lineWidth = 1.5;
                _polyline(state.points.length ? state.stock : state.stock);
                ctx.setLineDash([]);
            }
            ctx.strokeStyle = '#4dd0e1'; ctx.lineWidth = 2;
            _polyline(state.points);
            // points
            for (let i = 0; i < state.points.length; i++) {
                const p = state.points[i];
                ctx.beginPath();
                ctx.arc(xForSpeed(p.speed), yForValue(p.value), i === state.selIndex ? 6 : 4.5, 0, Math.PI * 2);
                ctx.fillStyle = i === state.selIndex ? '#ffffff' : '#4dd0e1';
                ctx.fill();
            }
            // ghost (pending add)
            if (state.pendingAdd && state.pendingAdd.added && state.dragIndex >= 0) {
                const p = state.points[state.dragIndex];
                ctx.beginPath();
                ctx.arc(xForSpeed(p.speed), yForValue(p.value), 6, 0, Math.PI * 2);
                ctx.strokeStyle = 'rgba(77,208,225,0.7)'; ctx.lineWidth = 1.5; ctx.stroke();
            }
            _drawTracer();   // filled in Task 4 (no-op-safe here)
            _drawLoupe();    // filled in Task 4 (no-op-safe here)
        }

        function _polyline(points) {
            ctx.beginPath();
            for (let i = 0; i < points.length; i++) {
                const x = xForSpeed(points[i].speed), y = yForValue(points[i].value);
                if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            }
            ctx.stroke();
        }

        function _drawAxes() {
            ctx.strokeStyle = 'rgba(255,255,255,0.15)'; ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(AccelEqEditor.PAD.left, AccelEqEditor.PAD.top);
            ctx.lineTo(AccelEqEditor.PAD.left, H - AccelEqEditor.PAD.bottom);
            ctx.lineTo(W - AccelEqEditor.PAD.right, H - AccelEqEditor.PAD.bottom);
            ctx.stroke();
            // x labels in the active display unit
            ctx.fillStyle = 'rgba(255,255,255,0.45)';
            ctx.font = '10px "Geist Mono", monospace';
            ctx.textAlign = 'center'; ctx.textBaseline = 'top';
            for (let s = 0; s <= M.SPEED_CEIL; s += 20) {
                const lbl = Math.round(M.speedToDisplay(s, state.unit));
                ctx.fillText(`${lbl}`, xForSpeed(s), H - AccelEqEditor.PAD.bottom + 5);
            }
            // y labels (m/s²)
            ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
            for (let i = 0; i <= 2; i++) {
                const v = (state.ceil * i) / 2;
                ctx.fillText(v.toFixed(1), AccelEqEditor.PAD.left - 6, yForValue(v));
            }
        }

        function _drawGraticule() {
            ctx.strokeStyle = 'rgba(255,255,255,0.06)'; ctx.lineWidth = 1;
            for (let s = 0; s <= M.SPEED_CEIL; s += 10) {
                const x = xForSpeed(s);
                ctx.beginPath(); ctx.moveTo(x, AccelEqEditor.PAD.top); ctx.lineTo(x, H - AccelEqEditor.PAD.bottom); ctx.stroke();
            }
            for (let i = 0; i <= 4; i++) {
                const y = AccelEqEditor.PAD.top + (i / 4) * innerH();
                ctx.beginPath(); ctx.moveTo(AccelEqEditor.PAD.left, y); ctx.lineTo(W - AccelEqEditor.PAD.right, y); ctx.stroke();
            }
        }

        function _drawOccupiedHints() {
            ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = 1;
            ctx.setLineDash([2, 3]);
            for (const p of state.points) {
                const x = xForSpeed(p.speed);
                ctx.beginPath(); ctx.moveTo(x, AccelEqEditor.PAD.top); ctx.lineTo(x, H - AccelEqEditor.PAD.bottom); ctx.stroke();
            }
            ctx.setLineDash([]);
        }

        // Task 4 fills these; safe no-ops for now.
        function _drawTracer() {}
        function _drawLoupe() {}

        // --- hit testing: grab-priority by pixel radius ---
        function _nearestPointWithinGrab(pos) {
            let best = -1, bestD2 = AccelEqEditor.GRAB_RADIUS_PX * AccelEqEditor.GRAB_RADIUS_PX;
            for (let i = 0; i < state.points.length; i++) {
                const dx = xForSpeed(state.points[i].speed) - pos.x;
                const dy = yForValue(state.points[i].value) - pos.y;
                const d2 = dx * dx + dy * dy;
                if (d2 <= bestD2) { bestD2 = d2; best = i; }
            }
            return best;
        }

        function _evtPos(e) {
            const r = canvas.getBoundingClientRect();
            const cx = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
            const cy = (e.touches ? e.touches[0].clientY : e.clientY) - r.top;
            return { x: cx * (W / r.width), y: cy * (H / r.height) };
        }

        function _inPlot(pos) {
            return pos.x >= AccelEqEditor.PAD.left && pos.x <= W - AccelEqEditor.PAD.right &&
                   pos.y >= AccelEqEditor.PAD.top && pos.y <= H - AccelEqEditor.PAD.bottom;
        }

        function onDown(e) {
            const pos = _evtPos(e);
            if (!_inPlot(pos)) return;
            const i = _nearestPointWithinGrab(pos);
            if (i >= 0) {
                // grab existing point
                state.dragIndex = i; state.selIndex = i; state.pendingAdd = null;
                _syncStepRow(); draw(); e.preventDefault();
            } else {
                // empty area: arm a pending add — only commits if it becomes a drag
                state.pendingAdd = { x0: pos.x, y0: pos.y, added: false };
                e.preventDefault();
            }
        }

        function onMove(e) {
            const pos = _evtPos(e);
            // pending add → becomes real point once moved past threshold
            if (state.pendingAdd && !state.pendingAdd.added) {
                const dx = pos.x - state.pendingAdd.x0, dy = pos.y - state.pendingAdd.y0;
                if (dx * dx + dy * dy >= AccelEqEditor.ADD_DRAG_THRESHOLD_PX * AccelEqEditor.ADD_DRAG_THRESHOLD_PX) {
                    const r = M.addPointAtSpeed(state.points, speedForX(state.pendingAdd.x0), state.ceil);
                    if (r) {
                        state.points = r.points; state.dragIndex = r.index; state.selIndex = r.index;
                        state.pendingAdd.added = true;
                    } else {
                        // can't add here (gap/cap) — flash and cancel the gesture
                        _flashTick(state.points.length >= M.MAX_PTS ? 'Max 8 points' : 'No room here');
                        state.pendingAdd = null;
                        return;
                    }
                } else {
                    return; // not yet a drag
                }
            }
            if (state.dragIndex < 0) return;
            const c = M.clampDragged(state.points, state.dragIndex, speedForX(pos.x), valueForY(pos.y), state.ceil);
            state.points[state.dragIndex] = { speed: c.speed, value: c.value };
            state.loupe = { x: pos.x, y: pos.y };   // Task 4 reads this
            _syncStepRow(); draw(); e.preventDefault();
        }

        function onUp() {
            const wasDragging = state.dragIndex >= 0;
            state.dragIndex = -1; state.pendingAdd = null; state.loupe = null;
            if (wasDragging) { state.onChange(getPoints()); }
            draw();
        }

        // --- stepper row ---
        const STEP_SPEED_MS = 0.5;   // one nudge in m/s
        const STEP_VALUE = 0.05;     // one nudge in m/s²
        function _syncStepRow() {
            if (state.selIndex < 0) { stepRow.classList.add('hidden'); return; }
            stepRow.classList.remove('hidden');
            const p = state.points[state.selIndex];
            const dsp = M.speedToDisplay(p.speed, state.unit);
            stepReadout.textContent = `${dsp.toFixed(1)} ${M.speedUnitLabel(state.unit)} → ${p.value.toFixed(2)} m/s²`;
            removeBtn.classList.toggle('btn-disabled', state.points.length <= M.MIN_PTS);
        }
        function _nudge(dSpeedMs, dVal) {
            if (state.selIndex < 0) return;
            const p = state.points[state.selIndex];
            const c = M.clampDragged(state.points, state.selIndex, p.speed + dSpeedMs, p.value + dVal, state.ceil);
            state.points[state.selIndex] = { speed: c.speed, value: c.value };
            _syncStepRow(); draw(); state.onChange(getPoints());
        }
        spdMinus.addEventListener('click', () => _nudge(-STEP_SPEED_MS, 0));
        spdPlus.addEventListener('click', () => _nudge(STEP_SPEED_MS, 0));
        valMinus.addEventListener('click', () => _nudge(0, -STEP_VALUE));
        valPlus.addEventListener('click', () => _nudge(0, STEP_VALUE));
        removeBtn.addEventListener('click', () => {
            if (state.selIndex < 0) return;
            const out = M.removePoint(state.points, state.selIndex);
            if (out) { state.points = out; state.selIndex = -1; _syncStepRow(); draw(); state.onChange(getPoints()); }
        });
        resetBtn.addEventListener('click', () => {
            if (!state.stock) return;
            state.points = state.stock.map((p) => ({ ...p }));
            state.selIndex = -1; _syncStepRow(); draw(); state.onChange(getPoints());
        });

        // --- unit chip ---
        unitChip.addEventListener('click', () => {
            state.unit = state.unit === 'kmh' ? 'mph' : 'kmh';
            unitChip.textContent = M.speedUnitLabel(state.unit);
            _syncStepRow(); draw(); state.onUnitChange(state.unit);
        });

        let tickTimer = null;
        function _flashTick(msg) {
            tickEl.textContent = msg;
            if (tickTimer) clearTimeout(tickTimer);
            tickTimer = setTimeout_tracked(() => { tickEl.textContent = ''; }, 1500);
        }

        // events
        canvas.addEventListener('mousedown', onDown);
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
        canvas.addEventListener('touchstart', onDown, { passive: false });
        canvas.addEventListener('touchmove', onMove, { passive: false });
        canvas.addEventListener('touchend', onUp);

        function resize() {
            const r = canvas.getBoundingClientRect();
            W = Math.max(280, Math.round(r.width));
            H = 190;
            canvas.width = W; canvas.height = H; canvas.style.height = `${H}px`;
            draw();
        }

        function getPoints() { return state.points.map((p) => ({ ...p })); }

        const api = {
            element: wrap,
            setPoints(points) { state.points = points.map((p) => ({ ...p })); state.selIndex = -1; _syncStepRow(); draw(); },
            getPoints,
            setCeil(c) { state.ceil = c; draw(); },
            setStockGhost(curve) { state.stock = curve ? M.curveToPoints(curve) : null; draw(); },
            setLiveSpeed(s) { state.liveSpeed = s; draw(); },
            setUnit(u) { state.unit = u; unitChip.textContent = M.speedUnitLabel(u); _syncStepRow(); draw(); },
            destroy() {
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
                window.removeEventListener('resize', resize);
                if (tickTimer) clearTimeout(tickTimer);
            },
            // exposed for Task 4
            _state: state, _ctx: () => ctx, _dims: () => ({ W, H }),
            _map: { xForSpeed, yForValue }, _redraw: draw,
        };

        setTimeout_tracked(resize, 0);
        window.addEventListener('resize', resize);
        return api;
    },
};

window.AccelEqEditor = AccelEqEditor;
```

- [ ] **Step 2: Build to verify lint + bundle**

Run: `cd /home/ricklan/op/dashy/web && bun run build`
Expected: "Build complete!", no lint errors. `grep -c "AccelEqEditor" dist/js/app.js` ≥ 1.

- [ ] **Step 3: Manual smoke (browser, if available) — non-blocking**

If a browser is reachable, open Settings → Accel: tapping near a point selects it (stepper row appears); tapping empty and lifting adds nothing; dragging from empty adds a point; `Remove` deletes (disabled at 2); unit chip flips the x labels; stepper nudges. If no browser, rely on the build + the reviewer reading the diff.

- [ ] **Step 4: Commit**

```bash
git add web/src/js/pages/settings/accel_eq_editor.js
git commit -m "feat(accel-eq): touch-first editor — grab-priority, add-on-drag, stepper+Remove, unit labels"
```

---

### Task 4: Editor — magnifier loupe, live tracer + toggle, at-rest state

**Files:**
- Modify: `web/src/js/pages/settings/accel_eq_editor.js`

**Interfaces:**
- Consumes: the Task 3 editor internals (`state.loupe`, `state.liveSpeed`, `state.tracerOn`, `xForSpeed`/`yForValue`, `_drawTracer`/`_drawLoupe` hooks, `Icons`).
- Behavior: fill in `_drawTracer` (live "you are here" + drop-line + at-rest hint, gated by `state.tracerOn`) and `_drawLoupe` (drawImage-from-self magnifier during drag); add an eye/eye-off toggle button to the control row.

- [ ] **Step 1: Add the tracer toggle button to the control row**

In `create()`, where `ctrlRow` is assembled (Task 3), add a tracer toggle next to the unit chip:

```js
        const tracerToggle = createElement('button', 'btn btn-xs btn-ghost', {});
        tracerToggle.innerHTML = Icons.render('eye', 14, 'inline-block');
        tracerToggle.addEventListener('click', () => {
            state.tracerOn = !state.tracerOn;
            tracerToggle.innerHTML = Icons.render(state.tracerOn ? 'eye' : 'eye-off', 14, 'inline-block');
            draw();
        });
```

and append it into the left side of `ctrlRow`:

```js
        const leftCtrls = createElement('div', 'flex items-center gap-1');
        leftCtrls.append(unitChip, tracerToggle);
        ctrlRow.innerHTML = '';
        ctrlRow.append(leftCtrls, tickEl);
```

- [ ] **Step 2: Implement `_drawTracer`**

Replace the `function _drawTracer() {}` stub with:

```js
        function _drawTracer() {
            if (!state.tracerOn) return;
            // At-rest: no live speed → dim marker at 0 + hint.
            if (state.liveSpeed == null || state.liveSpeed < 0) {
                const v0 = M.interpValue(state.points, 0);
                ctx.beginPath();
                ctx.arc(xForSpeed(0), yForValue(v0), 4, 0, Math.PI * 2);
                ctx.strokeStyle = 'rgba(122,217,122,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
                ctx.fillStyle = 'rgba(255,255,255,0.35)';
                ctx.font = '10px "Geist Mono", monospace';
                ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
                ctx.fillText('Live position appears while driving', AccelEqEditor.PAD.left + 6, H - AccelEqEditor.PAD.bottom - 4);
                return;
            }
            const s = Math.min(state.liveSpeed, M.SPEED_CEIL);
            const v = M.interpValue(state.points, s);
            const x = xForSpeed(s), y = yForValue(v);
            // drop-line to the speed axis
            ctx.strokeStyle = 'rgba(122,217,122,0.4)'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, H - AccelEqEditor.PAD.bottom); ctx.stroke();
            ctx.setLineDash([]);
            // glowing marker
            ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2);
            ctx.strokeStyle = '#7ad97a'; ctx.lineWidth = 2; ctx.stroke();
        }
```

- [ ] **Step 3: Implement `_drawLoupe` (drawImage-from-self)**

Replace the `function _drawLoupe() {}` stub with:

```js
        function _drawLoupe() {
            if (state.dragIndex < 0 || !state.loupe) return;
            const ZOOM = 2.2, R = 46;          // bubble radius (px)
            const src = R / ZOOM;              // source half-size sampled from canvas
            const fx = state.loupe.x, fy = state.loupe.y;
            // place bubble above the finger; flip below near the top
            let cx = fx, cy = fy - R - 28;
            if (cy - R < 0) cy = fy + R + 28;
            cx = Math.max(R, Math.min(W - R, cx));
            ctx.save();
            ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.closePath();
            ctx.fillStyle = '#0a0e15'; ctx.fill();
            ctx.clip();
            // blit a magnified region of the already-drawn canvas around the finger
            ctx.drawImage(canvas, fx - src, fy - src, src * 2, src * 2, cx - R, cy - R, R * 2, R * 2);
            ctx.restore();
            // bubble ring + value caption
            ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
            ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.5; ctx.stroke();
            const p = state.points[state.dragIndex];
            const dsp = M.speedToDisplay(p.speed, state.unit);
            ctx.fillStyle = '#ffffff'; ctx.font = '11px "Geist Mono", monospace';
            ctx.textAlign = 'center'; ctx.textBaseline = 'top';
            ctx.fillText(`${dsp.toFixed(0)} ${M.speedUnitLabel(state.unit)} → ${p.value.toFixed(2)}`, cx, cy + R + 3);
        }
```

Note: `_drawLoupe` runs last in `draw()` (after the curve/points), and it samples `canvas` itself — the magnified content is whatever was just drawn this frame around the finger. This is the cheap drawImage-from-self approach (no re-render of the curve).

- [ ] **Step 4: Build to verify lint + bundle**

Run: `cd /home/ricklan/op/dashy/web && bun run build`
Expected: "Build complete!", no lint errors.

- [ ] **Step 5: Manual smoke (if browser available) — non-blocking**

While dragging a point, a magnifier bubble appears offset from the finger showing the local curve + value; the eye toggle hides/shows the green tracer; offroad shows the dim marker at 0 with the hint.

- [ ] **Step 6: Commit**

```bash
git add web/src/js/pages/settings/accel_eq_editor.js
git commit -m "feat(accel-eq): editor loupe + live tracer toggle + at-rest hint"
```

---

### Task 5: Page — preset strip, Manage disclosure, unit default, copy

**Files:**
- Modify: `web/src/js/pages/settings/accel_eq_page.js`

**Interfaces:**
- Consumes: `AccelEqModel`, `AccelEqEditor.create({..., unit, onUnitChange})`, `Api` (`getParam`/`saveParam`), `Icons`, `createElement`, `setTimeout_tracked`, `showSelectSheet`, `window.sm`, `localStorage`.
- Produces: unchanged public shape — `window.AccelEqPage.render(container) -> { destroy() }`.

Behavior changes (replace the current `renderProfiles`/`renderPersonality` and related copy):
- **Preset strip** replaces the vertical list. Chips `★ <name> · … · +`. Tapping a chip unifies selection: `ctx.active = ctx.editingName = name`, POSTs active immediately, re-renders. The active/effective chip is lit. `+` duplicates the current profile (`M.addProfile(doc,{seedFrom: ctx.editingName})`) and selects it.
- When personality binding is on, the strip shows a small lock glyph and the lit chip follows `effectiveActive()`; tapping a chip still sets the **edit** target but does not change active (a short note says personality controls the active feel).
- **Manage disclosure** (default collapsed; a `Manage ▸` toggle) holds: Rename / Delete for the current edit target, the personality toggle, and (when on) three `showSelectSheet` pickers for Aggressive/Standard/Relaxed.
- **Units:** on load, read `IsMetric` (`Api.getParam('IsMetric')`); initial unit = `localStorage['dashy.accelEq.unit']` if set, else `IsMetric ? 'kmh' : 'mph'`. Pass `unit` + `onUnitChange` to the editor; `onUnitChange` writes `localStorage`.
- **Copy:** `Del`→removed (Delete lives in Manage), `+ New`→`+` (duplicates), add a `Saved` tick after a successful debounced save, drop the abbreviations.

- [ ] **Step 1: Add unit state + IsMetric load**

In `render()`'s `ctx` object, add:

```js
            unit: 'kmh',          // display unit; storage stays m/s
            manageOpen: false,
```

Add a helper near `refreshPersonality`:

```js
        const UNIT_KEY = 'dashy.accelEq.unit';
        async function loadUnit() {
            let pref = null;
            try { pref = localStorage.getItem(UNIT_KEY); } catch { /* ignore */ }
            if (pref === 'kmh' || pref === 'mph') { ctx.unit = pref; return; }
            try {
                const res = await Api.getParam('IsMetric');
                const v = res && res.value;
                const metric = v === true || v === 1 || v === '1' || v === 'true';
                ctx.unit = metric ? 'kmh' : 'mph';
            } catch { ctx.unit = 'kmh'; }
        }
        function persistUnit(u) {
            ctx.unit = u;
            try { localStorage.setItem(UNIT_KEY, u); } catch { /* ignore */ }
        }
```

In the initial load IIFE, call `await loadUnit();` alongside `await refreshPersonality();` (before `renderAll()`).

- [ ] **Step 2: Replace `renderProfiles` with the preset strip**

Replace the entire `renderProfiles` function with:

```js
        function renderProfiles() {
            profilesCard.innerHTML = '';
            const eff = effectiveActive();
            const personalityOn = ctx.doc.use_personality === true;

            const strip = createElement('div', 'flex flex-wrap items-center gap-2');
            ctx.doc.profiles.forEach((p) => {
                const isEff = p.name === eff;
                const isEdit = p.name === ctx.editingName;
                const chip = createElement('button',
                    'btn btn-sm hud-mono ' + (isEff ? 'btn-primary' : (isEdit ? 'btn-outline' : 'btn-ghost')),
                    { textContent: (isEff ? '★ ' : '') + p.name });
                chip.addEventListener('click', () => {
                    ctx.editingName = p.name;
                    if (!personalityOn) { ctx.active = p.name; saveActive(p.name); }
                    renderAll();
                });
                strip.appendChild(chip);
            });
            const addChip = createElement('button', 'btn btn-sm btn-ghost', { textContent: '+' });
            addChip.addEventListener('click', () => {
                const r = M.addProfile(ctx.doc, { seedFrom: ctx.editingName });
                ctx.doc = r.doc; ctx.editingName = r.name;
                scheduleProfilesSave(); renderAll();
            });
            strip.appendChild(addChip);
            profilesCard.appendChild(strip);

            if (personalityOn) {
                const lock = createElement('div', 'text-xs text-base-content/50 mt-2 flex items-center gap-1');
                lock.innerHTML = `${Icons.render('settings', 12, 'inline-block')} Personality controls the active feel (now: ${eff}).`;
                profilesCard.appendChild(lock);
            }
        }
```

- [ ] **Step 3: Replace `renderPersonality` with the Manage disclosure**

Replace the entire `renderPersonality` function with `renderManage` (and update `renderAll` to call it):

```js
        function renderManage() {
            personalityCard.innerHTML = '';
            const head = createElement('button', 'flex items-center gap-2 text-sm font-semibold w-full text-left');
            head.innerHTML = `${Icons.render('settings', 14, 'inline-block')} Manage ${ctx.manageOpen ? '▾' : '▸'}`;
            head.addEventListener('click', () => { ctx.manageOpen = !ctx.manageOpen; renderManage(); });
            personalityCard.appendChild(head);
            if (!ctx.manageOpen) return;

            const body = createElement('div', 'mt-3 flex flex-col gap-3');

            // Rename / Delete for the current edit target
            const row = createElement('div', 'flex items-center gap-2');
            row.appendChild(createElement('span', 'text-sm flex-1 hud-mono', { textContent: ctx.editingName }));
            const renBtn = createElement('button', 'btn btn-xs btn-ghost', { textContent: 'Rename' });
            renBtn.addEventListener('click', () => {
                const nn = window.prompt('Rename profile:', ctx.editingName);
                if (nn == null) return;
                const out = M.renameProfile(ctx.doc, ctx.editingName, nn);
                if (!out) { _flash('Name must be unique and non-empty'); return; }
                if (ctx.active === ctx.editingName) { ctx.active = nn; saveActive(nn); }
                ctx.editingName = nn; ctx.doc = out; scheduleProfilesSave(); renderAll();
            });
            const delBtn = createElement('button', 'btn btn-xs btn-ghost text-error', { textContent: 'Delete' });
            delBtn.addEventListener('click', () => {
                const name = ctx.editingName;
                const r = M.deleteProfile(ctx.doc, name);
                ctx.doc = r.doc;
                ctx.editingName = ctx.doc.profiles[0].name;
                if (ctx.active === name) { ctx.active = r.activeFallback; saveActive(r.activeFallback); }
                scheduleProfilesSave(); renderAll();
            });
            delBtn.classList.toggle('btn-disabled', ctx.doc.profiles.length <= 1);
            row.append(renBtn, delBtn);
            body.appendChild(row);

            // Personality binding
            const pRow = createElement('div', 'flex items-center justify-between');
            pRow.appendChild(createElement('span', 'text-sm', { textContent: 'Switch profile with personality' }));
            const toggle = createElement('input', 'toggle toggle-primary', { type: 'checkbox' });
            toggle.checked = ctx.doc.use_personality === true;
            toggle.addEventListener('change', () => {
                ctx.doc = { ...ctx.doc, use_personality: toggle.checked };
                scheduleProfilesSave(); renderAll();
            });
            pRow.appendChild(toggle);
            body.appendChild(pRow);

            if (ctx.doc.use_personality === true) {
                const map = ctx.doc.personality_map || {};
                [['0', 'Aggressive'], ['1', 'Standard'], ['2', 'Relaxed']].forEach(([key, label]) => {
                    const r = createElement('div', 'flex items-center justify-between gap-2');
                    r.appendChild(createElement('span', 'text-sm', { textContent: label }));
                    const trigger = createElement('button', 'btn btn-sm btn-ghost border border-base-content/10 min-w-28 justify-between');
                    const lbl = createElement('span', 'hud-mono', { textContent: map[key] || '—' });
                    trigger.append(lbl, createElement('span', 'text-base-content/50', { textContent: '▾' }));
                    trigger.addEventListener('click', () => {
                        showSelectSheet({
                            title: `${label} → profile`,
                            options: ctx.doc.profiles.map((p) => ({ value: p.name, label: p.name })),
                            currentValue: map[key] || '',
                            onSelect: (value) => {
                                ctx.doc.personality_map = { ...(ctx.doc.personality_map || {}), [key]: value };
                                scheduleProfilesSave(); renderManage(); renderProfiles();
                            },
                        });
                    });
                    r.appendChild(trigger);
                    body.appendChild(r);
                });
                body.appendChild(createElement('div', 'text-xs text-base-content/50',
                    { textContent: 'Personality also controls follow distance — binding makes the button a single "aggression" dial.' }));
            }
            personalityCard.appendChild(body);
        }
```

Update `renderAll`:

```js
        function renderAll() { renderProfiles(); renderEditor(); renderManage(); }
```

- [ ] **Step 4: Pass unit into the editor + add the `Saved` tick**

In `renderEditor`, update the `AccelEqEditor.create({...})` call to include the unit:

```js
            ctx.editor = AccelEqEditor.create({
                ceil,
                stock: M.stockCurve(ctx.tab),
                points,
                unit: ctx.unit,
                onUnitChange: (u) => { persistUnit(u); },
                onChange: (pts) => {
                    const prof2 = profile(ctx.editingName);
                    prof2[ctx.tab] = M.pointsToCurve(pts);
                    scheduleProfilesSave();
                },
            });
```

In `scheduleProfilesSave`, after a successful save, show a `Saved` tick — change the success branch:

```js
                try {
                    await Api.saveParam(M.PROFILES_KEY, M.serializeDoc(ctx.doc));
                    ctx.persisted = true;
                    _flash('Saved', 'text-success');
                } catch (e) {
```

And update `_flash` to accept an optional class:

```js
        function _flash(msg, cls) {
            if (!flashEl) { flashEl = createElement('div', 'text-xs mt-1'); root.appendChild(flashEl); }
            flashEl.className = `text-xs mt-1 ${cls || 'text-error'}`;
            flashEl.textContent = msg;
            setTimeout_tracked(() => { if (flashEl) flashEl.textContent = ''; }, cls ? 1200 : 3000);
        }
```

- [ ] **Step 5: Build to verify lint + bundle**

Run: `cd /home/ricklan/op/dashy/web && bun run build`
Expected: "Build complete!", no lint errors. `grep -c "AccelEqPage" dist/js/app.js` ≥ 1.

- [ ] **Step 6: Manual smoke (if browser available) — non-blocking**

Preset chips switch active+edit (star follows); `+` duplicates; Manage expands to Rename/Delete + personality toggle; the three personality pickers open the house bottom-sheet and persist; the unit chip default tracks `IsMetric`; a `Saved` tick appears after edits.

- [ ] **Step 7: Commit**

```bash
git add web/src/js/pages/settings/accel_eq_page.js
git commit -m "feat(accel-eq): preset strip + Manage disclosure + unit default + Saved tick"
```

---

### Task 6: Full test + build gate

**Files:** none (verification only)

- [ ] **Step 1: Model unit tests**

Run: `cd /home/ricklan/op/dashy/web && bun test`
Expected: all pass (35: prior 31 + 4 unit-helper).

- [ ] **Step 2: Production build**

Run: `cd /home/ricklan/op/dashy/web && bun run build`
Expected: "Build complete!"; no lint errors; `AccelEqEditor`, `AccelEqPage`, `eye-off` all present in `dist/js/app.js`.

- [ ] **Step 3: Grep for removed patterns (regression guard)**

Run: `grep -nE "window\.prompt|addPointAtLargestGap\(|'\\+ Point'|'− Point'" web/src/js/pages/settings/accel_eq_editor.js`
Expected: no matches (no prompt-based entry, no largest-gap add button, no +/− Point buttons in the editor).

- [ ] **Step 4: Commit (if any fixups were needed)**

```bash
git add -A
git commit -m "test(accel-eq): verify editor revision — tests + build + regression grep"
```

---

## Self-Review

**Spec coverage:**
- Direct-manip: grab-priority pixel radius, add-on-drag + ghost, no `+/−` buttons → Task 3 ✅
- Remove via stepper `Remove` (not drag-off-edge), disabled at 2 → Task 3 ✅
- Inline stepper exact entry, no `window.prompt` in editor → Task 3 ✅ (page Rename still uses prompt — acceptable; spec only banned prompt for point entry)
- Magnifier loupe (drawImage-from-self, drag-only, offset, value) → Task 4 ✅
- Graticule + occupied-zone hints → Task 3 ✅
- Live tracer + toggle (ephemeral, default on) + at-rest hint → Task 4 ✅
- Units: default from `IsMetric`, km/h↔mph chip, storage stays m/s, pref in localStorage not profile JSON → Task 1 (helpers) + Task 5 (default/persist) + Task 3 (labels/chip) ✅
- Preset strip = unified active+edit; personality-on shows override → Task 5 ✅
- Manage (rename/duplicate/delete + personality binding via `showSelectSheet`) → Task 5 ✅ (as a disclosure, per the flagged deviation)
- Copy: Delete/Duplicate, `Saved` tick, no abbreviations → Task 5 ✅
- No heat-fill / pinch-zoom / zoom strip / axis warp → none added ✅
- eye/eye-off icons → Task 2 ✅
- Tests: model helper tests; existing 31 green; build lints → Tasks 1, 6 ✅

**Placeholder scan:** none — every code step shows complete code or an exact removal/grep.

**Type consistency:** `AccelEqEditor.create({ceil, stock, points, onChange, unit, onUnitChange})` and api `{element,setPoints,getPoints,setCeil,setStockGhost,setLiveSpeed,setUnit,destroy}` consistent across Tasks 3/4/5. Model helpers `speedToDisplay/displayToSpeed/speedUnitLabel(unit)` with `unit ∈ {'kmh','mph'}` consistent across Tasks 1/3/5. `state.loupe`/`state.tracerOn`/`_drawTracer`/`_drawLoupe` defined in Task 3, filled in Task 4.

**Note:** Tasks 3→4 both edit `accel_eq_editor.js` and must apply in order (4 fills stubs left by 3). Task 5 depends on Task 3's editor `opts.unit`/`onUnitChange`.

## Execution Handoff

(See offer after saving.)
