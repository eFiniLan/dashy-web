// --- Acceleration EQ — canvas curve editor widget ---
// Touch-first: grab-priority acquisition, add-only-on-drag (ghost commits on
// release), explicit Remove on the selected point, unit-aware labels.
// All numeric rules come from AccelEqModel; storage stays m/s / m/s².
const AccelEqEditor = {
    // Instrument palette: a tuned gauge at night. Warm sodium-amber signal
    // (the force you've dialed in) on cool blue-graphite. Deliberately not the
    // generic green-on-black dashboard look.
    PALETTE: {
        bezel: '#0E1518',                       // page-side plate behind the plot
        field: '#131A1D',                       // the plot field, barely lifted
        gridMinor: 'rgba(160,190,200,0.06)',
        gridMajor: 'rgba(160,190,200,0.17)',
        axis: 'rgba(160,190,200,0.22)',
        labelMajor: 'rgba(221,230,232,0.62)',
        labelMinor: 'rgba(221,230,232,0.34)',
        signalHot: '#FF6A3D',                   // high accel — hotter
        signalWarm: '#FFB23E',                  // low accel — warm
        fillTop: 'rgba(255,106,61,0.32)',       // thrust band, dense near the top
        fillBot: 'rgba(255,178,62,0.03)',
        glow: 'rgba(255,138,70,0.55)',
        habit: 'rgba(96,178,205,0.18)',         // cool teal scatter — your logged driving (cool vs the warm curve)
        habitInk: 'rgba(120,195,215,0.9)',      // habit legend swatch + label
        stock: 'rgba(150,180,190,0.22)',
        sel: '#FFFFFF',
        kill: '#FF5A5F',
        text: '#DDE6E8',
    },
    PAD: { left: 44, right: 16, top: 16, bottom: 34 },
    GRAB_RADIUS_PX: 30,     // finger-sized, generous so edge points stay grabbable
    LINE_GRAB_PX: 20,       // press within this of the curve to start adding a point
    ADD_DRAG_THRESHOLD_PX: 6,
    KILL_MARGIN_PX: 12,     // drag a point this far past the top/bottom plot edge to discard it
    // x-axis display/usable max (40 m/s = 144 km/h / 89 mph). The planner's
    // SPEED_CEIL (60) still governs storage; stock curves top out at 40, and
    // drags are clamped to this so the editor never authors a point past it.
    // NOTE: a curve authored elsewhere with a breakpoint >40 m/s would render
    // past the plot's right edge (not clamped). Acceptable today since nothing
    // produces such curves; revisit (raise this or clamp x) if that changes.
    AXIS_MAX_MS: 40,

    create(opts) {
        const M = window.AccelEqModel;
        const C = AccelEqEditor.PALETTE;
        const state = {
            ceil: opts.ceil,
            stock: opts.stock ? M.curveToPoints(opts.stock) : null,
            refLabel: opts.refLabel || 'Stock',   // what the grey reference line represents
            points: (opts.points || []).map((p) => ({ ...p })),
            onChange: opts.onChange || (() => {}),
            onUnitChange: opts.onUnitChange || (() => {}),
            unit: opts.unit || 'kmh',
            readOnly: opts.readOnly === true,   // locked baseline (e.g. Stock): view + pan units, no point edits
            dragIndex: -1,
            selIndex: -1,
            pendingAdd: null,           // {x0,y0,added:bool} during a press that started on the line
            killArmed: false,           // true while a dragged point is held outside the plot (release = discard)
            tapCandidate: null,         // {x,y} of an empty-space press that may resolve to a tap-select
            habit: null,                // logged [speed, accel] samples painted as a scatter
            habitBands: null,           // { lower, mid, upper } smoothed percentile lines from the log
        };

        const wrap = createElement('div', 'accel-eq-editor');
        const canvas = createElement('canvas', 'w-full rounded-lg touch-none', {});
        canvas.style.background = C.bezel;
        // Side gutters that widen on larger screens. The canvas is touch-none
        // (it owns every drag), so these non-canvas strips give the page a place
        // to be scrolled past the chart — and more of it on wider viewports.
        const canvasWrap = createElement('div', 'px-4 sm:px-10 lg:px-20');
        canvasWrap.appendChild(canvas);
        wrap.appendChild(canvasWrap);

        // Control row: undo/redo + flash tick (left); the driving-log overlay
        // toggle (right, when offered). The speed unit now lives on the chart's
        // x-axis, so there's no separate unit chip.
        const ctrlRow = createElement('div', 'flex items-center justify-between gap-2 mt-2');
        const tickEl = createElement('div', 'text-xs text-base-content/50 hud-mono', { textContent: '' });
        // Undo / redo over committed curve edits (drag, add, remove, nudge,
        // reset). Hidden when read-only — nothing to edit. Listeners reference
        // the hoisted undo()/redo() defined below.
        let undoBtn = null, redoBtn = null;
        if (!state.readOnly) {
            undoBtn = createElement('button', 'btn btn-xs btn-ghost', { title: 'Undo' });
            undoBtn.innerHTML = Icons.render('undo', 14, 'inline-block');
            undoBtn.addEventListener('click', () => undo());
            redoBtn = createElement('button', 'btn btn-xs btn-ghost', { title: 'Redo' });
            redoBtn.innerHTML = Icons.render('redo', 14, 'inline-block');
            redoBtn.addEventListener('click', () => redo());
        }
        const leftCtrls = createElement('div', 'flex items-center gap-1');
        if (undoBtn) leftCtrls.append(undoBtn, redoBtn);
        leftCtrls.append(tickEl);
        // Right: small "driving log" overlay toggle — shown only when the page
        // says there's enough logged data (opts.showHabitToggle).
        const rightCtrls = createElement('div', 'flex items-center gap-2');
        if (opts.showHabitToggle && opts.onHabitToggle) {
            const lab = createElement('label', 'flex items-center gap-1.5 cursor-pointer');
            lab.append(createElement('span', 'text-xs text-base-content/50 hud-mono', { textContent: 'log' }));
            const t = createElement('input', 'toggle toggle-xs toggle-primary', { type: 'checkbox' });
            t.checked = opts.habitOn === true;
            t.addEventListener('change', () => opts.onHabitToggle(t.checked));
            lab.append(t);
            rightCtrls.append(lab);
        }
        ctrlRow.innerHTML = '';
        ctrlRow.append(leftCtrls, rightCtrls);
        wrap.appendChild(ctrlRow);

        // Contextual stepper (hidden until a point is selected). Phone-first:
        // each axis is its own full-width row — big − / + buttons flanking a
        // step-size chip that cycles the increment (so all step sizes are
        // available without a wall of tiny buttons). The live value readout is
        // the header of this block (stepReadout, below).
        // Speed steps are in the active display unit; value steps in m/s².
        const SPD_STEPS = [1, 5];        // display unit (km/h or mph)
        const VAL_STEPS = [0.05, 0.1, 0.5];    // m/s²
        let spdStepIdx = 0, valStepIdx = 0;
        let history = [], histIdx = -1;   // undo/redo stack of point snapshots

        const stepRow = createElement('div', 'flex flex-col gap-3 mt-2 hidden');
        // Toggle-item style: a named label + one-line description on the left,
        // the control on the right. The control mirrors the house spin control
        // (createStepperControl in ui.js): a join group [− | chip | +] with
        // btn-md min-w-12/min-h-12 keys; the middle chip cycles the step size.
        function _mkStepperRow(label, desc) {
            const row = createElement('div', 'flex items-center justify-between gap-3');
            const info = createElement('div', 'flex-1');
            info.appendChild(createElement('p', 'font-medium text-base', { textContent: label }));
            if (desc) info.appendChild(createElement('p', 'text-sm text-base-content/50 mt-0.5', { textContent: desc }));
            const group = createElement('div', 'join bg-base-300/50 rounded-lg shrink-0');
            const minus = createElement('button', 'btn btn-ghost btn-md join-item text-lg min-w-12 min-h-12', { textContent: '−' });
            const chip = createElement('button', 'btn btn-md join-item min-w-20 min-h-12 bg-base-100/50 border-none font-medium hud-mono', {});
            const plus = createElement('button', 'btn btn-ghost btn-md join-item text-lg min-w-12 min-h-12', { textContent: '+' });
            group.append(minus, chip, plus);
            row.append(info, group);
            return { row, minus, chip, plus };
        }
        // Live value of the selected/dragged point — header of the stepper
        // block (kept here, with the controls, rather than the top row where it
        // wraps to two lines on mobile).
        const stepReadout = createElement('div', 'text-base hud-mono font-medium text-base-content/90', { textContent: '' });
        const spd = _mkStepperRow('Speed', 'Where this point sits on the speed axis.');
        const val = _mkStepperRow(opts.valueLabel || 'Limit', opts.valueDesc || '');
        const actions = createElement('div', 'flex gap-2');
        const removeBtn = createElement('button', 'btn btn-sm btn-error flex-1', { textContent: 'Remove' });
        // Reset restores the reference curve (the duplicate source, or Stock) —
        // name it so it's not mistaken for "reset to Stock" when editing a copy.
        const resetBtn = createElement('button', 'btn btn-sm btn-ghost flex-1',
            { textContent: `Reset to ${opts.refLabel || 'Stock'}` });
        actions.append(removeBtn, resetBtn);
        stepRow.append(stepReadout, spd.row, val.row, actions);
        wrap.appendChild(stepRow);

        const ctx = canvas.getContext('2d');
        let W = 300, H = 190;

        // Quantize an acceleration value to the 0.05 m/s² grid — used by drag,
        // add, and nudge so every point lands on a grid line consistently.
        function _snapVal(v) { return Math.round(v * 20) / 20; }

        // --- domain<->pixel mapping (full range; no viewport) ---
        const innerW = () => W - AccelEqEditor.PAD.left - AccelEqEditor.PAD.right;
        const innerH = () => H - AccelEqEditor.PAD.top - AccelEqEditor.PAD.bottom;
        function xForSpeed(s) { return AccelEqEditor.PAD.left + (s / AccelEqEditor.AXIS_MAX_MS) * innerW(); }
        function yForValue(v) { return AccelEqEditor.PAD.top + (1 - v / state.ceil) * innerH(); }
        function speedForX(x) { return ((x - AccelEqEditor.PAD.left) / innerW()) * AccelEqEditor.AXIS_MAX_MS; }
        function valueForY(y) { return (1 - (y - AccelEqEditor.PAD.top) / innerH()) * state.ceil; }

        // Round-number tick steps in the active DISPLAY unit (so the speed axis
        // reads cleanly: km/h 0/40/80/120, mph 0/20/40/60/80) — gridlines and
        // labels land on these, converted back to m/s for x via displayToSpeed.
        function _spdSteps() {
            if (state.unit === 'mph') return { major: 10, minor: 5 };
            if (state.unit === 'kmh') return { major: 10, minor: 5 };
            return { major: 5, minor: 5 }; // m/s fallback
        }

        // Faint scatter of logged (speed, accel) samples — the "habit cloud".
        // Low alpha so overlapping samples build density; clamped to the plot.
        function _drawHabit() {
            const h = state.habit, b = state.habitBands;
            const hasBands = b && b.upper && b.upper.length >= 2;
            if ((!h || !h.length) && !hasBands) return;
            ctx.save();
            // Faint cool-teal dots: every logged sample. The mass sits low (most
            // driving is gentle cruising) — that's expected, it's not the target.
            if (h && h.length) {
                ctx.fillStyle = C.habit;
                for (let i = 0; i < h.length; i++) {
                    const s = h[i][0], a = h[i][1];
                    if (s < 0 || s > AccelEqEditor.AXIS_MAX_MS || a < 0 || a > state.ceil) continue;
                    ctx.fillRect(xForSpeed(s) - 1, yForValue(a) - 1, 2, 2);
                }
            }
            if (hasBands) {
                const toPts = (arr) => arr.map(([s, v]) => ({ speed: s, value: v }));
                // Shaded range between gentle (p10) and peak (p90).
                if (b.lower && b.lower.length) {
                    ctx.beginPath();
                    b.upper.forEach((p, i) => { const x = xForSpeed(p[0]), y = yForValue(p[1]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
                    for (let i = b.lower.length - 1; i >= 0; i--) ctx.lineTo(xForSpeed(b.lower[i][0]), yForValue(b.lower[i][1]));
                    ctx.closePath(); ctx.fillStyle = 'rgba(96,178,205,0.07)'; ctx.fill();
                }
                // Three percentile lines, faint (gentle) → bright (peak).
                ctx.lineJoin = 'round';
                const line = (arr, alpha) => {
                    if (!arr || arr.length < 2) return;
                    ctx.strokeStyle = `rgba(120,195,215,${alpha})`; ctx.lineWidth = 2;
                    _polyline(toPts(arr));
                };
                line(b.lower, 0.4); line(b.mid, 0.7); line(b.upper, 0.95);
                // Legend, stacked under the reference-curve legend.
                let ly = AccelEqEditor.PAD.top + 8 + (state.stock ? 16 : 0);
                const lx = AccelEqEditor.PAD.left + 8;
                ctx.font = '10px "Geist Mono", monospace';
                ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
                [['hardest', 0.95], ['brisk', 0.7], ['usual', 0.4]].forEach(([label, alpha]) => {
                    ctx.strokeStyle = `rgba(120,195,215,${alpha})`; ctx.lineWidth = 2;
                    ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + 18, ly); ctx.stroke();
                    ctx.fillStyle = `rgba(120,195,215,${Math.min(1, alpha + 0.15)})`;
                    ctx.fillText(label, lx + 24, ly);
                    ly += 14;
                });
            }
            ctx.restore();
        }

        function draw() {
            ctx.clearRect(0, 0, W, H);
            // bezel + lifted plot field (rounded element clips the corners)
            ctx.fillStyle = C.bezel; ctx.fillRect(0, 0, W, H);
            ctx.fillStyle = C.field;
            ctx.fillRect(AccelEqEditor.PAD.left, AccelEqEditor.PAD.top, innerW(), innerH());
            _drawGraticule();
            _drawAxes();
            _drawOccupiedHints();
            // Thrust band: fill the area under the curve with a vertical amber
            // wash — dense near the top (more acceleration = more energy).
            _fillUnderCurve(state.points);
            // Reference curve (grey dashed) sits above the wash so it stays
            // legible — it's the duplicate source (or Stock), named by the legend.
            if (state.stock) {
                ctx.strokeStyle = C.stock;
                ctx.setLineDash([4, 4]); ctx.lineWidth = 1.5;
                _polyline(state.stock);
                ctx.setLineDash([]);
                _drawRefLegend();
            }
            // Habit cloud: your logged (speed, accel) samples as a faint scatter,
            // so you can shape the curve to match how you actually accelerate.
            _drawHabit();
            // Signal: the curve itself, an amber gradient with a soft glow.
            ctx.save();
            ctx.shadowColor = C.glow; ctx.shadowBlur = 8;
            ctx.strokeStyle = _signalGradient(); ctx.lineWidth = 2.5;
            ctx.lineJoin = 'round'; ctx.lineCap = 'round';
            _polyline(state.points);
            ctx.restore();
            // points
            for (let i = 0; i < state.points.length; i++) {
                const p = state.points[i];
                const armed = state.killArmed && i === state.dragIndex;
                const sel = i === state.selIndex;
                const x = xForSpeed(p.speed), y = yForValue(p.value);
                ctx.save();
                if (sel && !armed) { ctx.shadowColor = C.glow; ctx.shadowBlur = 10; }
                ctx.beginPath();
                ctx.arc(x, y, sel ? 6 : 4.5, 0, Math.PI * 2);
                ctx.fillStyle = armed ? C.kill : (sel ? C.sel : C.signalWarm);
                ctx.fill();
                if (sel && !armed) {           // amber ring around the white core
                    ctx.shadowBlur = 0;
                    ctx.beginPath(); ctx.arc(x, y, 8.5, 0, Math.PI * 2);
                    ctx.strokeStyle = C.signalHot; ctx.lineWidth = 1.5; ctx.stroke();
                }
                ctx.restore();
            }
            // ghost (pending add)
            if (state.pendingAdd && state.pendingAdd.added && state.dragIndex >= 0) {
                const p = state.points[state.dragIndex];
                ctx.beginPath();
                ctx.arc(xForSpeed(p.speed), yForValue(p.value), 6, 0, Math.PI * 2);
                ctx.strokeStyle = C.signalWarm; ctx.globalAlpha = 0.7; ctx.lineWidth = 1.5; ctx.stroke();
                ctx.globalAlpha = 1;
            }
            _drawCrosshair();
        }

        // Vertical gradient for the curve stroke: hotter at the top of the plot
        // (high accel), warm at the bottom.
        function _signalGradient() {
            const g = ctx.createLinearGradient(0, AccelEqEditor.PAD.top, 0, H - AccelEqEditor.PAD.bottom);
            g.addColorStop(0, C.signalHot);
            g.addColorStop(1, C.signalWarm);
            return g;
        }

        function _fillUnderCurve(points) {
            if (!points.length) return;
            const bot = H - AccelEqEditor.PAD.bottom;
            const g = ctx.createLinearGradient(0, AccelEqEditor.PAD.top, 0, bot);
            g.addColorStop(0, C.fillTop);
            g.addColorStop(1, C.fillBot);
            ctx.beginPath();
            ctx.moveTo(xForSpeed(points[0].speed), bot);
            for (let i = 0; i < points.length; i++) {
                ctx.lineTo(xForSpeed(points[i].speed), yForValue(points[i].value));
            }
            ctx.lineTo(xForSpeed(points[points.length - 1].speed), bot);
            ctx.closePath();
            ctx.fillStyle = g; ctx.fill();
        }

        function _polyline(points) {
            ctx.beginPath();
            for (let i = 0; i < points.length; i++) {
                const x = xForSpeed(points[i].speed), y = yForValue(points[i].value);
                if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            }
            ctx.stroke();
        }

        // Small legend in the empty top-left strip naming the grey reference
        // line — so it's clear it's the duplicate source (or Stock baseline).
        function _drawRefLegend() {
            const x = AccelEqEditor.PAD.left + 8, y = AccelEqEditor.PAD.top + 8;
            ctx.save();
            ctx.strokeStyle = C.stock; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]);
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 18, y); ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = 'rgba(170,195,205,0.7)';
            ctx.font = '10px "Geist Mono", monospace';
            ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
            ctx.fillText(state.refLabel, x + 24, y);
            ctx.restore();
        }

        function _drawAxes() {
            ctx.strokeStyle = C.axis; ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(AccelEqEditor.PAD.left, AccelEqEditor.PAD.top);
            ctx.lineTo(AccelEqEditor.PAD.left, H - AccelEqEditor.PAD.bottom);
            ctx.lineTo(W - AccelEqEditor.PAD.right, H - AccelEqEditor.PAD.bottom);
            ctx.stroke();
            // x labels at round display-unit ticks (majors + minors), auto-thinned:
            // skip any label that would collide with the previously drawn one.
            ctx.font = '9px "Geist Mono", monospace';
            ctx.textAlign = 'center'; ctx.textBaseline = 'top';
            const { major: spMaj, minor: spMin } = _spdSteps();
            const dispMaxL = M.speedToDisplay(AccelEqEditor.AXIS_MAX_MS, state.unit);
            const MIN_LABEL_GAP = 18;
            let lastLabelX = -Infinity;
            for (let d = 0; d <= dispMaxL + 1e-6; d += spMin) {
                const major = Math.abs(d % spMaj) < 1e-6;
                const x = xForSpeed(M.displayToSpeed(d, state.unit));
                if (!major && x - lastLabelX < MIN_LABEL_GAP) continue;   // crowded minor → line only
                ctx.fillStyle = major ? C.labelMajor : C.labelMinor;
                ctx.fillText(`${d}`, x, H - AccelEqEditor.PAD.bottom + 5);
                lastLabelX = x;
            }
            // Speed unit, tucked into the plot's bottom-right (replaces the chip).
            ctx.fillStyle = C.labelMinor;
            ctx.textAlign = 'right'; ctx.textBaseline = 'bottom';
            ctx.fillText(M.speedUnitLabel(state.unit), W - AccelEqEditor.PAD.right - 3, H - AccelEqEditor.PAD.bottom - 3);
            // y labels (m/s²) — on every bold line (0.2); the 0.1 minors are
            // too close (~7px) to label without overlapping.
            ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
            ctx.fillStyle = C.labelMajor;
            const vsteps = Math.round(state.ceil / 0.2);
            for (let i = 0; i <= vsteps; i++) {
                const v = i * 0.2;
                ctx.fillText(v.toFixed(1), AccelEqEditor.PAD.left - 6, yForValue(v));
            }
        }

        function _drawGraticule() {
            const top = AccelEqEditor.PAD.top, bot = H - AccelEqEditor.PAD.bottom;
            const left = AccelEqEditor.PAD.left, right = W - AccelEqEditor.PAD.right;
            const MINOR = C.gridMinor, MAJOR = C.gridMajor;
            // Vertical: round display-unit ticks — minor at the minor step,
            // major (bold, thicker) at the major step.
            const { major: spMaj, minor: spMin } = _spdSteps();
            const dispMax = M.speedToDisplay(AccelEqEditor.AXIS_MAX_MS, state.unit);
            for (let d = 0; d <= dispMax + 1e-6; d += spMin) {
                const major = Math.abs(d % spMaj) < 1e-6;
                ctx.strokeStyle = major ? MAJOR : MINOR;
                ctx.lineWidth = major ? 2 : 1;
                const x = xForSpeed(M.displayToSpeed(d, state.unit));
                ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bot); ctx.stroke();
            }
            // Horizontal: minor every 0.1 m/s², major (bold, thicker) every 0.2.
            const steps = Math.round(state.ceil / 0.1);
            for (let i = 0; i <= steps; i++) {
                const v = i * 0.1;
                const major = i % 2 === 0;
                ctx.strokeStyle = major ? MAJOR : MINOR;
                ctx.lineWidth = major ? 2 : 1;
                const y = yForValue(v);
                ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
            }
            ctx.lineWidth = 1;
        }

        function _drawOccupiedHints() {
            ctx.strokeStyle = 'rgba(160,190,200,0.05)'; ctx.lineWidth = 1;
            ctx.setLineDash([2, 3]);
            for (const p of state.points) {
                const x = xForSpeed(p.speed);
                ctx.beginPath(); ctx.moveTo(x, AccelEqEditor.PAD.top); ctx.lineTo(x, H - AccelEqEditor.PAD.bottom); ctx.stroke();
            }
            ctx.setLineDash([]);
        }

        // Crosshair from the dragged point out to both axes, with value labels
        // at the rails (read x/y without the finger in the way). Drag-only.
        function _drawCrosshair() {
            if (state.dragIndex < 0) return;
            const p = state.points[state.dragIndex];
            const x = xForSpeed(p.speed), y = yForValue(p.value);
            const axisY = H - AccelEqEditor.PAD.bottom, axisX = AccelEqEditor.PAD.left;
            ctx.save();
            ctx.strokeStyle = state.killArmed ? 'rgba(255,90,95,0.75)' : 'rgba(221,230,232,0.5)';
            ctx.lineWidth = 1; ctx.setLineDash([4, 3]);
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, axisY); ctx.stroke();   // → speed axis
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(axisX, y); ctx.stroke();   // → value axis
            ctx.setLineDash([]);
            // value labels at the rails
            const dsp = M.speedToDisplay(p.speed, state.unit);
            ctx.fillStyle = state.killArmed ? C.kill : C.text;
            ctx.font = '10px "Geist Mono", monospace';
            ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
            ctx.fillText(`${dsp.toFixed(0)}`, x, axisY - 2);
            ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
            ctx.fillText(`${p.value.toFixed(2)}`, axisX + 2, y - 7);
            if (state.killArmed) {
                ctx.fillStyle = C.kill; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
                ctx.fillText('release to remove', (axisX + (W - AccelEqEditor.PAD.right)) / 2, AccelEqEditor.PAD.top + 2);
            }
            ctx.restore();
        }
        // Show the selected/dragged point's value in the stepper-block header
        // (or '' when nothing is selected). Replaces the loupe + top-row readout.
        function _emitReadout() {
            const i = state.dragIndex >= 0 ? state.dragIndex : state.selIndex;
            if (i < 0) { stepReadout.textContent = ''; return; }
            const p = state.points[i];
            const dsp = M.speedToDisplay(p.speed, state.unit);
            stepReadout.textContent = `${dsp.toFixed(1)} ${M.speedUnitLabel(state.unit)} → ${p.value.toFixed(2)} m/s²`;
        }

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

        // Curve value at an arbitrary speed (piecewise-linear over the sorted
        // points), so we can tell whether a press landed on the line.
        function _valueAtSpeed(speed) {
            const pts = state.points;
            if (!pts.length) return 0;
            if (speed <= pts[0].speed) return pts[0].value;
            const last = pts[pts.length - 1];
            if (speed >= last.speed) return last.value;
            for (let i = 0; i < pts.length - 1; i++) {
                const a = pts[i], b = pts[i + 1];
                if (speed >= a.speed && speed <= b.speed) {
                    const t = (speed - a.speed) / ((b.speed - a.speed) || 1);
                    return a.value + t * (b.value - a.value);
                }
            }
            return last.value;
        }

        // Vertical distance from a press to the curve — used to gate point-adds
        // to presses that actually start on the line.
        function _nearCurve(pos) {
            const cy = yForValue(_valueAtSpeed(speedForX(pos.x)));
            return Math.abs(pos.y - cy) <= AccelEqEditor.LINE_GRAB_PX;
        }

        // Nearest point by pixel distance, no radius cap — for tap-to-select.
        function _nearestPoint(pos) {
            let best = -1, bestD2 = Infinity;
            for (let i = 0; i < state.points.length; i++) {
                const dx = xForSpeed(state.points[i].speed) - pos.x;
                const dy = yForValue(state.points[i].value) - pos.y;
                const d2 = dx * dx + dy * dy;
                if (d2 < bestD2) { bestD2 = d2; best = i; }
            }
            return best;
        }

        function onDown(e) {
            if (state.readOnly) return;     // locked baseline — no grab/add
            const pos = _evtPos(e);
            // Grab has priority and ignores the plot bounds: a point on an edge
            // (speed 0, or value at 0/ceil) stays grabbable even when the finger
            // lands just outside the plot rectangle.
            const i = _nearestPointWithinGrab(pos);
            if (i >= 0) {
                // grab existing point
                state.dragIndex = i; state.selIndex = i; state.pendingAdd = null; state.tapCandidate = null;
                _syncStepRow(); draw(); e.preventDefault();
                return;
            }
            if (!_inPlot(pos)) return;      // outside the plot and not near a point → ignore
            if (_nearCurve(pos)) {
                // press on the line → arm an add (commits once it becomes a drag)
                state.pendingAdd = { x0: pos.x, y0: pos.y, added: false };
                e.preventDefault();
                return;
            }
            // empty space → a drag here does nothing (points are added only from
            // the line); a release without moving selects the nearest point.
            state.tapCandidate = { x: pos.x, y: pos.y };
            e.preventDefault();
        }

        function onMove(e) {
            const pos = _evtPos(e);
            // A press that moved is a drag, not a tap — cancel the tap-select.
            if (state.tapCandidate) {
                const tdx = pos.x - state.tapCandidate.x, tdy = pos.y - state.tapCandidate.y;
                if (tdx * tdx + tdy * tdy >= AccelEqEditor.ADD_DRAG_THRESHOLD_PX * AccelEqEditor.ADD_DRAG_THRESHOLD_PX) {
                    state.tapCandidate = null;
                }
            }
            // pending add → becomes real point once moved past threshold
            if (state.pendingAdd && !state.pendingAdd.added) {
                const dx = pos.x - state.pendingAdd.x0, dy = pos.y - state.pendingAdd.y0;
                if (dx * dx + dy * dy >= AccelEqEditor.ADD_DRAG_THRESHOLD_PX * AccelEqEditor.ADD_DRAG_THRESHOLD_PX) {
                    const r = M.addPointAtSpeed(state.points, speedForX(state.pendingAdd.x0), state.ceil);
                    if (r) {
                        state.points = r.points; state.dragIndex = r.index; state.selIndex = r.index;
                        // snap the interpolated value onto the 0.1 grid like drag/nudge
                        state.points[r.index].value = _snapVal(state.points[r.index].value);
                        state.pendingAdd.added = true;
                    } else {
                        // can't add here (gap/cap) — flash and cancel the gesture
                        _flashTick(state.points.length >= M.MAX_PTS ? `Max ${M.MAX_PTS} points` : 'No room here');
                        state.pendingAdd = null;
                        return;
                    }
                } else {
                    return; // not yet a drag
                }
            }
            if (state.dragIndex < 0) return;
            // Arm discard when the pointer is held clearly outside the plot
            // (past the top/bottom edge) — an unambiguous "throw it away" that
            // can't be confused with clamping a value to 0/ceil. Needs > MIN_PTS.
            const outside = pos.y < AccelEqEditor.PAD.top - AccelEqEditor.KILL_MARGIN_PX ||
                            pos.y > (H - AccelEqEditor.PAD.bottom) + AccelEqEditor.KILL_MARGIN_PX;
            state.killArmed = outside && state.points.length > M.MIN_PTS;
            // Clamp speed to the visible axis max (40 m/s) on top of the model clamp.
            const c = M.clampDragged(state.points, state.dragIndex, speedForX(pos.x), valueForY(pos.y), state.ceil);
            const speed = Math.min(c.speed, AccelEqEditor.AXIS_MAX_MS);
            // Quantize the value to the 0.1 m/s² grid — matches the minor
            // graticule and the stepper's finest step, so points land on lines.
            state.points[state.dragIndex] = { speed, value: _snapVal(c.value) };
            _syncStepRow(); draw(); e.preventDefault();
        }

        function onUp() {
            const wasDragging = state.dragIndex >= 0;
            const idx = state.dragIndex;
            const kill = state.killArmed;
            const tap = state.tapCandidate;
            state.dragIndex = -1; state.pendingAdd = null; state.killArmed = false; state.tapCandidate = null;
            if (wasDragging) {
                if (kill && idx >= 0) {
                    const out = M.removePoint(state.points, idx);
                    if (out) { state.points = out; state.selIndex = -1; _syncStepRow(); }
                }
                _commit();
            } else if (tap) {
                // Tap on empty space selects the nearest point so it can be
                // fine-tuned with the − / + steppers — easier than grabbing a
                // point wedged in a corner with a finger.
                const i = _nearestPoint(tap);
                if (i >= 0) { state.selIndex = i; _syncStepRow(); }
            }
            _syncStepRow(); draw();
        }

        // --- stepper ---
        function _spdStepMs() { return M.displayToSpeed(SPD_STEPS[spdStepIdx], state.unit); }
        function _syncChips() {
            spd.chip.textContent = `${SPD_STEPS[spdStepIdx]} ${M.speedUnitLabel(state.unit)}`;
            val.chip.textContent = `${VAL_STEPS[valStepIdx]} m/s²`;
        }
        function _syncStepRow() {
            _emitReadout();   // keep the page's top-row readout in sync
            _syncChips();
            if (state.selIndex < 0 && state.dragIndex < 0) { stepRow.classList.add('hidden'); return; }
            stepRow.classList.remove('hidden');
            removeBtn.classList.toggle('btn-disabled', state.points.length <= M.MIN_PTS);
        }
        function _nudge(dSpeedMs, dVal) {
            if (state.selIndex < 0) return;
            const p = state.points[state.selIndex];
            const c = M.clampDragged(state.points, state.selIndex, p.speed + dSpeedMs, p.value + dVal, state.ceil);
            state.points[state.selIndex] = { speed: Math.min(c.speed, AccelEqEditor.AXIS_MAX_MS), value: _snapVal(c.value) };
            _syncStepRow(); draw(); _commit();
        }

        // --- undo / redo (snapshots of the points array) ---
        function _snapshot() { return state.points.map((p) => ({ ...p })); }
        function _sameSnap(a, b) {
            return a.length === b.length && a.every((p, i) => p.speed === b[i].speed && p.value === b[i].value);
        }
        function _syncHist() {
            if (!undoBtn) return;
            undoBtn.classList.toggle('btn-disabled', histIdx <= 0);
            redoBtn.classList.toggle('btn-disabled', histIdx >= history.length - 1);
        }
        function _pushHistory() {
            const snap = _snapshot();
            if (histIdx >= 0 && _sameSnap(snap, history[histIdx])) return;   // no-op edit
            history = history.slice(0, histIdx + 1);                         // drop redo tail
            history.push(snap);
            if (history.length > 50) history = history.slice(history.length - 50);
            histIdx = history.length - 1;
            _syncHist();
        }
        // Commit = record an undo step, then persist via the page's onChange.
        function _commit() { _pushHistory(); state.onChange(getPoints()); }
        function _restoreHist() {
            state.points = history[histIdx].map((p) => ({ ...p }));
            state.selIndex = -1; state.dragIndex = -1;
            _syncStepRow(); draw(); _syncHist();
            state.onChange(getPoints());                                     // persist the restored curve
        }
        function undo() { if (histIdx > 0) { histIdx--; _restoreHist(); } }
        function redo() { if (histIdx < history.length - 1) { histIdx++; _restoreHist(); } }
        spd.minus.addEventListener('click', () => _nudge(-_spdStepMs(), 0));
        spd.plus.addEventListener('click', () => _nudge(_spdStepMs(), 0));
        spd.chip.addEventListener('click', () => { spdStepIdx = (spdStepIdx + 1) % SPD_STEPS.length; _syncChips(); });
        val.minus.addEventListener('click', () => _nudge(0, -VAL_STEPS[valStepIdx]));
        val.plus.addEventListener('click', () => _nudge(0, VAL_STEPS[valStepIdx]));
        val.chip.addEventListener('click', () => { valStepIdx = (valStepIdx + 1) % VAL_STEPS.length; _syncChips(); });
        removeBtn.addEventListener('click', () => {
            if (state.selIndex < 0) return;
            const out = M.removePoint(state.points, state.selIndex);
            if (out) { state.points = out; state.selIndex = -1; _syncStepRow(); draw(); _commit(); }
        });
        resetBtn.addEventListener('click', () => {
            if (!state.stock) return;
            state.points = state.stock.map((p) => ({ ...p }));
            state.selIndex = -1; _syncStepRow(); draw(); _commit();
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
            // Height scales with width for a usable aspect (more vertical room to
            // drag value), clamped so it's neither a flat ribbon nor too tall.
            H = Math.round(Math.min(Math.max(W * 0.42, 200), 420));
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
            setHabit(data) {
                state.habit = (data && Array.isArray(data.points)) ? data.points
                    : (Array.isArray(data) ? data : null);
                const env = data && data.envelope;
                state.habitBands = (env && typeof env === 'object' && !Array.isArray(env)) ? env : null;
                draw();
            },
            setUnit(u) { state.unit = u; _syncStepRow(); draw(); },
            destroy() {
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
                window.removeEventListener('resize', resize);
                if (tickTimer) clearTimeout(tickTimer);
            },
        };

        // Seed the undo stack with the starting curve so the first edit is undoable.
        history = [_snapshot()]; histIdx = 0; _syncHist();

        setTimeout_tracked(resize, 0);
        window.addEventListener('resize', resize);
        return api;
    },
};

window.AccelEqEditor = AccelEqEditor;
