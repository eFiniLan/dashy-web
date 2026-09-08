// --- Acceleration EQ — page controller ---
// Profile list + quick-switch, the max-accel curve editor, personality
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
            editor: null,
            saveTimer: null,
            personality: 1,       // cached LongitudinalPersonality (standard default)
            persisted: false,     // whether profiles were ever POSTed
            unit: 'kmh',          // display unit; storage stays m/s
            habit: undefined,     // driving-log overlay: undefined=not fetched, null=empty, obj=loaded
            habitCount: 0,        // logged-sample count (from the cheap probe)
            habitBands: 0,        // # reference points the log can produce (informational)
            showHabit: (() => { try { return localStorage.getItem('dashy.accelHabit') === '1'; } catch { return false; } })(),
        };

        container.innerHTML = '';
        // Full width / responsive — the chart benefits from the room (its
        // height is clamped so it stays a usable aspect, not a squashed ribbon).
        // Only the Manage form rows get a width cap (below) so label↔picker
        // pairs don't strand on a wide monitor.
        const root = createElement('div', 'w-full');
        container.appendChild(root);

        // header
        const header = createElement('div', 'hud-section-title mb-3 flex items-center gap-1.5 px-1');
        header.innerHTML = `${Icons.render('sliders', 14, 'inline-block')} ACCELERATION EQ`;
        root.appendChild(header);

        // Personality binding is the top-level mode switch: it owns the active
        // profile. It sits first; the EQ sections (profile rail + curve editor)
        // show only when it's off.
        const personalityCard = createElement('div', 'card bg-base-200 p-3 mb-3');
        root.appendChild(personalityCard);

        const profilesCard = createElement('div', 'card bg-base-200 p-3 mb-3');
        root.appendChild(profilesCard);

        const editorCard = createElement('div', 'card bg-base-200 p-3 mb-3');
        root.appendChild(editorCard);

        // Personality is NOT in the dashyState websocket feed — it lives in
        // the `LongitudinalPersonality` INT param (allowlisted via the
        // toggles mirror). We cache it, fetch on load, and refresh it on a
        // low-frequency poll so the effective-active ★ tracks the button.
        function currentPersonality() {
            return Number.isFinite(ctx.personality) ? ctx.personality : 1;
        }
        async function refreshPersonality() {
            if (ctx.personalityUnavailable) return;
            try {
                const res = await Api.getParam('LongitudinalPersonality');
                const v = res && res.value;
                const n = typeof v === 'string' ? parseInt(v, 10) : v;
                if (Number.isFinite(n) && n !== ctx.personality) {
                    ctx.personality = n;
                    if (ctx.doc.use_personality === true) renderProfiles();
                }
            } catch {
                ctx.personalityUnavailable = true;
                console.warn('[AccelEq] LongitudinalPersonality unavailable; personality polling disabled');
            }
        }

        // Display unit follows the device's IsMetric param — no in-app toggle.
        // A speed breakpoint can't be a round number in both km/h and mph
        // (storage is always m/s), so letting users switch units would let the
        // curve silently re-round and drift. One fixed unit keeps ±1 steps
        // unambiguous. IsMetric defaults to 0/off → imperial (mph).
        async function loadUnit() {
            try {
                const res = await Api.getParam('IsMetric');
                const v = res && res.value;
                const metric = v === true || v === 1 || v === '1' || v === 'true';
                ctx.unit = metric ? 'kmh' : 'mph';
            } catch { ctx.unit = 'mph'; }
        }

        function effectiveActive() {
            return M.resolveEffectiveName(ctx.doc, ctx.active, currentPersonality());
        }

        function profile(name) {
            return ctx.doc.profiles.find((p) => p.name === name) || ctx.doc.profiles[0];
        }

        // Where selection falls back when nothing is chosen or the chosen
        // profile is gone: Stock (the always-present default), else the first.
        function defaultProfileName() {
            return ctx.doc.profiles.some((p) => p.name === M.STOCK_NAME)
                ? M.STOCK_NAME : ctx.doc.profiles[0].name;
        }

        // Create a copy of `sourceName` and switch to editing it. The copy
        // records its source (persisted in the profile JSON), which the editor
        // shows as the grey reference line.
        function duplicateFrom(sourceName) {
            const r = M.addProfile(ctx.doc, { seedFrom: sourceName });
            ctx.doc = r.doc;
            ctx.editingName = r.name;
            if (ctx.doc.use_personality !== true) { ctx.active = r.name; saveActive(r.name); }
            scheduleProfilesSave();
            renderAll();
        }

        // Modal picker: choose which profile to duplicate from.
        function openDuplicateSheet() {
            showSelectSheet({
                title: 'Duplicate from…',
                options: ctx.doc.profiles.map((p) => ({ value: p.name, label: p.name })),
                currentValue: ctx.editingName,
                onSelect: (src) => duplicateFrom(src),
            });
        }

        // ---- persistence ----
        function scheduleProfilesSave() {
            if (ctx.saveTimer) clearTimeout(ctx.saveTimer);
            ctx.saveTimer = setTimeout_tracked(async () => {
                ctx.saveTimer = null;
                try {
                    await Api.saveParam(M.PROFILES_KEY, M.serializeDoc(ctx.doc));
                    ctx.persisted = true;
                    _flash('Saved', 'text-success');
                } catch (e) {
                    console.error('[AccelEq] profiles save failed:', e);
                    _flash('Save failed — retry');
                }
            }, AccelEqPage.SAVE_DEBOUNCE_MS);
        }
        // Active selection now lives in the profiles doc (single source of truth,
        // read by the planner from the same JSON). Persist via the debounced
        // profiles save rather than a separate param.
        function saveActive(name) {
            ctx.doc = { ...ctx.doc, active: name };
            scheduleProfilesSave();
        }

        let flashEl = null;
        let flashTimer = null;
        function _flash(msg, cls) {
            if (!flashEl) { flashEl = createElement('div', 'text-xs mt-1'); root.appendChild(flashEl); }
            if (flashTimer) clearTimeout(flashTimer);
            flashEl.className = `text-xs mt-1 ${cls || 'text-error'}`;
            flashEl.textContent = msg;
            flashTimer = setTimeout_tracked(() => { if (flashEl) flashEl.textContent = ''; }, cls ? 1200 : 3000);
        }

        // ---- renderers ----
        function renderProfiles() {
            profilesCard.innerHTML = '';
            // EQ sections hide while personality binding owns the active profile.
            if (ctx.doc.use_personality === true) { profilesCard.classList.add('hidden'); return; }
            profilesCard.classList.remove('hidden');

            // Title + hint: selecting a chip both picks what the car uses and
            // what you tune below — say so, since the tap does both silently.
            // Matches the Personality Accel Profile row's title/description style.
            const eff = effectiveActive();

            // Two rows total (matches the Personality row above): the label + the
            // scrolling profile rail + Duplicate share one line, description below.
            // Duplicate is pinned right, outside the scroll area, so it's always
            // reachable and never scrolls away.
            const railRow = createElement('div', 'flex items-center gap-3');
            railRow.appendChild(createElement('p', 'font-medium text-base flex-1',
                { textContent: 'Accel Profile' }));
            const strip = createElement('div', 'flex items-center gap-2 overflow-x-auto min-w-0');
            strip.style.scrollbarWidth = 'none';   // Firefox; mobile webkit overlays/auto-hides
            let editChipEl = null;
            ctx.doc.profiles.forEach((p) => {
                const isEff = p.name === eff;
                const isEdit = p.name === ctx.editingName;
                const chip = createElement('button',
                    'btn btn-sm hud-mono shrink-0 ' + (isEff ? 'btn-primary' : (isEdit ? 'btn-outline' : 'btn-ghost')),
                    { textContent: p.name });
                chip.addEventListener('click', () => {
                    // personality is off here → the selected chip is the current profile
                    ctx.editingName = p.name;
                    ctx.active = p.name; saveActive(p.name);
                    renderAll();
                });
                if (isEdit) editChipEl = chip;
                strip.appendChild(chip);
            });
            const addBtn = createElement('button',
                'btn btn-sm btn-ghost border border-base-content/15 shrink-0 gap-1',
                { title: 'Duplicate a profile' });
            addBtn.innerHTML = `<span class="text-lg leading-none">+</span> Duplicate`;
            addBtn.addEventListener('click', openDuplicateSheet);
            railRow.append(strip, addBtn);
            profilesCard.appendChild(railRow);
            profilesCard.appendChild(createElement('p', 'text-sm text-base-content/50 mt-0.5',
                { textContent: 'Tap a profile to use it — then tune its curve below. + Duplicate copies one.' }));
            // Keep the profile you're editing in view within the rail.
            if (editChipEl) {
                setTimeout_tracked(() => {
                    strip.scrollLeft = editChipEl.offsetLeft - strip.clientWidth / 2 + editChipEl.clientWidth / 2;
                }, 0);
            }
        }

        function renderEditor() {
            if (ctx.editor) { ctx.editor.destroy(); ctx.editor = null; }
            editorCard.innerHTML = '';
            // Personality binding owns the active profile, so the curve editor
            // is hidden entirely while it's on — turn it off (in Personality
            // below) to tune. With it off, the selected chip is the editable
            // current profile.
            if (ctx.doc.use_personality === true) { editorCard.classList.add('hidden'); return; }
            editorCard.classList.remove('hidden');
            // Stock is a locked baseline — view-only reference, edit a copy instead.
            const isStock = ctx.editingName === M.STOCK_NAME;
            const ceil = M.MAX_ACCEL_CEIL;

            // The grey reference line follows the profile this one was duplicated
            // from (its persisted `source`), so you tune against where you
            // started; it falls back to Stock when there's no known source.
            const parentName = profile(ctx.editingName).source;
            const parentProf = parentName && parentName !== ctx.editingName
                ? ctx.doc.profiles.find((p) => p.name === parentName) : null;
            const refCurve = parentProf
                ? (M.validateCurve(parentProf.max || M.stockCurve(), ceil) || M.stockCurve())
                : M.stockCurve();
            const refLabel = parentProf ? parentName : 'Stock';

            // "Editing" line: sits below the chart (the chart is the subject of
            // this screen). Carries the profile name + its own rename/delete;
            // Stock is read-only → baseline note, no actions (Duplicate instead).
            const editRow = createElement('div', 'flex items-center justify-between gap-2 mt-3');
            if (isStock) {
                const note = createElement('div', 'text-xs text-base-content/50 flex items-center gap-1.5');
                note.innerHTML = `${Icons.render('lock', 12, 'inline-block')} Editing: Stock — the baseline reference. Duplicate it to make changes.`;
                editRow.appendChild(note);
            } else {
                const lineText = `Editing: ${ctx.editingName}${parentProf ? ` — copied from ${parentName}` : ''}`;
                editRow.appendChild(createElement('div', 'text-xs text-base-content/50',
                    { textContent: lineText }));
                const acts = createElement('div', 'flex gap-1 shrink-0');
                const renBtn = createElement('button', 'btn btn-xs btn-ghost', { textContent: 'Rename' });
                renBtn.addEventListener('click', () => {
                    const old = ctx.editingName;
                    showTextInputSheet({
                        title: 'Rename profile',
                        value: old,
                        placeholder: 'Profile name',
                        confirmLabel: 'Rename',
                        onConfirm: (raw) => {
                            const nn = (raw || '').trim();
                            if (!nn) return 'Name can’t be empty';
                            const out = M.renameProfile(ctx.doc, old, nn);
                            if (!out) return 'Name must be unique (and not “Stock”)';
                            if (ctx.active === old) { ctx.active = nn; saveActive(nn); }
                            ctx.editingName = nn; ctx.doc = out; scheduleProfilesSave(); renderAll();
                        },
                    });
                });
                const delBtn = createElement('button', 'btn btn-xs btn-ghost text-error', { textContent: 'Delete' });
                delBtn.addEventListener('click', () => {
                    const name = ctx.editingName;
                    const r = M.deleteProfile(ctx.doc, name);
                    ctx.doc = r.doc;
                    // the edited profile is gone → fall back to Stock
                    ctx.editingName = defaultProfileName();
                    if (ctx.active === name) { ctx.active = ctx.editingName; saveActive(ctx.editingName); }
                    scheduleProfilesSave(); renderAll();
                });
                delBtn.classList.toggle('btn-disabled', ctx.doc.profiles.length <= 1);
                acts.append(renBtn, delBtn);
                editRow.appendChild(acts);
            }

            const prof = profile(ctx.editingName);
            const stored = prof.max || M.stockCurve();
            const points = M.curveToPoints(M.validateCurve(stored, ceil) || M.stockCurve());

            ctx.editor = AccelEqEditor.create({
                ceil,
                stock: refCurve,
                refLabel,
                points,
                unit: ctx.unit,
                valueLabel: 'Max acceleration',
                valueDesc: 'Acceleration limit allowed at this speed (m/s²).',
                readOnly: isStock,
                onChange: (pts) => {
                    const prof2 = profile(ctx.editingName);
                    prof2.max = M.pointsToCurve(pts);
                    scheduleProfilesSave();
                },
                // Driving-log overlay toggle, hosted in the editor's control row.
                // Always offered (v2 — a sparse cloud is honest); off by default;
                // data isn't fetched until it's switched on.
                showHabitToggle: true,   // v2: always offer the overlay; a sparse cloud is honest
                habitOn: ctx.showHabit,
                onHabitToggle: (on) => {
                    ctx.showHabit = on;
                    try { localStorage.setItem('dashy.accelHabit', on ? '1' : '0'); } catch { /* ignore */ }
                    applyHabit();
                },
            });
            // Chart leads — it's the subject of this screen; the editing line
            // and its actions sit beneath it.
            editorCard.appendChild(ctx.editor.element);
            editorCard.appendChild(editRow);
            // Overlay toggle lives in the editor's control row now; paint it on
            // initial render if it's on and there's enough data.
            applyHabit();
        }

        function renderManage() {
            personalityCard.innerHTML = '';

            // Rows live directly in personalityCard (no nested card) — divided
            // list, title + control on one line, description below. py with
            // first/last trim so they align to the card's own padding.
            const list = createElement('div', 'divide-y divide-base-content/10');
            function row(title, desc, control) {
                const item = createElement('div', 'py-3 first:pt-0 last:pb-0');
                const topRow = createElement('div', 'flex justify-between items-center gap-4');
                topRow.appendChild(createElement('p', 'font-medium flex-1 text-base', { textContent: title }));
                if (control) { control.classList.add('shrink-0'); topRow.appendChild(control); }
                item.appendChild(topRow);
                if (desc) item.appendChild(createElement('p', 'text-sm text-base-content/50 mt-0.5', { textContent: desc }));
                list.appendChild(item);
                return item;
            }

            // Personality binding toggle
            const toggle = createElement('input', 'toggle toggle-primary toggle-lg', { type: 'checkbox' });
            toggle.checked = ctx.doc.use_personality === true;
            toggle.addEventListener('change', () => {
                let doc = { ...ctx.doc, use_personality: toggle.checked };
                // On enable, default unmapped slots to Stock (retaining any slots
                // you already assigned, so disable→edit→re-enable keeps them).
                if (toggle.checked) doc = M.ensurePersonalityDefaults(doc, defaultProfileName());
                ctx.doc = doc;
                scheduleProfilesSave(); renderAll();
            });
            row('Personality Accel Profile',
                'Let the openpilot personality button pick the active profile. It also controls follow distance.',
                toggle);

            if (ctx.doc.use_personality === true) {
                const map = ctx.doc.personality_map || {};
                [['0', 'Aggressive'], ['1', 'Standard'], ['2', 'Relaxed']].forEach(([key, label]) => {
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
                    row(label, null, trigger);
                });
            }
            // Reset driving log — archives the habit CSV so it rebuilds from
            // clean (grade-corrected) data. Two-tap confirm (this codebase has
            // no confirm dialog); error-styled per the destructive-action look.
            const resetBtn = createElement('button', 'btn btn-sm btn-error btn-outline', { textContent: 'Reset' });
            let resetArmed = false, resetTimer = null;
            resetBtn.addEventListener('click', async () => {
                if (!resetArmed) {
                    resetArmed = true;
                    resetBtn.textContent = 'Tap to confirm';
                    resetTimer = setTimeout(() => { resetArmed = false; resetBtn.textContent = 'Reset'; }, 3000);
                    return;
                }
                clearTimeout(resetTimer); resetArmed = false;
                resetBtn.classList.add('btn-disabled');
                resetBtn.textContent = 'Resetting…';
                try {
                    await Api.post('/api/accel_eq/habit/reset', {});
                    ctx.habit = undefined;                       // force re-fetch on next enable
                    ctx.showHabit = false;
                    if (ctx.editor) ctx.editor.setHabit(null);   // clear any shown cloud
                    await loadHabitMeta();                       // refresh count / bands
                    renderAll();                                 // re-render (count + toggle re-gate)
                } catch (e) {
                    console.warn('[AccelEq] habit reset failed:', e);
                    resetBtn.classList.remove('btn-disabled');
                    resetBtn.textContent = 'Error';
                    setTimeout(() => { resetBtn.textContent = 'Reset'; }, 2000);
                }
            });
            row('Reset driving log',
                `Logged samples: ${ctx.habitCount}. Archives the log so the habit overlay rebuilds from clean data.`,
                resetBtn);
            personalityCard.appendChild(list);
        }

        function renderAll() { renderProfiles(); renderEditor(); renderManage(); }

        // Pull the planner's contract constants (single source of truth in
        // accel_curves.py) and apply them over the model's fallback defaults
        // BEFORE any seed/render, so stock curves and limits match the planner.
        // 404 / failure (standalone dashy) → keep the built-in defaults.
        async function loadConfig() {
            try {
                const cfg = await Api.get('/api/accel_eq/config');
                if (cfg && !cfg.error) M.applyConfig(cfg);
            } catch { /* keep built-in defaults */ }
        }

        // Logged (speed, accel) samples for the habit cloud — fetched once; the
        // editor paints them so you can shape the curve to how you actually drive.
        async function loadHabit() {
            try {
                const res = await Api.get('/api/accel_eq/habit');
                ctx.habit = (res && Array.isArray(res.points)) ? res : null;
            } catch { ctx.habit = null; }
        }

        // Apply the overlay per the toggle. Fetches lazily on first enable so
        // nothing loads while it's off (the default).
        async function applyHabit() {
            if (!ctx.editor) return;
            if (!ctx.showHabit) { ctx.editor.setHabit(null); return; }
            if (ctx.habit === undefined) await loadHabit();
            if (ctx.editor) ctx.editor.setHabit(ctx.habit || null);
        }

        // Cheap probe: how many samples the log holds, so we only offer the
        // overlay when there's enough to be useful. Doesn't fetch the dataset.
        async function loadHabitMeta() {
            try {
                const res = await Api.get('/api/accel_eq/habit?meta=1');
                ctx.habitCount = (res && typeof res.count === 'number') ? res.count : 0;
                ctx.habitBands = (res && typeof res.bands === 'number') ? res.bands : 0;
            } catch { ctx.habitCount = 0; }
        }

        // ---- initial load ----
        (async () => {
            await loadConfig();
            ctx.doc = M.seedDoc();   // re-seed with now-config-aware defaults (replaced below if stored)
            try {
                const profRes = await Api.getParam(M.PROFILES_KEY);
                const raw = profRes && profRes.value;
                if (raw && raw !== 'false') {
                    ctx.doc = M.parseDoc(raw);
                    ctx.persisted = true;
                }
                // Active lives in the doc; parseDoc validates it / defaults to Stock.
                ctx.active = ctx.doc.active;
                ctx.editingName = ctx.active;
            } catch (e) {
                console.warn('[AccelEq] load failed, using seed:', e);
            }
            await Promise.all([refreshPersonality(), loadUnit(), loadHabitMeta()]);
            renderAll();
        })();

        return {
            destroy() {
                // Flush any pending debounced save so an edit made within the
                // SAVE_DEBOUNCE_MS window before leaving isn't silently lost.
                if (ctx.saveTimer) {
                    clearTimeout(ctx.saveTimer);
                    ctx.saveTimer = null;
                    Api.saveParam(M.PROFILES_KEY, M.serializeDoc(ctx.doc)).catch(() => {});
                }
                if (ctx.editor) ctx.editor.destroy();
            },
        };
    },
};

window.AccelEqPage = AccelEqPage;
