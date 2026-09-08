# Acceleration EQ — Dashy Web UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the dashy web UI for the Acceleration EQ feature — an audio-EQ-style editor for the longitudinal max-accel and turn-limit curves, organized into named profiles the user can create, edit, switch (incl. onroad), and bind to the openpilot personality button — reading/writing two params over the existing dashy REST API.

**Architecture:** A pure-logic model module (`accel_eq_model.js`) owns all validation, point math, profile/document CRUD, and (de)serialization — fully unit-tested. A canvas widget (`accel_eq_editor.js`) renders one curve and handles drag/add/remove/numeric-entry/stock-ghost/live-marker, delegating all math to the model. A page controller (`accel_eq_page.js`) wires the profile list, two curve tabs, personality panel, and debounced persistence against the existing `Api`. It mounts as a new tab in the settings overlay. The server gets two keys allowlisted plus a JSON/STRING GET fix so the UI can read them back.

**Tech Stack:** Vanilla JS (IIFE global-object modules concatenated by esbuild), Canvas 2D, the existing `Api` client + `/api/ws` `dashyState` feed, `bun test` for unit tests, Python (aiohttp) for the server change.

## Global Constants

Copied verbatim from the dragonpilot planner plan (`~/dragonpilot/docs/superpowers/plans/2026-06-23-accel-eq-planner.md`) — the UI MUST mirror these exactly so saved data is never silently rejected by the planner:

- Param keys: `dp_lon_accel_profiles` (JSON), `dp_lon_accel_active` (STRING).
- `SCHEMA_VERSION = 1` — always write `"version": 1`.
- `SPEED_CEIL = 60.0` m/s, `MIN_GAP = 0.5` m/s, `MIN_PTS = 2`, `MAX_PTS = 8`.
- `MAX_ACCEL_CEIL = 2.0` m/s² (max-accel curve), `TURN_ACCEL_CEIL = 4.0` m/s² (turn curve).
- Stock seeds: `STOCK_MAX_BP = [0,10,25,40]`, `STOCK_MAX_V = [1.6,1.2,0.8,0.6]`; `STOCK_TURN_BP = [20,40]`, `STOCK_TURN_V = [1.7,3.2]`.
- Personality enum (int): `0` aggressive, `1` standard, `2` relaxed.
- `MS_TO_MPH = 2.237` — axis shows both m/s and mph; **storage is always m/s**.
- Validation that mirrors the planner (per curve): 2–8 points; speeds strictly ascending with ≥ `MIN_GAP` between adjacent; speeds clamped `[0, SPEED_CEIL]`; values clamped `[0, ceiling]`; all finite. Profile names non-empty and unique (case-sensitive).

## Decisions (resolved before planning)

- **Mount point:** a new **"ACCEL EQ" tab** in the settings overlay panel (beside Controls / Settings / Files). It is reachable onroad via the HUD settings button, which satisfies the "quick-switch usable onroad" requirement.
- **Testing:** pure-logic (model) is unit-tested with `bun test`; the canvas widget and page DOM are verified by build + browser (canvas interaction isn't unit-testable without heavy infra). All planner-mirroring rules live in the tested model, so the risky logic is guarded.
- **Server GET:** the two keys are read back as their **raw string**; the client `JSON.parse`s the profiles string (the design doc already says "if the server echoes a string, parse it").
- **Branch:** `accel-eq`, created off `slim` (the deployed/old UI — has the settings/param API + overlay tabs, none of the experimental luce-cluster viz). `serverd.py`/`dashyd.py` were synced to deployed dashy-v3 at branch creation, so Task 1 builds on the true deployed base. (`main` is far behind — pre-settings-mirror — so it is NOT a valid base.)
- **serverd source-of-truth:** the canonical Python lives in the dragonpilot repo at `dragonpilot/dashy/serverd.py` on `min-feat/dev/dashy-v3`. Task 1 is implemented here on the synced copy, then copied back to dragonpilot at integration (identical base → clean copy). NOTE: after the sync, `_CONTROL_PARAMS` is near line 278 and `_get_param_value` near 524 — find by content, not line number.
- **Live marker:** Stage 1 only (position from `vEgo`). Stage 2 (`accelLimitSource`) is deferred — it needs dragonpilot to add the field to `dashyState`.

## File Structure

- `serverd.py` — **modify**: allowlist both keys; add a raw-string GET path so JSON/STRING control params read back their value (not `get_bool`).
- `web/src/js/pages/settings/accel_eq_model.js` — **create**: pure logic (constants, validation, point math, doc CRUD, personality, serialize). `window.AccelEqModel`.
- `web/src/js/pages/settings/accel_eq_editor.js` — **create**: canvas curve editor widget. `window.AccelEqEditor`.
- `web/src/js/pages/settings/accel_eq_page.js` — **create**: page controller (profile list, tabs, personality panel, persistence). `window.AccelEqPage`.
- `web/src/js/pages/settings/overlay.js` — **modify**: add the 4th tab button + `_loadAccelEqTab()`.
- `web/esbuild.config.js` — **modify**: register the three new files in `appFiles` before `app.js`.
- `web/package.json` — **modify**: add `"test": "bun test"`.
- `web/test/accel_eq_model.test.js` — **create**: bun unit tests for the model.
- `web/test/helpers.js` — **create**: loads a window-global source file into an isolated `window` for testing.

---

### Task 1: Server — allowlist the params + JSON/STRING GET fix

**Files:**
- Modify: `serverd.py` (`_CONTROL_PARAMS` near line 276; `_get_param_value` near line 522)

**Interfaces:**
- Consumes: existing `_param_allowed`, `_save_param`, `MockParams`.
- Produces: `GET/POST /api/settings/params/dp_lon_accel_profiles` and `…/dp_lon_accel_active` accepted; GET returns the stored **string** value (not a bool).

- [ ] **Step 1: Add a failing smoke check**

The dashy repo has no pytest harness and `serverd.py` imports openpilot at module load, so use a direct function check with the in-file `MockParams`. Save as `scratch_accel_eq_check.py` at repo root (temporary; deleted in Step 5):

```python
import serverd
m = serverd.MockParams()
m.put("dp_lon_accel_profiles", '{"version":1,"profiles":[]}')
m.put("dp_lon_accel_active", "Sport")
assert serverd._param_allowed("dp_lon_accel_profiles"), "profiles not allowlisted"
assert serverd._param_allowed("dp_lon_accel_active"), "active not allowlisted"
assert serverd._get_param_value(m, "dp_lon_accel_profiles") == '{"version":1,"profiles":[]}', \
    f'got {serverd._get_param_value(m, "dp_lon_accel_profiles")!r}'
assert serverd._get_param_value(m, "dp_lon_accel_active") == "Sport"
assert not serverd._param_allowed("dp_not_real")
print("OK")
```

- [ ] **Step 2: Run to verify it fails**

Run: `cd /home/ricklan/op/dashy && python3 scratch_accel_eq_check.py`
Expected: `AssertionError: profiles not allowlisted` (keys not yet allowlisted).

- [ ] **Step 3: Allowlist the keys and add a raw-string read set**

In `serverd.py`, extend `_CONTROL_PARAMS` (the set near line 276) and add a sibling set right after it:

```python
_CONTROL_PARAMS = {
    'dp_dev_go_off_road',   # Controls tab: force-offroad toggle
    'DoReboot',             # Controls tab: reboot button
    'ExperimentalMode',     # Tesla HUD: tap set-speed circle to toggle
    'dp_lon_accel_profiles',  # Accel EQ: profile library (JSON), edited in web UI
    'dp_lon_accel_active',    # Accel EQ: active profile name (quick-switch)
}

# Control params whose value is a string/JSON, not a bool. The generic
# control-param GET path reads bools (get_bool); these must be read as
# their raw string so the web UI gets the actual value back. POST already
# stores them as strings via _save_param's default branch.
_RAW_STRING_PARAMS = {
    'dp_lon_accel_profiles',
    'dp_lon_accel_active',
}
```

- [ ] **Step 4: Read raw-string control params as their value**

In `serverd.py`, in `_get_param_value` (near line 522), add a branch before the `get_bool` control-param branch:

```python
def _get_param_value(params, key):
    """Get a single param value via its declared setting type, or as a
    bool for control-only params that have no SETTINGS entry."""
    setting = _PARAM_SETTINGS.get(key)
    if setting is not None:
        return _get_setting_value(params, setting)
    if key in _RAW_STRING_PARAMS:
        try:
            raw = params.get(key)
            if raw is None:
                return None
            return raw.decode('utf-8', errors='replace') if isinstance(raw, bytes) else str(raw)
        except Exception:
            return None
    if key in _CONTROL_PARAMS:
        try:
            return params.get_bool(key)
        except Exception:
            return False
    return None
```

- [ ] **Step 5: Run to verify it passes, then remove the scratch file**

Run: `cd /home/ricklan/op/dashy && python3 scratch_accel_eq_check.py`
Expected: `OK`.
Then: `rm scratch_accel_eq_check.py`

- [ ] **Step 6: Commit**

```bash
git add serverd.py
git commit -m "feat(accel-eq): allowlist profile params + read JSON/STRING control params"
```

---

### Task 2: Test harness + model constants & curve validation

**Files:**
- Create: `web/test/helpers.js`
- Create: `web/src/js/pages/settings/accel_eq_model.js`
- Create: `web/test/accel_eq_model.test.js`
- Modify: `web/package.json` (scripts)

**Interfaces:**
- Produces: `window.AccelEqModel` with constants (`STOCK_MAX_BP`, `STOCK_MAX_V`, `STOCK_TURN_BP`, `STOCK_TURN_V`, `SPEED_CEIL`, `MIN_GAP`, `MIN_PTS`, `MAX_PTS`, `MAX_ACCEL_CEIL`, `TURN_ACCEL_CEIL`, `SCHEMA_VERSION`, `MS_TO_MPH`, `PROFILES_KEY`, `ACTIVE_KEY`) and `validateCurve(curve, ceil) -> {bp, v} | null` (sorted+clamped, or null if unusable).

- [ ] **Step 1: Add the bun test script**

In `web/package.json`, add to `"scripts"` (keep existing entries):

```json
    "test": "bun test"
```

- [ ] **Step 2: Write the test loader helper**

`web/test/helpers.js`:

```js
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
```

- [ ] **Step 3: Write the failing validation tests**

`web/test/accel_eq_model.test.js`:

```js
import { test, expect } from "bun:test";
import { loadGlobalModule } from "./helpers.js";

const { AccelEqModel: M } = loadGlobalModule("src/js/pages/settings/accel_eq_model.js");

test("valid curve passes through sorted", () => {
  const r = M.validateCurve({ bp: [0, 10, 25, 40], v: [1.6, 1.2, 0.8, 0.6] }, M.MAX_ACCEL_CEIL);
  expect(r).toEqual({ bp: [0, 10, 25, 40], v: [1.6, 1.2, 0.8, 0.6] });
});

test("unsorted speeds are sorted together with their values", () => {
  const r = M.validateCurve({ bp: [40, 0, 10], v: [0.6, 1.6, 1.2] }, M.MAX_ACCEL_CEIL);
  expect(r).toEqual({ bp: [0, 10, 40], v: [1.6, 1.2, 0.6] });
});

test("values clamped to ceiling and floor", () => {
  const r = M.validateCurve({ bp: [0, 20], v: [99, -5] }, M.MAX_ACCEL_CEIL);
  expect(r.v).toEqual([M.MAX_ACCEL_CEIL, 0]);
});

test("speeds clamped to [0, SPEED_CEIL]", () => {
  const r = M.validateCurve({ bp: [-5, 999], v: [1.0, 0.5] }, M.MAX_ACCEL_CEIL);
  expect(r.bp).toEqual([0, M.SPEED_CEIL]);
});

test("too few / too many points rejected", () => {
  expect(M.validateCurve({ bp: [0], v: [1.6] }, M.MAX_ACCEL_CEIL)).toBeNull();
  const nine = Array.from({ length: 9 }, (_, i) => i);
  expect(M.validateCurve({ bp: nine, v: nine.map(() => 1) }, M.MAX_ACCEL_CEIL)).toBeNull();
});

test("mismatched lengths rejected", () => {
  expect(M.validateCurve({ bp: [0, 10], v: [1.6] }, M.MAX_ACCEL_CEIL)).toBeNull();
});

test("duplicate / too-close speeds rejected (min gap)", () => {
  expect(M.validateCurve({ bp: [10, 10], v: [1, 0.9] }, M.MAX_ACCEL_CEIL)).toBeNull();
  expect(M.validateCurve({ bp: [10, 10.2], v: [1, 0.9] }, M.MAX_ACCEL_CEIL)).toBeNull();
});

test("non-numeric / non-finite rejected", () => {
  expect(M.validateCurve({ bp: [0, "x"], v: [1.6, 1.2] }, M.MAX_ACCEL_CEIL)).toBeNull();
  expect(M.validateCurve({ bp: [0, Infinity], v: [1.6, 1.2] }, M.MAX_ACCEL_CEIL)).toBeNull();
});

test("null / non-object rejected", () => {
  expect(M.validateCurve(null, M.MAX_ACCEL_CEIL)).toBeNull();
  expect(M.validateCurve([1, 2], M.MAX_ACCEL_CEIL)).toBeNull();
});
```

- [ ] **Step 4: Run to verify failure**

Run: `cd /home/ricklan/op/dashy/web && bun test test/accel_eq_model.test.js`
Expected: FAIL — cannot read `validateCurve` of undefined (module file does not exist yet).

- [ ] **Step 5: Write the model file with constants + validateCurve**

`web/src/js/pages/settings/accel_eq_model.js`:

```js
// --- Acceleration EQ — pure model/logic (no DOM, no network) ---
// All planner-mirroring rules live here and are unit-tested. The editor
// widget and page controller delegate every numeric decision to this module.
const AccelEqModel = {
    PROFILES_KEY: 'dp_lon_accel_profiles',
    ACTIVE_KEY: 'dp_lon_accel_active',
    SCHEMA_VERSION: 1,

    SPEED_CEIL: 60.0,
    MIN_GAP: 0.5,
    MIN_PTS: 2,
    MAX_PTS: 8,
    MAX_ACCEL_CEIL: 2.0,
    TURN_ACCEL_CEIL: 4.0,
    MS_TO_MPH: 2.237,

    STOCK_MAX_BP: [0, 10, 25, 40],
    STOCK_MAX_V: [1.6, 1.2, 0.8, 0.6],
    STOCK_TURN_BP: [20, 40],
    STOCK_TURN_V: [1.7, 3.2],

    _isFiniteNum(x) {
        return typeof x === 'number' && Number.isFinite(x);
    },

    _clamp(x, lo, hi) {
        return Math.min(Math.max(x, lo), hi);
    },

    // Validate + normalize one curve {bp, v}. Returns a NEW sorted+clamped
    // {bp, v} or null if the curve is unusable. Mirrors the planner's
    // _validate_curve exactly: reject on bad shape / count / min-gap /
    // non-finite; clamp speeds to [0, SPEED_CEIL] and values to [0, ceil].
    validateCurve(curve, ceil) {
        if (!curve || typeof curve !== 'object' || Array.isArray(curve)) return null;
        const bp = curve.bp;
        const v = curve.v;
        if (!Array.isArray(bp) || !Array.isArray(v)) return null;
        if (bp.length !== v.length) return null;
        if (bp.length < this.MIN_PTS || bp.length > this.MAX_PTS) return null;

        const pairs = [];
        for (let i = 0; i < bp.length; i++) {
            if (!this._isFiniteNum(bp[i]) || !this._isFiniteNum(v[i])) return null;
            pairs.push([bp[i], v[i]]);
        }
        pairs.sort((a, b) => a[0] - b[0]);

        const outBp = [];
        const outV = [];
        for (const [b, a] of pairs) {
            const cb = this._clamp(b, 0, this.SPEED_CEIL);
            if (outBp.length && cb - outBp[outBp.length - 1] < this.MIN_GAP) return null;
            outBp.push(cb);
            outV.push(this._clamp(a, 0, ceil));
        }
        return { bp: outBp, v: outV };
    },
};

window.AccelEqModel = AccelEqModel;
```

- [ ] **Step 6: Run to verify pass**

Run: `cd /home/ricklan/op/dashy/web && bun test test/accel_eq_model.test.js`
Expected: all validation tests PASS.

- [ ] **Step 7: Commit**

```bash
git add web/package.json web/test/helpers.js web/src/js/pages/settings/accel_eq_model.js web/test/accel_eq_model.test.js
git commit -m "feat(accel-eq): model constants + curve validation with bun tests"
```

---

### Task 3: Model — point operations (drag clamp, add, remove, hit-test, unit map)

**Files:**
- Modify: `web/src/js/pages/settings/accel_eq_model.js`
- Modify: `web/test/accel_eq_model.test.js`

**Interfaces:**
- Produces, all on `AccelEqModel`:
  - `clampDragged(points, index, speed, value, ceil) -> {speed, value}` — clamps a dragged point against its neighbors (keeping `MIN_GAP`) and ranges. `points` is `[{speed, value}, ...]` sorted by speed.
  - `canAddPoint(points) -> boolean` — true if `< MAX_PTS` and the largest speed gap is `>= 2*MIN_GAP`.
  - `addPointAtLargestGap(points) -> {points, index} | null` — inserts a point at the largest gap's midpoint speed and the interpolated (on-the-line) value; returns the new array + the new point's index, or null if not allowed.
  - `addPointAtSpeed(points, speed, ceil) -> {points, index} | null` — inserts at a specific speed (snapped to respect `MIN_GAP`/range), value interpolated on the current line.
  - `removePoint(points, index) -> points | null` — removes; null if at `MIN_PTS`.
  - `interpValue(points, speed) -> number` — linear interpolation (matches `np.interp`, clamped to endpoints).
  - `msToMph(ms) -> number`.

- [ ] **Step 1: Add failing tests**

Append to `web/test/accel_eq_model.test.js`:

```js
const pts = (arr) => arr.map(([speed, value]) => ({ speed, value }));

test("clampDragged keeps min gap from left neighbor", () => {
  const p = pts([[0, 1.6], [10, 1.2], [25, 0.8]]);
  // drag middle point down toward the left neighbor (0) past the min gap
  const r = M.clampDragged(p, 1, 0.1, 1.0, M.MAX_ACCEL_CEIL);
  expect(r.speed).toBeCloseTo(0 + M.MIN_GAP, 6);
  expect(r.value).toBe(1.0);
});

test("clampDragged keeps min gap from right neighbor", () => {
  const p = pts([[0, 1.6], [10, 1.2], [25, 0.8]]);
  const r = M.clampDragged(p, 1, 99, 0.5, M.MAX_ACCEL_CEIL);
  expect(r.speed).toBeCloseTo(25 - M.MIN_GAP, 6);
});

test("clampDragged clamps value to ceiling and speed range for endpoints", () => {
  const p = pts([[0, 1.6], [40, 0.6]]);
  const left = M.clampDragged(p, 0, -10, 99, M.MAX_ACCEL_CEIL);
  expect(left.speed).toBe(0);
  expect(left.value).toBe(M.MAX_ACCEL_CEIL);
  const right = M.clampDragged(p, 1, 999, 1.0, M.MAX_ACCEL_CEIL);
  expect(right.speed).toBe(M.SPEED_CEIL);
});

test("interpValue is linear and clamps to endpoints", () => {
  const p = pts([[0, 2.0], [40, 1.0]]);
  expect(M.interpValue(p, 20)).toBeCloseTo(1.5, 6);
  expect(M.interpValue(p, -5)).toBe(2.0);
  expect(M.interpValue(p, 99)).toBe(1.0);
});

test("addPointAtLargestGap lands on the line and increments count", () => {
  const p = pts([[0, 2.0], [40, 1.0]]);
  const r = M.addPointAtLargestGap(p);
  expect(r.points.length).toBe(3);
  expect(r.points[r.index].speed).toBeCloseTo(20, 6);
  expect(r.points[r.index].value).toBeCloseTo(1.5, 6); // midpoint = on the line
});

test("canAddPoint false at MAX_PTS", () => {
  const eight = pts(Array.from({ length: 8 }, (_, i) => [i * 5, 1.0]));
  expect(M.canAddPoint(eight)).toBe(false);
  expect(M.addPointAtLargestGap(eight)).toBeNull();
});

test("addPointAtSpeed interpolates and respects min gap", () => {
  const p = pts([[0, 2.0], [40, 1.0]]);
  const r = M.addPointAtSpeed(p, 10, M.MAX_ACCEL_CEIL);
  expect(r.points[r.index].speed).toBeCloseTo(10, 6);
  expect(r.points[r.index].value).toBeCloseTo(1.75, 6);
  // too close to an existing point → rejected
  expect(M.addPointAtSpeed(p, 0.1, M.MAX_ACCEL_CEIL)).toBeNull();
});

test("removePoint removes, but not below MIN_PTS", () => {
  const p = pts([[0, 2.0], [20, 1.5], [40, 1.0]]);
  expect(M.removePoint(p, 1).length).toBe(2);
  expect(M.removePoint(pts([[0, 2.0], [40, 1.0]]), 0)).toBeNull();
});

test("msToMph", () => {
  expect(M.msToMph(10)).toBeCloseTo(22.37, 2);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `cd /home/ricklan/op/dashy/web && bun test test/accel_eq_model.test.js`
Expected: FAIL — `clampDragged` etc. undefined.

- [ ] **Step 3: Implement the point operations**

Add these methods to `AccelEqModel` (before the closing `}` / the `window.AccelEqModel =` line):

```js
    msToMph(ms) {
        return ms * this.MS_TO_MPH;
    },

    // Linear interpolation matching np.interp: clamps to endpoints outside range.
    interpValue(points, speed) {
        if (!points.length) return 0;
        if (speed <= points[0].speed) return points[0].value;
        const last = points[points.length - 1];
        if (speed >= last.speed) return last.value;
        for (let i = 0; i < points.length - 1; i++) {
            const a = points[i];
            const b = points[i + 1];
            if (speed >= a.speed && speed <= b.speed) {
                const t = (speed - a.speed) / (b.speed - a.speed);
                return a.value + t * (b.value - a.value);
            }
        }
        return last.value;
    },

    // Clamp a dragged point: speed stays between neighbors (keeping MIN_GAP)
    // and within [0, SPEED_CEIL]; value within [0, ceil].
    clampDragged(points, index, speed, value, ceil) {
        const leftBound = index > 0 ? points[index - 1].speed + this.MIN_GAP : 0;
        const rightBound = index < points.length - 1
            ? points[index + 1].speed - this.MIN_GAP
            : this.SPEED_CEIL;
        return {
            speed: this._clamp(speed, leftBound, rightBound),
            value: this._clamp(value, 0, ceil),
        };
    },

    canAddPoint(points) {
        if (points.length >= this.MAX_PTS) return false;
        return this._largestGap(points).size >= 2 * this.MIN_GAP;
    },

    _largestGap(points) {
        let best = { index: 0, size: -1 };
        for (let i = 0; i < points.length - 1; i++) {
            const size = points[i + 1].speed - points[i].speed;
            if (size > best.size) best = { index: i, size };
        }
        return best;
    },

    addPointAtLargestGap(points) {
        if (points.length >= this.MAX_PTS) return null;
        const gap = this._largestGap(points);
        if (gap.size < 2 * this.MIN_GAP) return null;
        const a = points[gap.index];
        const b = points[gap.index + 1];
        const speed = (a.speed + b.speed) / 2;
        const value = (a.value + b.value) / 2; // midpoint lies exactly on the line
        const out = points.slice();
        out.splice(gap.index + 1, 0, { speed, value });
        return { points: out, index: gap.index + 1 };
    },

    addPointAtSpeed(points, speed, ceil) {
        if (points.length >= this.MAX_PTS) return null;
        const s = this._clamp(speed, 0, this.SPEED_CEIL);
        // find insertion index (keep sorted)
        let idx = points.findIndex((p) => p.speed > s);
        if (idx === -1) idx = points.length;
        const leftOk = idx === 0 || s - points[idx - 1].speed >= this.MIN_GAP;
        const rightOk = idx === points.length || points[idx].speed - s >= this.MIN_GAP;
        if (!leftOk || !rightOk) return null;
        const value = this._clamp(this.interpValue(points, s), 0, ceil);
        const out = points.slice();
        out.splice(idx, 0, { speed: s, value });
        return { points: out, index: idx };
    },

    removePoint(points, index) {
        if (points.length <= this.MIN_PTS) return null;
        const out = points.slice();
        out.splice(index, 1);
        return out;
    },
```

- [ ] **Step 4: Run to verify pass**

Run: `cd /home/ricklan/op/dashy/web && bun test test/accel_eq_model.test.js`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/js/pages/settings/accel_eq_model.js web/test/accel_eq_model.test.js
git commit -m "feat(accel-eq): model point operations (drag/add/remove/interp)"
```

---

### Task 4: Model — document CRUD, active resolution, personality, serialize

**Files:**
- Modify: `web/src/js/pages/settings/accel_eq_model.js`
- Modify: `web/test/accel_eq_model.test.js`

**Interfaces:**
- Produces, all on `AccelEqModel`:
  - `curveToPoints(curve) -> [{speed, value}]` and `pointsToCurve(points) -> {bp, v}` — convert between stored `{bp, v}` and editor points.
  - `stockCurve(which) -> {bp, v}` — `which` is `'max'` or `'turn'`.
  - `seedDoc() -> doc` — a document with one "Stock" profile, `version: 1`, `use_personality: false`, empty `personality_map`.
  - `parseDoc(value) -> doc` — accepts an object OR JSON string OR null; returns a normalized doc, falling back to `seedDoc()` on anything unusable. Guarantees ≥1 profile and unique names.
  - `serializeDoc(doc) -> string` — JSON string with `version: SCHEMA_VERSION`, ready for POST.
  - `uniqueName(doc, base) -> string` — a name not present in the doc.
  - `resolveEffectiveName(doc, activeName, personality) -> string` — personality-mapped name if `use_personality` and mapped, else `activeName` (mirrors planner `_resolve_active_name`).
  - `addProfile(doc, {seedFrom}) -> {doc, name}`, `renameProfile(doc, oldName, newName) -> doc | null`, `deleteProfile(doc, name) -> {doc, activeFallback}` (never zero profiles; re-seeds Stock if last deleted).

- [ ] **Step 1: Add failing tests**

Append to `web/test/accel_eq_model.test.js`:

```js
test("curveToPoints / pointsToCurve round-trip", () => {
  const c = { bp: [0, 20, 40], v: [2.0, 1.5, 1.0] };
  const p = M.curveToPoints(c);
  expect(p).toEqual([{ speed: 0, value: 2.0 }, { speed: 20, value: 1.5 }, { speed: 40, value: 1.0 }]);
  expect(M.pointsToCurve(p)).toEqual(c);
});

test("seedDoc has one Stock profile and version 1", () => {
  const d = M.seedDoc();
  expect(d.version).toBe(M.SCHEMA_VERSION);
  expect(d.profiles.length).toBe(1);
  expect(d.profiles[0].name).toBe("Stock");
  expect(d.use_personality).toBe(false);
});

test("parseDoc tolerates JSON string and object, falls back when junk", () => {
  const obj = M.seedDoc();
  expect(M.parseDoc(JSON.stringify(obj)).profiles[0].name).toBe("Stock");
  expect(M.parseDoc(obj).profiles[0].name).toBe("Stock");
  expect(M.parseDoc(null).profiles.length).toBe(1);       // seeded
  expect(M.parseDoc("not json").profiles.length).toBe(1); // seeded
  expect(M.parseDoc({ profiles: [] }).profiles.length).toBe(1); // empty → seeded
});

test("serializeDoc always stamps version", () => {
  const s = M.serializeDoc({ profiles: [{ name: "X" }] });
  expect(JSON.parse(s).version).toBe(M.SCHEMA_VERSION);
});

test("uniqueName avoids collisions", () => {
  const d = { profiles: [{ name: "Profile 1" }, { name: "Profile 2" }] };
  expect(M.uniqueName(d, "Profile")).toBe("Profile 3");
});

test("resolveEffectiveName follows personality only when enabled+mapped", () => {
  const d = {
    use_personality: true,
    personality_map: { "0": "Sport", "1": "Stock", "2": "Eco" },
    profiles: [{ name: "Stock" }, { name: "Sport" }, { name: "Eco" }],
  };
  expect(M.resolveEffectiveName(d, "Manual", 0)).toBe("Sport");
  expect(M.resolveEffectiveName({ ...d, use_personality: false }, "Manual", 0)).toBe("Manual");
  expect(M.resolveEffectiveName({ ...d, personality_map: { "0": "Sport" } }, "Manual", 1)).toBe("Manual");
});

test("addProfile seeded from stock; deleteProfile never leaves zero", () => {
  let d = M.seedDoc();
  const added = M.addProfile(d, {});
  expect(added.doc.profiles.length).toBe(2);
  expect(added.name).not.toBe("Stock");
  // delete down to the last → re-seeds
  let d2 = { version: 1, use_personality: false, personality_map: {}, profiles: [{ name: "Only", max: M.stockCurve("max") }] };
  const del = M.deleteProfile(d2, "Only");
  expect(del.doc.profiles.length).toBe(1);
  expect(del.doc.profiles[0].name).toBe("Stock");
});

test("renameProfile rejects duplicate / empty names", () => {
  const d = { profiles: [{ name: "A" }, { name: "B" }] };
  expect(M.renameProfile(d, "A", "B")).toBeNull();
  expect(M.renameProfile(d, "A", "")).toBeNull();
  expect(M.renameProfile(d, "A", "C").profiles[0].name).toBe("C");
});
```

- [ ] **Step 2: Run to verify failure**

Run: `cd /home/ricklan/op/dashy/web && bun test test/accel_eq_model.test.js`
Expected: FAIL — `curveToPoints` etc. undefined.

- [ ] **Step 3: Implement the document operations**

Add these methods to `AccelEqModel`:

```js
    curveToPoints(curve) {
        if (!curve || !Array.isArray(curve.bp)) return [];
        return curve.bp.map((b, i) => ({ speed: b, value: curve.v[i] }));
    },

    pointsToCurve(points) {
        return { bp: points.map((p) => p.speed), v: points.map((p) => p.value) };
    },

    stockCurve(which) {
        return which === 'turn'
            ? { bp: this.STOCK_TURN_BP.slice(), v: this.STOCK_TURN_V.slice() }
            : { bp: this.STOCK_MAX_BP.slice(), v: this.STOCK_MAX_V.slice() };
    },

    seedDoc() {
        return {
            version: this.SCHEMA_VERSION,
            use_personality: false,
            personality_map: {},
            profiles: [{ name: 'Stock', max: this.stockCurve('max'), turn: this.stockCurve('turn') }],
        };
    },

    parseDoc(value) {
        let obj = value;
        if (typeof value === 'string') {
            try { obj = JSON.parse(value); } catch { return this.seedDoc(); }
        }
        if (!obj || typeof obj !== 'object' || !Array.isArray(obj.profiles)) return this.seedDoc();
        // keep only profiles with a non-empty unique name
        const seen = new Set();
        const profiles = [];
        for (const p of obj.profiles) {
            if (!p || typeof p !== 'object') continue;
            if (typeof p.name !== 'string' || !p.name) continue;
            if (seen.has(p.name)) continue;
            seen.add(p.name);
            profiles.push(p);
        }
        if (!profiles.length) return this.seedDoc();
        return {
            version: this.SCHEMA_VERSION,
            use_personality: obj.use_personality === true,
            personality_map: (obj.personality_map && typeof obj.personality_map === 'object') ? obj.personality_map : {},
            profiles,
        };
    },

    serializeDoc(doc) {
        return JSON.stringify({
            version: this.SCHEMA_VERSION,
            use_personality: doc.use_personality === true,
            personality_map: doc.personality_map || {},
            profiles: doc.profiles || [],
        });
    },

    uniqueName(doc, base) {
        const names = new Set((doc.profiles || []).map((p) => p.name));
        let n = 1;
        let candidate = `${base} ${n}`;
        while (names.has(candidate)) {
            n += 1;
            candidate = `${base} ${n}`;
        }
        return candidate;
    },

    resolveEffectiveName(doc, activeName, personality) {
        if (doc && doc.use_personality === true && doc.personality_map && typeof doc.personality_map === 'object') {
            const mapped = doc.personality_map[String(personality)];
            if (typeof mapped === 'string' && mapped) return mapped;
        }
        return activeName;
    },

    addProfile(doc, { seedFrom } = {}) {
        const name = this.uniqueName(doc, 'Profile');
        const src = seedFrom ? (doc.profiles.find((p) => p.name === seedFrom)) : null;
        const profile = src
            ? { name, max: JSON.parse(JSON.stringify(src.max || this.stockCurve('max'))),
                       turn: JSON.parse(JSON.stringify(src.turn || this.stockCurve('turn'))) }
            : { name, max: this.stockCurve('max'), turn: this.stockCurve('turn') };
        const out = { ...doc, profiles: doc.profiles.concat([profile]) };
        return { doc: out, name };
    },

    renameProfile(doc, oldName, newName) {
        if (typeof newName !== 'string' || !newName) return null;
        if (doc.profiles.some((p) => p.name === newName && p.name !== oldName)) return null;
        const profiles = doc.profiles.map((p) => (p.name === oldName ? { ...p, name: newName } : p));
        return { ...doc, profiles };
    },

    deleteProfile(doc, name) {
        let profiles = doc.profiles.filter((p) => p.name !== name);
        if (!profiles.length) {
            const seeded = this.seedDoc();
            return { doc: { ...doc, profiles: seeded.profiles }, activeFallback: 'Stock' };
        }
        return { doc: { ...doc, profiles }, activeFallback: profiles[0].name };
    },
```

- [ ] **Step 4: Run to verify pass**

Run: `cd /home/ricklan/op/dashy/web && bun test test/accel_eq_model.test.js`
Expected: all PASS.

- [ ] **Step 5: Commit**

```bash
git add web/src/js/pages/settings/accel_eq_model.js web/test/accel_eq_model.test.js
git commit -m "feat(accel-eq): model document CRUD, personality, serialize"
```

---

### Task 5: Canvas curve editor widget

**Files:**
- Create: `web/src/js/pages/settings/accel_eq_editor.js`
- Modify: `web/esbuild.config.js` (register `accel_eq_model.js` + `accel_eq_editor.js` in `appFiles`, before `app.js`)

**Interfaces:**
- Consumes: `AccelEqModel`, `createElement` (from `core/utils.js`).
- Produces: `window.AccelEqEditor` — a factory `AccelEqEditor.create(opts) -> { element, setPoints, getPoints, setCeil, setStockGhost, setLiveSpeed, destroy }`.
  - `opts = { ceil, stock, points, onChange }`. `onChange(points)` fires on point release / edit (NOT every drag frame).
  - `element` is a container (canvas + readout + buttons) to append into the page.

This task is verified by build + browser (canvas interaction). All math comes from the tested model.

- [ ] **Step 1: Write the editor widget**

`web/src/js/pages/settings/accel_eq_editor.js`:

```js
// --- Acceleration EQ — canvas curve editor widget ---
// Renders one curve (speed → limit) with draggable points, add/remove,
// reset, numeric entry, a faint stock "ghost" reference, and a live
// "you are here" marker. All numeric rules come from AccelEqModel.
const AccelEqEditor = {
    PAD: { left: 44, right: 16, top: 16, bottom: 34 },
    HIT_RADIUS: 18,

    create(opts) {
        const M = window.AccelEqModel;
        const state = {
            ceil: opts.ceil,
            stock: opts.stock ? M.curveToPoints(opts.stock) : null,
            points: (opts.points || []).map((p) => ({ ...p })),
            onChange: opts.onChange || (() => {}),
            liveSpeed: null,
            dragIndex: -1,
            selIndex: -1,
        };

        const wrap = createElement('div', 'accel-eq-editor');
        const canvas = createElement('canvas', 'w-full rounded-lg bg-base-300/40 touch-none', {
            // backing store set in _resize; CSS controls display size
        });
        wrap.appendChild(canvas);

        // Readout + controls row
        const bar = createElement('div', 'flex items-center justify-between gap-2 mt-2');
        const readout = createElement('div', 'text-sm hud-mono text-base-content/70', { textContent: '' });
        const btns = createElement('div', 'flex gap-1');
        const addBtn = createElement('button', 'btn btn-xs btn-ghost', { textContent: '+ Point' });
        const delBtn = createElement('button', 'btn btn-xs btn-ghost', { textContent: '− Point' });
        const resetBtn = createElement('button', 'btn btn-xs btn-ghost', { textContent: 'Reset' });
        btns.append(addBtn, delBtn, resetBtn);
        bar.append(readout, btns);
        wrap.appendChild(bar);

        const ctx = canvas.getContext('2d');
        let W = 300, H = 180;

        function xForSpeed(s) {
            return AccelEqEditor.PAD.left + (s / M.SPEED_CEIL) * (W - AccelEqEditor.PAD.left - AccelEqEditor.PAD.right);
        }
        function yForValue(v) {
            const h = H - AccelEqEditor.PAD.top - AccelEqEditor.PAD.bottom;
            return AccelEqEditor.PAD.top + (1 - v / state.ceil) * h;
        }
        function speedForX(x) {
            return ((x - AccelEqEditor.PAD.left) / (W - AccelEqEditor.PAD.left - AccelEqEditor.PAD.right)) * M.SPEED_CEIL;
        }
        function valueForY(y) {
            const h = H - AccelEqEditor.PAD.top - AccelEqEditor.PAD.bottom;
            return (1 - (y - AccelEqEditor.PAD.top) / h) * state.ceil;
        }

        function draw() {
            ctx.clearRect(0, 0, W, H);
            // axes
            ctx.strokeStyle = 'rgba(255,255,255,0.15)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(AccelEqEditor.PAD.left, AccelEqEditor.PAD.top);
            ctx.lineTo(AccelEqEditor.PAD.left, H - AccelEqEditor.PAD.bottom);
            ctx.lineTo(W - AccelEqEditor.PAD.right, H - AccelEqEditor.PAD.bottom);
            ctx.stroke();

            // x grid labels: m/s (and mph)
            ctx.fillStyle = 'rgba(255,255,255,0.4)';
            ctx.font = '10px "Geist Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            for (let s = 0; s <= M.SPEED_CEIL; s += 20) {
                const x = xForSpeed(s);
                ctx.fillText(`${s}`, x, H - AccelEqEditor.PAD.bottom + 4);
                ctx.fillText(`${Math.round(M.msToMph(s))}mph`, x, H - AccelEqEditor.PAD.bottom + 16);
            }
            // y labels
            ctx.textAlign = 'right';
            ctx.textBaseline = 'middle';
            for (let i = 0; i <= 2; i++) {
                const v = (state.ceil * i) / 2;
                ctx.fillText(v.toFixed(1), AccelEqEditor.PAD.left - 6, yForValue(v));
            }

            // stock ghost
            if (state.stock) {
                ctx.strokeStyle = 'rgba(255,255,255,0.18)';
                ctx.setLineDash([4, 4]);
                ctx.lineWidth = 1.5;
                _polyline(state.stock);
                ctx.setLineDash([]);
            }

            // active curve
            ctx.strokeStyle = '#4dd0e1';
            ctx.lineWidth = 2;
            _polyline(state.points);

            // points
            for (let i = 0; i < state.points.length; i++) {
                const p = state.points[i];
                ctx.beginPath();
                ctx.arc(xForSpeed(p.speed), yForValue(p.value), i === state.selIndex ? 6 : 4.5, 0, Math.PI * 2);
                ctx.fillStyle = i === state.selIndex ? '#ffffff' : '#4dd0e1';
                ctx.fill();
            }

            // live "you are here" marker (Stage 1: position only)
            if (state.liveSpeed != null && state.liveSpeed >= 0) {
                const s = Math.min(state.liveSpeed, M.SPEED_CEIL);
                const v = M.interpValue(state.points, s);
                ctx.beginPath();
                ctx.arc(xForSpeed(s), yForValue(v), 5, 0, Math.PI * 2);
                ctx.strokeStyle = '#7ad97a';
                ctx.lineWidth = 2;
                ctx.stroke();
            }
            _syncButtons();
        }

        function _polyline(points) {
            ctx.beginPath();
            for (let i = 0; i < points.length; i++) {
                const x = xForSpeed(points[i].speed);
                const y = yForValue(points[i].value);
                if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            }
            ctx.stroke();
        }

        function _syncButtons() {
            addBtn.classList.toggle('btn-disabled', !M.canAddPoint(state.points));
            delBtn.classList.toggle('btn-disabled', state.points.length <= M.MIN_PTS || state.selIndex < 0);
        }

        function _readout(i) {
            if (i < 0) { readout.textContent = ''; return; }
            const p = state.points[i];
            readout.textContent = `${p.speed.toFixed(1)} m/s (${Math.round(M.msToMph(p.speed))} mph)  →  ${p.value.toFixed(2)} m/s²`;
        }

        function _evtPos(e) {
            const r = canvas.getBoundingClientRect();
            const cx = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
            const cy = (e.touches ? e.touches[0].clientY : e.clientY) - r.top;
            return { x: cx * (W / r.width), y: cy * (H / r.height) };
        }

        function _hit(pos) {
            for (let i = 0; i < state.points.length; i++) {
                const dx = xForSpeed(state.points[i].speed) - pos.x;
                const dy = yForValue(state.points[i].value) - pos.y;
                if (dx * dx + dy * dy <= AccelEqEditor.HIT_RADIUS * AccelEqEditor.HIT_RADIUS) return i;
            }
            return -1;
        }

        function onDown(e) {
            const pos = _evtPos(e);
            const i = _hit(pos);
            if (i >= 0) {
                state.dragIndex = i;
                state.selIndex = i;
                _readout(i);
                draw();
                e.preventDefault();
            }
        }
        function onMove(e) {
            if (state.dragIndex < 0) return;
            const pos = _evtPos(e);
            const c = M.clampDragged(state.points, state.dragIndex, speedForX(pos.x), valueForY(pos.y), state.ceil);
            state.points[state.dragIndex] = { speed: c.speed, value: c.value };
            _readout(state.dragIndex);
            draw();
            e.preventDefault();
        }
        function onUp() {
            if (state.dragIndex >= 0) {
                state.dragIndex = -1;
                state.onChange(getPoints()); // save on release, not every frame
            }
        }

        // double-click / long-press to add at location
        let pressTimer = null;
        function onDblClick(e) {
            const pos = _evtPos(e);
            const r = M.addPointAtSpeed(state.points, speedForX(pos.x), state.ceil);
            if (r) { state.points = r.points; state.selIndex = r.index; state.onChange(getPoints()); draw(); }
        }
        function onTouchStartTimer(e) {
            const pos = _evtPos(e);
            pressTimer = setTimeout(() => {
                const r = M.addPointAtSpeed(state.points, speedForX(pos.x), state.ceil);
                if (r) { state.points = r.points; state.selIndex = r.index; state.onChange(getPoints()); draw(); }
            }, 500);
        }
        function clearPressTimer() { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } }

        // numeric entry: click a selected point's readout to type exact values
        readout.addEventListener('click', () => {
            if (state.selIndex < 0) return;
            const p = state.points[state.selIndex];
            const sRaw = window.prompt('Speed (m/s):', p.speed.toFixed(1));
            if (sRaw == null) return;
            const vRaw = window.prompt('Limit (m/s²):', p.value.toFixed(2));
            if (vRaw == null) return;
            const s = parseFloat(sRaw);
            const v = parseFloat(vRaw);
            if (!Number.isFinite(s) || !Number.isFinite(v)) return;
            const c = M.clampDragged(state.points, state.selIndex, s, v, state.ceil);
            state.points[state.selIndex] = { speed: c.speed, value: c.value };
            state.onChange(getPoints());
            draw();
        });

        addBtn.addEventListener('click', () => {
            const r = M.addPointAtLargestGap(state.points);
            if (r) { state.points = r.points; state.selIndex = r.index; state.onChange(getPoints()); draw(); }
        });
        delBtn.addEventListener('click', () => {
            if (state.selIndex < 0) return;
            const out = M.removePoint(state.points, state.selIndex);
            if (out) { state.points = out; state.selIndex = -1; readout.textContent = ''; state.onChange(getPoints()); draw(); }
        });
        resetBtn.addEventListener('click', () => {
            if (!state.stock) return;
            state.points = state.stock.map((p) => ({ ...p }));
            state.selIndex = -1; readout.textContent = '';
            state.onChange(getPoints());
            draw();
        });

        canvas.addEventListener('mousedown', onDown);
        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
        canvas.addEventListener('dblclick', onDblClick);
        canvas.addEventListener('touchstart', (e) => { onDown(e); onTouchStartTimer(e); }, { passive: false });
        canvas.addEventListener('touchmove', (e) => { clearPressTimer(); onMove(e); }, { passive: false });
        canvas.addEventListener('touchend', () => { clearPressTimer(); onUp(); });

        function resize() {
            const r = canvas.getBoundingClientRect();
            W = Math.max(280, Math.round(r.width));
            H = 190;
            canvas.width = W;
            canvas.height = H;
            canvas.style.height = `${H}px`;
            draw();
        }

        function getPoints() { return state.points.map((p) => ({ ...p })); }

        const api = {
            element: wrap,
            setPoints(points) { state.points = points.map((p) => ({ ...p })); state.selIndex = -1; draw(); },
            getPoints,
            setCeil(c) { state.ceil = c; draw(); },
            setStockGhost(curve) { state.stock = curve ? M.curveToPoints(curve) : null; draw(); },
            setLiveSpeed(s) { state.liveSpeed = s; draw(); },
            destroy() {
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
            },
        };

        // initial paint after layout
        setTimeout_tracked(resize, 0);
        window.addEventListener('resize', resize);
        return api;
    },
};

window.AccelEqEditor = AccelEqEditor;
```

- [ ] **Step 2: Register the new modules in the esbuild app bundle**

In `web/esbuild.config.js`, in the `appFiles` array, add these two entries immediately before the `// Main app (wires everything together)` / `'src/js/app.js'` line (the model must load before the editor, both before app.js):

```js
  // Acceleration EQ (model loads before widgets that use it)
  'src/js/pages/settings/accel_eq_model.js',
  'src/js/pages/settings/accel_eq_editor.js',
  'src/js/pages/settings/accel_eq_page.js',
```

(`accel_eq_page.js` is created in Task 6; esbuild's loop skips files that don't exist yet via its `fs.existsSync` guard, so adding all three now is safe.)

- [ ] **Step 3: Build to verify it lints + bundles**

Run: `cd /home/ricklan/op/dashy/web && bun run build`
Expected: "Linting app bundle..." passes, "Build complete!" — no `no-undef` errors for `AccelEqModel`/`AccelEqEditor`/`createElement`/`setTimeout_tracked`.

- [ ] **Step 4: Commit**

```bash
git add web/src/js/pages/settings/accel_eq_editor.js web/esbuild.config.js
git commit -m "feat(accel-eq): canvas curve editor widget"
```

---

### Task 6: Page controller — profile list, tabs, personality, persistence

**Files:**
- Create: `web/src/js/pages/settings/accel_eq_page.js`

**Interfaces:**
- Consumes: `AccelEqModel`, `AccelEqEditor`, `Api` (`getParam`, `saveParam`), `createElement`, `setTimeout_tracked`, `window.sm` (live `carState.vEgo` + engaged state for the marker), and the `LongitudinalPersonality` param (polled for the effective-active display — personality is NOT in the websocket feed).
- Produces: `window.AccelEqPage` — `AccelEqPage.render(container)` builds the full UI into `container` and starts a live-speed ticker; returns a teardown handle `{ destroy() }`.

This task is verified by build + browser. Persistence uses the contract: profiles saved debounced (~400 ms) as a JSON string; active saved immediately.

- [ ] **Step 1: Write the page controller**

`web/src/js/pages/settings/accel_eq_page.js`:

```js
// --- Acceleration EQ — page controller ---
// Profile list + quick-switch, two curve tabs (max / turn), personality
// binding panel, and persistence against the two params. Pure display +
// param IO; all driving logic is on-device (planner).
const AccelEqPage = {
    SAVE_DEBOUNCE_MS: 400,

    render(container) {
        const M = window.AccelEqModel;
        const ctx = {
            doc: M.seedDoc(),
            active: 'Stock',
            editingName: 'Stock',
            tab: 'max',           // 'max' | 'turn'
            editor: null,
            saveTimer: null,
            liveTimer: null,
            personality: 1,       // cached LongitudinalPersonality (standard default)
            personalityTick: 0,   // counter to throttle personality polling
            persisted: false,     // whether profiles were ever POSTed
        };

        container.innerHTML = '';
        const root = createElement('div', 'w-full');
        container.appendChild(root);

        // header
        const header = createElement('div', 'hud-section-title mb-3 flex items-center gap-1.5 px-1');
        header.innerHTML = `${Icons.render('sliders', 14, 'inline-block')} ACCELERATION EQ`;
        root.appendChild(header);

        const profilesCard = createElement('div', 'card bg-base-200 p-3 mb-3');
        root.appendChild(profilesCard);

        const editorCard = createElement('div', 'card bg-base-200 p-3 mb-3');
        root.appendChild(editorCard);

        const personalityCard = createElement('div', 'card bg-base-200 p-3');
        root.appendChild(personalityCard);

        // Personality is NOT in the dashyState websocket feed — it lives in
        // the `LongitudinalPersonality` INT param (allowlisted via the
        // toggles mirror). We cache it, fetch on load, and refresh it on a
        // low-frequency poll so the effective-active ★ tracks the button.
        function currentPersonality() {
            return Number.isFinite(ctx.personality) ? ctx.personality : 1;
        }
        async function refreshPersonality() {
            try {
                const res = await Api.getParam('LongitudinalPersonality');
                const v = res && res.value;
                const n = typeof v === 'string' ? parseInt(v, 10) : v;
                if (Number.isFinite(n) && n !== ctx.personality) {
                    ctx.personality = n;
                    if (ctx.doc.use_personality === true) renderProfiles();
                }
            } catch { /* param may be unavailable; keep last/default */ }
        }

        function effectiveActive() {
            return M.resolveEffectiveName(ctx.doc, ctx.active, currentPersonality());
        }

        function profile(name) {
            return ctx.doc.profiles.find((p) => p.name === name) || ctx.doc.profiles[0];
        }

        // ---- persistence ----
        function scheduleProfilesSave() {
            if (ctx.saveTimer) clearTimeout(ctx.saveTimer);
            ctx.saveTimer = setTimeout_tracked(async () => {
                ctx.saveTimer = null;
                try {
                    await Api.saveParam(M.PROFILES_KEY, M.serializeDoc(ctx.doc));
                    ctx.persisted = true;
                } catch (e) {
                    console.error('[AccelEq] profiles save failed:', e);
                    _flash('Save failed — retry');
                }
            }, AccelEqPage.SAVE_DEBOUNCE_MS);
        }
        async function saveActive(name) {
            try { await Api.saveParam(M.ACTIVE_KEY, name); }
            catch (e) { console.error('[AccelEq] active save failed:', e); _flash('Switch failed — retry'); }
        }

        let flashEl = null;
        function _flash(msg) {
            if (!flashEl) { flashEl = createElement('div', 'text-xs text-error mt-1'); root.appendChild(flashEl); }
            flashEl.textContent = msg;
            setTimeout_tracked(() => { if (flashEl) flashEl.textContent = ''; }, 3000);
        }

        // ---- renderers ----
        function renderProfiles() {
            profilesCard.innerHTML = '';
            const top = createElement('div', 'flex items-center justify-between mb-2');
            top.appendChild(createElement('div', 'text-sm font-semibold', { textContent: 'Profiles' }));
            const newBtn = createElement('button', 'btn btn-xs btn-primary', { textContent: '+ New' });
            newBtn.addEventListener('click', () => {
                const r = M.addProfile(ctx.doc, { seedFrom: ctx.editingName });
                ctx.doc = r.doc; ctx.editingName = r.name;
                scheduleProfilesSave(); renderAll();
            });
            top.appendChild(newBtn);
            profilesCard.appendChild(top);

            const eff = effectiveActive();
            const personalityOn = ctx.doc.use_personality === true;
            ctx.doc.profiles.forEach((p) => {
                const row = createElement('div', 'flex items-center justify-between gap-2 py-1.5 border-b border-base-content/5');
                const left = createElement('button', 'flex items-center gap-2 flex-1 text-left');
                const isEff = p.name === eff;
                const star = createElement('span', isEff ? 'text-primary' : 'text-base-content/30',
                    { textContent: isEff ? '★' : '☆' });
                const nameEl = createElement('span',
                    'hud-mono ' + (p.name === ctx.editingName ? 'text-primary font-semibold' : ''),
                    { textContent: p.name });
                left.append(star, nameEl);
                left.addEventListener('click', () => { ctx.editingName = p.name; renderAll(); });

                const actions = createElement('div', 'flex gap-1');
                const useBtn = createElement('button', 'btn btn-xs ' + (isEff ? 'btn-primary' : 'btn-ghost'),
                    { textContent: 'Use' });
                useBtn.classList.toggle('btn-disabled', personalityOn);
                useBtn.addEventListener('click', () => { ctx.active = p.name; saveActive(p.name); renderAll(); });
                const renBtn = createElement('button', 'btn btn-xs btn-ghost', { textContent: 'Rename' });
                renBtn.addEventListener('click', () => {
                    const nn = window.prompt('Rename profile:', p.name);
                    if (nn == null) return;
                    const out = M.renameProfile(ctx.doc, p.name, nn);
                    if (!out) { _flash('Name must be unique and non-empty'); return; }
                    if (ctx.editingName === p.name) ctx.editingName = nn;
                    if (ctx.active === p.name) { ctx.active = nn; saveActive(nn); }
                    ctx.doc = out; scheduleProfilesSave(); renderAll();
                });
                const delBtn = createElement('button', 'btn btn-xs btn-ghost text-error', { textContent: 'Del' });
                delBtn.addEventListener('click', () => {
                    const r = M.deleteProfile(ctx.doc, p.name);
                    ctx.doc = r.doc;
                    if (ctx.editingName === p.name) ctx.editingName = ctx.doc.profiles[0].name;
                    if (ctx.active === p.name) { ctx.active = r.activeFallback; saveActive(r.activeFallback); }
                    scheduleProfilesSave(); renderAll();
                });
                actions.append(useBtn, renBtn, delBtn);
                row.append(left, actions);
                profilesCard.appendChild(row);
            });

            if (personalityOn) {
                profilesCard.appendChild(createElement('div', 'text-xs text-base-content/50 mt-2',
                    { textContent: `Personality binding is on — the personality button selects the profile (now: ${eff}). Manual "Use" is disabled.` }));
            }
        }

        function renderEditor() {
            editorCard.innerHTML = '';
            // tabs
            const tabs = createElement('div', 'join mb-2');
            ['max', 'turn'].forEach((which) => {
                const b = createElement('button',
                    'btn btn-sm join-item ' + (ctx.tab === which ? 'btn-primary' : 'btn-ghost'),
                    { textContent: which === 'max' ? 'Max accel' : 'Turn limit' });
                b.addEventListener('click', () => { ctx.tab = which; renderEditor(); });
                tabs.appendChild(b);
            });
            editorCard.appendChild(tabs);
            editorCard.appendChild(createElement('div', 'text-xs text-base-content/50 mb-2',
                { textContent: `Editing: ${ctx.editingName}` }));

            const ceil = ctx.tab === 'turn' ? M.TURN_ACCEL_CEIL : M.MAX_ACCEL_CEIL;
            const prof = profile(ctx.editingName);
            const stored = prof[ctx.tab] || M.stockCurve(ctx.tab);
            const points = M.curveToPoints(M.validateCurve(stored, ceil) || M.stockCurve(ctx.tab));

            ctx.editor = AccelEqEditor.create({
                ceil,
                stock: M.stockCurve(ctx.tab),
                points,
                onChange: (pts) => {
                    const prof2 = profile(ctx.editingName);
                    prof2[ctx.tab] = M.pointsToCurve(pts);
                    scheduleProfilesSave();
                },
            });
            editorCard.appendChild(ctx.editor.element);
        }

        function renderPersonality() {
            personalityCard.innerHTML = '';
            const row = createElement('div', 'flex items-center justify-between');
            row.appendChild(createElement('span', 'text-sm font-medium',
                { textContent: 'Switch profile with personality' }));
            const toggle = createElement('input', 'toggle toggle-primary', { type: 'checkbox' });
            toggle.checked = ctx.doc.use_personality === true;
            toggle.addEventListener('change', () => {
                ctx.doc = { ...ctx.doc, use_personality: toggle.checked };
                scheduleProfilesSave(); renderAll();
            });
            row.appendChild(toggle);
            personalityCard.appendChild(row);

            if (ctx.doc.use_personality === true) {
                const labels = [['0', 'Aggressive'], ['1', 'Standard'], ['2', 'Relaxed']];
                const map = ctx.doc.personality_map || {};
                labels.forEach(([key, label]) => {
                    const r = createElement('div', 'flex items-center justify-between gap-2 mt-2');
                    r.appendChild(createElement('span', 'text-sm', { textContent: label }));
                    const sel = createElement('select', 'select select-sm select-bordered');
                    ctx.doc.profiles.forEach((p) => {
                        const o = createElement('option', '', { value: p.name, textContent: p.name });
                        if (map[key] === p.name) o.selected = true;
                        sel.appendChild(o);
                    });
                    sel.addEventListener('change', () => {
                        ctx.doc.personality_map = { ...(ctx.doc.personality_map || {}), [key]: sel.value };
                        scheduleProfilesSave(); renderProfiles();
                    });
                    r.appendChild(sel);
                    personalityCard.appendChild(r);
                });
                personalityCard.appendChild(createElement('div', 'text-xs text-base-content/50 mt-2',
                    { textContent: 'Personality also controls follow distance — binding makes the button a single "aggression" dial.' }));
            }
        }

        function renderAll() { renderProfiles(); renderEditor(); renderPersonality(); }

        // ---- live speed ticker (Stage 1 marker) ----
        function startLiveTicker() {
            ctx.liveTimer = setInterval(() => {
                if (!ctx.editor) return;
                const cs = window.sm && window.sm.carState;
                const engaged = window.sm && window.sm.selfdriveState && window.sm.selfdriveState.enabled;
                ctx.editor.setLiveSpeed(engaged && cs && Number.isFinite(cs.vEgo) ? cs.vEgo : null);
                // poll personality ~every 2s (8 × 250ms) for the effective-active ★
                ctx.personalityTick = (ctx.personalityTick + 1) % 8;
                if (ctx.personalityTick === 0) refreshPersonality();
            }, 250);
        }

        // ---- initial load ----
        (async () => {
            try {
                const [profRes, actRes] = await Promise.all([
                    Api.getParam(M.PROFILES_KEY),
                    Api.getParam(M.ACTIVE_KEY),
                ]);
                const raw = profRes && profRes.value;
                if (raw && raw !== 'false') {
                    ctx.doc = M.parseDoc(raw);
                    ctx.persisted = true;
                }
                const act = actRes && actRes.value;
                ctx.active = (typeof act === 'string' && act && act !== 'false') ? act : ctx.doc.profiles[0].name;
                ctx.editingName = ctx.doc.profiles[0].name;
            } catch (e) {
                console.warn('[AccelEq] load failed, using seed:', e);
            }
            await refreshPersonality();
            renderAll();
            startLiveTicker();
        })();

        return {
            destroy() {
                if (ctx.saveTimer) clearTimeout(ctx.saveTimer);
                if (ctx.liveTimer) clearInterval(ctx.liveTimer);
                if (ctx.editor) ctx.editor.destroy();
            },
        };
    },
};

window.AccelEqPage = AccelEqPage;
```

- [ ] **Step 2: Build to verify lint + bundle**

Run: `cd /home/ricklan/op/dashy/web && bun run build`
Expected: app bundle lints (uses `Icons`, `Api`, `createElement`, `setTimeout_tracked`, `window.sm` — all defined globals) and builds. If lint flags `setInterval`/`clearInterval`/`clearTimeout`, confirm they're in the esbuild lint `globals` list; they are standard browser globals already allowed.

- [ ] **Step 3: Commit**

```bash
git add web/src/js/pages/settings/accel_eq_page.js
git commit -m "feat(accel-eq): page controller (profiles, tabs, personality, persistence)"
```

---

### Task 7: Mount the page as a settings-overlay tab

**Files:**
- Modify: `web/src/js/pages/settings/overlay.js` (tab buttons header ~line 111-115; `_loadTabContent` switch ~line 203; add `_loadAccelEqTab`)

**Interfaces:**
- Consumes: `AccelEqPage.render(container)`.
- Produces: a new "ACCEL EQ" tab in the panel overlay; selecting it mounts the page.

- [ ] **Step 1: Add the tab button**

In `web/src/js/pages/settings/overlay.js`, in the header template (the `join` block with the three `panel-tab-btn` buttons), add a fourth button after the Files button:

```html
                <button class="panel-tab-btn join-item btn btn-sm flex-1 hud-mono uppercase ${this._currentTab === 'accel' ? 'hud-tab-active' : 'btn-ghost'}" data-tab="accel">Accel</button>
```

- [ ] **Step 2: Route the tab + add the loader and teardown**

In `_loadTabContent`'s `switch (tab)` block, add a case:

```js
            case 'accel':
                await this._loadAccelEqTab();
                break;
```

Add the loader method next to `_loadFilesTab` (it reuses the full-width content layout pattern used by Controls/Files):

```js
    async _loadAccelEqTab() {
        if (!this._contentContainer) return;
        this._contentContainer.className = 'w-full';
        this._contentContainer.innerHTML = '';
        // Tear down any previous page instance (live ticker / timers).
        if (this._accelPage) { this._accelPage.destroy(); this._accelPage = null; }
        this._accelPage = AccelEqPage.render(this._contentContainer);
    },
```

Find where the overlay tears down on hide/destroy (the `hide()` method) and add a guard so the live ticker stops when the panel closes. In `hide()` (before removing the overlay element), add:

```js
        if (this._accelPage) { this._accelPage.destroy(); this._accelPage = null; }
```

- [ ] **Step 3: Build + manual verification**

Run: `cd /home/ricklan/op/dashy/web && bun run build`
Expected: builds clean.

Manual (browser against a running dashy or dev server):
- Open the settings overlay → an **Accel** tab appears; selecting it shows the Profiles card, the curve editor (Max accel / Turn limit tabs), and the personality panel.
- Drag a point: line follows, readout updates, release persists (network POST to `dp_lon_accel_profiles`).
- Add/remove/reset behave; add lands on the line; remove disabled at 2 points; add disabled at 8.
- Switch tab to Turn limit: y-ceiling is 4.0; editing is independent from Max.
- Create / rename / delete / "Use" a profile; reload the panel → active + edits persist.
- Toggle personality on → 3 pickers appear; "Use" disables; the ★ marks the personality-mapped profile.
- While engaged & moving, the green marker rides the active curve at current speed.

- [ ] **Step 4: Commit**

```bash
git add web/src/js/pages/settings/overlay.js
git commit -m "feat(accel-eq): mount editor as a settings-overlay tab"
```

---

### Task 8: Full test + build gate

**Files:** none (verification only)

- [ ] **Step 1: Run the model unit tests**

Run: `cd /home/ricklan/op/dashy/web && bun test`
Expected: all `accel_eq_model.test.js` tests PASS.

- [ ] **Step 2: Production build**

Run: `cd /home/ricklan/op/dashy/web && bun run build`
Expected: "Build complete!"; app bundle includes the three new modules; no lint errors.

- [ ] **Step 3: Server smoke (the param round-trip)**

With a dashy server reachable, confirm the contract end-to-end:

```bash
curl -s -X POST localhost:5088/api/settings/params/dp_lon_accel_active -H 'Content-Type: application/json' -d '{"value":"Sport"}'
curl -s localhost:5088/api/settings/params/dp_lon_accel_active
```
Expected: the GET echoes `{"key":"dp_lon_accel_active","value":"Sport"}` (a string, not `false`).

- [ ] **Step 4: Final commit (if any verification fixups were needed)**

```bash
git add -A
git commit -m "test(accel-eq): verify model tests + build + param round-trip"
```

---

## Self-Review

**Spec coverage (dashy UI design doc):**
- Profile list / active marker / quick-switch onroad → Task 6 (`renderProfiles`, "Use") + Task 7 (overlay reachable onroad) ✅
- Create / duplicate-seed / rename / delete; never zero profiles → Task 4 (`addProfile{seedFrom}`, `renameProfile`, `deleteProfile`) + Task 6 wiring ✅
- Two tabs (max / turn), independent → Task 6 (`renderEditor` tab state, per-tab ceil) ✅
- EQ mechanics: drag w/ clamps, add-on-line (largest gap), dbl-click/long-press add, remove, reset, readout → Task 3 (math) + Task 5 (widget) ✅
- Numeric entry → Task 5 (readout click → prompts, model clamp) ✅
- Stock ghost → Task 5 (`setStockGhost`, drawn dashed) ✅
- Live "you are here" marker Stage 1 (vEgo) → Task 5 (`setLiveSpeed`) + Task 6 (ticker) ✅; Stage 2 deferred (documented — needs dashyd `accelLimitSource`) ✅
- Client validation mirrors planner (2–8, 0.5 gap, [0,60], ceilings 2.0/4.0, finite) → Task 2 `validateCurve` + Task 3 clamps ✅
- Personality binding (toggle + 3 pickers, in-JSON, effective-active display, manual override note) → Task 4 (`resolveEffectiveName`) + Task 6 (`renderPersonality`) ✅
- Persistence: load both; debounced profiles save; immediate active save; ~1 frame planner pickup → Task 6 ✅
- `"version": 1` always written → Task 4 (`serializeDoc`) ✅
- Edge cases: unset → seeded Stock; server string/`false` tolerated; POST failure inline error + retry; bounds disable add/remove → Tasks 5/6 ✅
- m/s storage, mph display → Task 3 (`msToMph`) + Task 5 (axis) ✅
- Server accepts + returns the params → Task 1 (allowlist + raw-string GET) ✅

**Placeholder scan:** none — every code/test step has full content.

**Type consistency:** `validateCurve` returns `{bp,v}|null` (Tasks 2/4/6 match); points are `{speed, value}` throughout (Tasks 3/5/6); `addPoint*` return `{points, index}|null` (Tasks 3/5); `parseDoc`/`seedDoc`/`serializeDoc` operate on `{version, use_personality, personality_map, profiles}` (Tasks 4/6); `AccelEqEditor.create(opts)` ↔ `onChange(points)` ↔ page `pointsToCurve` (Tasks 5/6); `AccelEqPage.render(container) -> {destroy}` consumed by overlay (Tasks 6/7).

**Ordering note:** Tasks 2→3→4 all extend `accel_eq_model.js` and must be applied in order. Task 5 registers all three JS files in esbuild (page file created in Task 6 — esbuild's `fs.existsSync` guard tolerates the gap between Task 5 and 6).

## Execution Handoff

The dragonpilot planner/param side is a separate plan (`~/dragonpilot/docs/superpowers/plans/2026-06-23-accel-eq-planner.md`). Its Task 6 (serverd allowlist) is **superseded by Task 1 here**, which additionally fixes the JSON/STRING GET path — implement Task 1 in this repo, skip the planner plan's Task 6.
