// --- Acceleration EQ — pure model/logic (no DOM, no network) ---
// All planner-mirroring rules live here and are unit-tested. The editor
// widget and page controller delegate every numeric decision to this module.
const AccelEqModel = {
    PROFILES_KEY: 'dp_lon_accel_profiles',

    SPEED_CEIL: 60.0,
    MIN_GAP: 0.5,
    MIN_PTS: 2,
    MAX_PTS: 12,   // MUST match the planner's accel_eq.py MAX_PTS, or curves
                   // above the planner cap are silently rejected → stock fallback.
                   // 12 = generous (3× stock's 4 pts) without min-gap cramming.
    MAX_ACCEL_CEIL: 2.0,
    MS_TO_MPH: 2.237,
    MS_TO_KMH: 3.6,

    STOCK_NAME: 'Stock',   // the protected default profile — not renamable/deletable
    STOCK_MAX_BP: [0, 10, 25, 40],
    STOCK_MAX_V: [1.6, 1.2, 0.8, 0.6],

    _isFiniteNum(x) {
        return typeof x === 'number' && Number.isFinite(x);
    },

    // Override the contract constants with the planner's values, served by
    // serverd from accel_eq.py (the single source of truth). The values
    // defined above are FALLBACK defaults — used as-is if the config endpoint
    // is unavailable (standalone/dev dashy). Only finite numbers / well-formed
    // curves override; anything missing or malformed leaves the default intact,
    // so this can never make the model worse than its built-in baseline.
    applyConfig(cfg) {
        if (!cfg || typeof cfg !== 'object') return;
        const setNum = (key, v) => { if (this._isFiniteNum(v)) this[key] = v; };
        setNum('MAX_PTS', cfg.max_pts);
        setNum('MIN_PTS', cfg.min_pts);
        setNum('MIN_GAP', cfg.min_gap);
        setNum('SPEED_CEIL', cfg.speed_ceil);
        setNum('MAX_ACCEL_CEIL', cfg.max_accel_ceil);
        const okCurve = (c) => c && Array.isArray(c.bp) && Array.isArray(c.v)
            && c.bp.length === c.v.length && c.bp.length >= 2
            && c.bp.every(this._isFiniteNum) && c.v.every(this._isFiniteNum);
        if (cfg.stock && okCurve(cfg.stock.max)) {
            this.STOCK_MAX_BP = cfg.stock.max.bp.slice();
            this.STOCK_MAX_V = cfg.stock.max.v.slice();
        }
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

    msToMph(ms) {
        return ms * this.MS_TO_MPH;
    },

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

    curveToPoints(curve) {
        if (!curve || !Array.isArray(curve.bp)) return [];
        return curve.bp.map((b, i) => ({ speed: b, value: curve.v[i] }));
    },

    pointsToCurve(points) {
        return { bp: points.map((p) => p.speed), v: points.map((p) => p.value) };
    },

    stockCurve() {
        return { bp: this.STOCK_MAX_BP.slice(), v: this.STOCK_MAX_V.slice() };
    },

    seedDoc() {
        return {
            active: this.STOCK_NAME,   // manual-mode selection (ignored while use_personality)
            use_personality: false,
            personality_map: {},
            // Stock carries NO stored curve — it's a live mirror of the planner's
            // stock. Storing it would freeze the values, so a later planner stock
            // change wouldn't reach users. Editor/planner fall back to live stock
            // when the curve is absent.
            profiles: [{ name: this.STOCK_NAME }],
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
            // Drop the vestigial `turn` curve (channel removed — planner is
            // max-accel only). Stock is also a live mirror, so drop its `max`.
            const rest = { ...p };
            delete rest.turn;
            if (rest.name === this.STOCK_NAME) delete rest.max;
            profiles.push(rest);
        }
        if (!profiles.length) return this.seedDoc();
        // active must name a surviving profile; else fall back to Stock/first.
        const names = new Set(profiles.map((p) => p.name));
        const active = (typeof obj.active === 'string' && names.has(obj.active))
            ? obj.active
            : (names.has(this.STOCK_NAME) ? this.STOCK_NAME : profiles[0].name);
        return {
            active,
            use_personality: obj.use_personality === true,
            personality_map: (obj.personality_map && typeof obj.personality_map === 'object') ? obj.personality_map : {},
            profiles,
        };
    },

    serializeDoc(doc) {
        const profiles = (doc.profiles || []).map((p) => {
            const out = { name: p.name };
            // Stock is a live mirror of the planner's stock — never store its
            // curve, or a later planner stock change wouldn't reach users.
            if (p.name === this.STOCK_NAME) return out;
            // Lineage: the profile this one was duplicated from (grey reference).
            if (typeof p.source === 'string' && p.source) out.source = p.source;
            if (p.max !== undefined) {
                const norm = this.validateCurve(p.max, this.MAX_ACCEL_CEIL);
                if (norm) out.max = norm;
                // else: drop the key — missing curve means "use stock" (planner-valid fallback)
            }
            return out;
        });
        const names = new Set(profiles.map((p) => p.name));
        const active = (typeof doc.active === 'string' && names.has(doc.active))
            ? doc.active
            : (names.has(this.STOCK_NAME) ? this.STOCK_NAME : (profiles[0] && profiles[0].name));
        return JSON.stringify({
            active,
            use_personality: doc.use_personality === true,
            personality_map: doc.personality_map || {},
            profiles,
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

    // Fill any unmapped personality slot (0/1/2) with `defaultName`, leaving
    // already-assigned slots untouched. Used when enabling personality binding
    // so it has a concrete result, while retaining prior assignments across an
    // off→on toggle.
    ensurePersonalityDefaults(doc, defaultName) {
        const map = { ...(doc.personality_map || {}) };
        ['0', '1', '2'].forEach((k) => { if (!map[k]) map[k] = defaultName; });
        return { ...doc, personality_map: map };
    },

    resolveEffectiveName(doc, activeName, personality) {
        if (doc && doc.use_personality === true && doc.personality_map && typeof doc.personality_map === 'object') {
            const mapped = doc.personality_map[String(personality)];
            if (typeof mapped === 'string' && mapped) return mapped;
        }
        return activeName;
    },

    addProfile(doc, { seedFrom } = {}) {
        // Name the copy after its source (e.g. "Eco" → "Eco 1") so the lineage
        // is obvious; a from-scratch add falls back to "Profile N".
        const name = this.uniqueName(doc, seedFrom || 'Profile');
        const src = seedFrom ? (doc.profiles.find((p) => p.name === seedFrom)) : null;
        const profile = src
            ? { name, source: seedFrom, max: JSON.parse(JSON.stringify(src.max || this.stockCurve())) }
            : { name, max: this.stockCurve() };
        const out = { ...doc, profiles: doc.profiles.concat([profile]) };
        return { doc: out, name };
    },

    renameProfile(doc, oldName, newName) {
        if (oldName === this.STOCK_NAME) return null;      // protected default — can't rename
        if (newName === this.STOCK_NAME) return null;      // and can't rename another profile onto it
        if (typeof newName !== 'string' || !newName) return null;
        if (doc.profiles.some((p) => p.name === newName && p.name !== oldName)) return null;
        const profiles = doc.profiles.map((p) => {
            let q = p.name === oldName ? { ...p, name: newName } : p;
            if (q.source === oldName) q = { ...q, source: newName };   // keep lineage refs in step
            return q;
        });
        const oldMap = doc.personality_map || {};
        const personality_map = Object.fromEntries(
            Object.entries(oldMap).map(([k, v]) => [k, v === oldName ? newName : v])
        );
        const active = doc.active === oldName ? newName : doc.active;   // keep selection in step
        return { ...doc, profiles, personality_map, active };
    },

    deleteProfile(doc, name) {
        if (name === this.STOCK_NAME) return { doc, activeFallback: name };   // protected default — never deleted
        let profiles = doc.profiles.filter((p) => p.name !== name);
        if (!profiles.length) {
            const seeded = this.seedDoc();
            const oldMap = doc.personality_map || {};
            const validNames = new Set(seeded.profiles.map((p) => p.name));
            const personality_map = Object.fromEntries(
                Object.entries(oldMap).filter(([, v]) => validNames.has(v))
            );
            return { doc: { ...doc, profiles: seeded.profiles, personality_map, active: 'Stock' }, activeFallback: 'Stock' };
        }
        // drop dangling lineage refs to the deleted profile
        profiles = profiles.map((p) => (p.source === name ? { ...p, source: undefined } : p));
        const oldMap = doc.personality_map || {};
        const validNames = new Set(profiles.map((p) => p.name));
        const personality_map = Object.fromEntries(
            Object.entries(oldMap).filter(([, v]) => validNames.has(v))
        );
        // if the deleted profile was the active selection, fall back to the first
        const active = validNames.has(doc.active) ? doc.active : profiles[0].name;
        return { doc: { ...doc, profiles, personality_map, active }, activeFallback: active };
    },
};

window.AccelEqModel = AccelEqModel;
