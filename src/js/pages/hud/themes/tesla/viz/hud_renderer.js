// ============================================
// HudRenderer - Speed and Status Display
// Uses ScreenObserver for responsive scaling
// ============================================
const HudRenderer = {
    REF_HEIGHT: 1080,  // Reference height for scaling (matches ScreenObserver)

    // Blinker timing (drives the side-panel flash cadence)
    BLINKER_PERIOD: 750,
    BSM_BLINKER_PERIOD: 200,

    // Animation rates
    FADE_RATE: 0.08,
    BSM_FADE_RATE: 0.15,
    DIM_TARGET: 0.2,

    // Font sizes (base values for 1080p reference). Each one has a
    // minimum-pixel floor so things stay legible on small / low-height
    // viewports where rect.height / 1080 collapses the linear scale.
    SPEED_FONT_SIZE: 145,
    SPEED_FONT_MIN: 88,
    SPEED_LETTER_SPACING_EM: -0.02,
    UNIT_FONT_SIZE: 28,
    UNIT_FONT_MIN: 14,
    SET_SPEED_NUMBER_SIZE: 44,   // The cruise target inside the circle
    SET_SPEED_NUMBER_MIN: 26,
    SET_SPEED_EXP_SIZE: 18,      // Small "EXP" label inside circle below number
    SET_SPEED_EXP_MIN: 12,
    SET_SPEED_RADIUS: 52,        // Compact — leaves room below for the road viz
    SET_SPEED_RADIUS_MIN: 32,
    BADGE_FONT_SIZE: 20,
    BADGE_FONT_MIN: 14,
    PILL_PAD_X: 12,    // Horizontal padding inside gear/ALKA pill backdrop
    PILL_PAD_Y: 6,     // Vertical padding inside gear/ALKA pill backdrop

    // Corner anchor inset (top-left for gear, top-right for set-speed).
    // Pulls glyphs out of the centered column so they don't compete with
    // the path for vertical space — Tesla-cluster convention.
    CORNER_INSET: 24,
    CORNER_INSET_MIN: 12,


    // Layout positions (relative to height)
    SPEED_Y_PCT: 0.05,
    UNIT_Y_PCT: 0.16,
    SEPARATOR_Y_PCT: 0.22,
    SET_SPEED_Y_PCT: 0.28,

    // Gear indicator (rendered centered, directly below the set-speed
    // circle; LHD/RHD-neutral, and stands alone when cruise is off)
    GEAR_FONT_SIZE: 48,
    GEAR_FONT_MIN: 24,
    GEAR_ALPHA: 0.85,
    GEAR_GAP: 28,        // Vertical gap between set-speed circle and gear letter
    GEAR_GAP_MIN: 16,

    // Speed conversions
    MS_TO_KMH: 3.6,
    MS_TO_MPH: 2.237,
    KMH_TO_MPH: 0.621371,

    // Opacity values
    UNIT_ALPHA: 0.4,
    SEPARATOR_ALPHA: 0.2,
    SET_SPEED_STROKE_ALPHA: 0.5,

    // Side-panel flash
    //   blinker only          -> green flash (safe to merge)
    //   blindspot only        -> yellow, steady
    //   blinker + blindspot   -> yellow flash, fast
    SIDE_FLASH_WIDTH_PCT: 0.20,        // 1/5 of the screen width
    SIDE_FLASH_BLINKER_RGB: '0, 240, 120',  // green
    SIDE_FLASH_BSM_RGB: '255, 195, 0',      // yellow
    SIDE_FLASH_MAX_ALPHA: 0.75,        // Peak alpha for flashing modes
    SIDE_FLASH_STATIC_ALPHA: 0.55,     // Steady alpha for BSM-only mode

    // Engagement colors (Tesla blue when OP is enabled)
    // Stroke color when OP is engaged (text stays white for readability)
    ENGAGED_COLOR: '#5fbef0',
    ALKA_COLOR: '#5fbef0',

    // State
    _blinkerTimer: 0,
    _leftBlinkerAlpha: 0,
    _rightBlinkerAlpha: 0,
    _leftBsmBlinker: false,
    _rightBsmBlinker: false,

    // Per-element alpha that lerps toward 1 when shown, 0 when hidden,
    // so state changes (engage/disengage cruise, gear change, ALKA on)
    // fade instead of popping.
    // All HUD state transitions (set-speed, EXP, gear, ALKA, wheel,
    // gas-override dim) fade in/out over ~100ms. Single rate, applied
    // symmetrically — keeps the cluster crisp.
    STATE_FADE_RATE: 0.4,
    // While driver presses gas, ACC is overridden — set-speed ring
    // dims to this multiplier (kept visible so the driver still sees
    // the target they'll return to).
    GAS_OVERRIDE_DIM: 0.35,

    // Device-state warnings — top-left pill that only appears when
    // something's actually wrong. Driver's view stays clean otherwise.
    SYSWARN_STORAGE_PCT: 10,   // freeSpacePercent < this -> warn
    SYSWARN_MEMORY_PCT: 95,    // memoryUsagePercent > this -> warn
    SYSWARN_HOT_STATUSES: ['yellow', 'red', 'danger'],
    SYSWARN_COLOR_HOT:     '#ff5544',
    SYSWARN_COLOR_NOTICE:  '#f6c44e',
    _setSpeedAlpha: 0,
    _gearAlpha: 0,
    _expAlpha: 0,
    _alkaAlpha: 0,
    _wheelAlpha: 0,
    _gasOverrideDim: 1.0,
    _steerOverrideDim: 1.0,
    _sysWarnAlphas: { HOT: 0, STORAGE: 0, MEM: 0 },

    // Speed digit-roll animation. When a digit changes, it slides up
    // and the new digit comes in from below over ROLL_DURATION_MS.
    // Per-digit state so different digits can animate independently
    // (e.g. "29" -> "30": ones rolls, tens rolls separately).
    _speedPrevText: '',
    _speedDigitRollStart: [],   // ms timestamps per digit (0 if no roll active)
    _speedDigitFromChar: [],    // previous char per slot
    ROLL_DURATION_MS: 220,

    // Cached measurements
    _lastScale: 0,
    _speedFont: '',
    _unitFont: '',
    _setSpeedFont: '',
    _maxSpeedWidth: 0,

    // Dirty checking caches
    _lastDisplaySpeed: -1,
    _lastSetSpeed: -1,
    _lastUnit: '',
    _lastIsMetric: null,

    // Click target bounds (for set speed tap to toggle exp mode)
    _setSpeedBounds: null,

    _filterUpdate(current, target, rate) {
        return current + (target - current) * rate;
    },

    // Pixel size with a minimum floor — protects readability on small
    // viewports where the linear scale would otherwise collapse text.
    _floorPx(base, scale, minPx) {
        return Math.max(minPx, Math.round(base * scale));
    },

    // Draw a rounded-rect dark backdrop sized to the upcoming text,
    // then fill the text on top. Reads as an intentional pill, not an
    // engineering outline.
    //
    // Assumes ctx.font, textAlign 'center', textBaseline 'middle' are
    // already set. Pad is half-padding in each direction.
    _drawPillText(ctx, text, x, y, fillStyle, padX, padY, fontPx) {
        const w = ctx.measureText(text).width;
        const rectW = Math.round(w + padX * 2);
        const rectH = Math.round(fontPx * 1.05 + padY * 2);
        const rectX = Math.round(x - rectW / 2);
        const rectY = Math.round(y - rectH / 2);
        const r = Math.min(rectH / 2, 12);
        ctx.beginPath();
        ctx.roundRect
            ? ctx.roundRect(rectX, rectY, rectW, rectH, r)
            : ctx.rect(rectX, rectY, rectW, rectH);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.fill();
        ctx.fillStyle = fillStyle;
        ctx.fillText(text, x, y);
    },

    // Rebuild cached strings when scale changes
    _updateFontCache(ctx, scale) {
        if (scale === this._lastScale) return;

        this._lastScale = scale;
        this._speedFontPx = this._floorPx(this.SPEED_FONT_SIZE, scale, this.SPEED_FONT_MIN);
        this._unitFontPx = this._floorPx(this.UNIT_FONT_SIZE, scale, this.UNIT_FONT_MIN);
        this._setSpeedFontPx = this._floorPx(this.SET_SPEED_NUMBER_SIZE, scale, this.SET_SPEED_NUMBER_MIN);

        this._speedFont = `600 ${this._speedFontPx}px "Geist Mono", monospace`;
        // Letter-spacing is in canvas text via the textBaseline; for
        // mono fonts a small negative tracking tightens the digit pair.
        ctx.letterSpacing = `${this.SPEED_LETTER_SPACING_EM * this._speedFontPx}px`;
        this._unitFont = `${this._unitFontPx}px "Geist Mono", monospace`;
        this._setSpeedFont = `500 ${this._setSpeedFontPx}px "Geist Mono", monospace`;

        // Cache measureText
        ctx.font = this._speedFont;
        this._maxSpeedWidth = ctx.measureText('888').width;
    },

    draw(ctx, rect, sm, timestamp, vizWidth) {
        const scale = rect.height / this.REF_HEIGHT;
        const centerX = rect.x + vizWidth / 2;
        const carState = sm.carState;
        const selfdriveState = sm.selfdriveState;
        const controlsStateExt = sm.controlsStateExt;
        const engaged = !!selfdriveState?.enabled;
        const alkaActive = !!controlsStateExt?.alkaActive;

        if (!carState) return;

        // Update font cache if needed
        this._updateFontCache(ctx, scale);

        // Track BSM+blinker state
        this._leftBsmBlinker = carState.leftBlinker && carState.leftBlindspot;
        this._rightBsmBlinker = carState.rightBlinker && carState.rightBlindspot;

        const leftPeriod = this._leftBsmBlinker ? this.BSM_BLINKER_PERIOD : this.BLINKER_PERIOD;
        const rightPeriod = this._rightBsmBlinker ? this.BSM_BLINKER_PERIOD : this.BLINKER_PERIOD;

        // Update blinker animation
        if (timestamp - this._blinkerTimer > Math.min(leftPeriod, rightPeriod)) {
            this._blinkerTimer = timestamp;
            if (carState.leftBlinker) this._leftBlinkerAlpha = 1.0;
            if (carState.rightBlinker) this._rightBlinkerAlpha = 1.0;
        }

        // Fade blinkers
        if (carState.leftBlinker) {
            const rate = this._leftBsmBlinker ? this.BSM_FADE_RATE : this.FADE_RATE;
            this._leftBlinkerAlpha = this._filterUpdate(this._leftBlinkerAlpha, this.DIM_TARGET, rate);
        } else {
            this._leftBlinkerAlpha = this._filterUpdate(this._leftBlinkerAlpha, 0, this.FADE_RATE * 2);
        }

        if (carState.rightBlinker) {
            const rate = this._rightBsmBlinker ? this.BSM_FADE_RATE : this.FADE_RATE;
            this._rightBlinkerAlpha = this._filterUpdate(this._rightBlinkerAlpha, this.DIM_TARGET, rate);
        } else {
            this._rightBlinkerAlpha = this._filterUpdate(this._rightBlinkerAlpha, 0, this.FADE_RATE * 2);
        }

        // Side-panel indicator (drawn first so HUD text sits on top).
        this._drawSidePanel(ctx, rect, vizWidth, 'left',
            carState.leftBlinker, carState.leftBlindspot, this._leftBlinkerAlpha);
        this._drawSidePanel(ctx, rect, vizWidth, 'right',
            carState.rightBlinker, carState.rightBlindspot, this._rightBlinkerAlpha);

        // Passive device warnings — only visible when there's a real
        // problem (hot, storage low, memory high). Top-left pill.
        this._drawSystemWarning(ctx, rect, sm, scale);

        // Speed - use pre-formatted values from dashyd.
        // Vertical layout flows from speed down: each element starts at
        // the previous one's bottom plus a relative gap, so font floors
        // can grow the elements without colliding.
        const displaySpeed = String(carState.speedClusterDisplay || carState.speedDisplay || '0');
        const unit = carState.speedUnit || 'km/h';

        const speedY = rect.y + Math.max(8, rect.height * this.SPEED_Y_PCT);

        ctx.fillStyle = '#ffffff';
        ctx.font = this._speedFont;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        this._drawRollingSpeed(ctx, displaySpeed, centerX, speedY, timestamp);

        // Unit (km/h or mph) stacked directly under the speed —
        // tightened pairing so unit feels typographically bonded to
        // the digit, not a separate element.
        const unitGap = Math.max(0, this._speedFontPx * 0.02);
        const unitY = speedY + this._speedFontPx + unitGap;
        ctx.font = this._unitFont;
        ctx.fillStyle = `rgba(255,255,255,${this.UNIT_ALPHA})`;
        ctx.fillText(unit, centerX, unitY);

        // Layout (openpilot-cluster convention):
        //   - Speed + unit centered as the hero
        //   - Set-speed circle to the LEFT of the speed, vertically
        //     aligned with the speed glyphs (just like openpilot's
        //     onroad UI tile)
        //   - Gear pill directly under the unit (centered column)
        //   - ALKA pill under the gear
        // The HUD only owns ~150 vertical px so the path viz can reach
        // a 1/3-from-top vanishing point even on phone-landscape.
        const vertGap = this._floorPx(this.GEAR_GAP, scale, this.GEAR_GAP_MIN);

        // --- Set-speed circle (LEFT of speed, vertically centered) ---
        const setSpeed = carState.setSpeed;
        const cruiseSet = setSpeed !== undefined && setSpeed !== 255;
        const showSetSpeed = engaged && cruiseSet;
        const showExp = showSetSpeed && !!selfdriveState?.experimentalMode;

        this._setSpeedAlpha = this._filterUpdate(this._setSpeedAlpha, showSetSpeed ? 1 : 0, this.STATE_FADE_RATE);
        this._expAlpha = this._filterUpdate(this._expAlpha, showExp ? 1 : 0, this.STATE_FADE_RATE);

        // While the driver is pressing gas, ACC is overridden — fade
        // the set-speed (but don't hide it) so the cluster signals
        // "this is your target, but the system isn't doing speed work
        // right now". Restored when gas is released.
        const gasPressed = !!carState.gasPressed;
        this._gasOverrideDim = this._filterUpdate(
            this._gasOverrideDim,
            gasPressed && showSetSpeed ? this.GAS_OVERRIDE_DIM : 1.0,
            this.STATE_FADE_RATE
        );

        const radius = this._floorPx(this.SET_SPEED_RADIUS, scale, this.SET_SPEED_RADIUS_MIN);
        // Position the circle just left of the widest 3-digit speed
        // value, with a small gap. centerX-anchored so it doesn't shift
        // when the speed text width changes.
        const circleGap = Math.max(12, 24 * scale);
        const circleX = centerX - this._maxSpeedWidth / 2 - circleGap - radius;
        // Vertically center the circle on the speed glyphs.
        const circleY = speedY + this._speedFontPx / 2;

        if (this._setSpeedAlpha > 0.02) {
            const tapRadius = radius * 1.4;
            this._setSpeedBounds = showSetSpeed
                ? { x: circleX, y: circleY, radius: tapRadius }
                : null;

            // Gentle breathing pulse while engaged. Multiplied by the
            // gas-override dim so the whole ring softens while the
            // driver pushes through the set speed.
            const pulse = 0.85 + 0.15 * Math.sin(timestamp * 0.0021);
            const ringAlpha = this._setSpeedAlpha * pulse * this._gasOverrideDim;

            ctx.save();
            ctx.globalAlpha = ringAlpha;
            // shadowBlur intentionally 0 — light cluster, no expensive glow halo.
            ctx.shadowBlur = 0;
            ctx.beginPath();
            ctx.arc(circleX, circleY, radius, 0, Math.PI * 2);
            ctx.strokeStyle = this.ENGAGED_COLOR;
            ctx.lineWidth = Math.max(3, 4 * scale);
            ctx.stroke();
            ctx.shadowBlur = 0;

            ctx.globalAlpha = this._setSpeedAlpha * this._gasOverrideDim;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';

            const displayValue = showSetSpeed ? setSpeed : this._lastSetSpeedValue;
            if (displayValue !== undefined && displayValue !== null) {
                this._lastSetSpeedValue = showSetSpeed ? setSpeed : this._lastSetSpeedValue;
                if (this._expAlpha > 0.02) {
                    ctx.font = this._setSpeedFont;
                    ctx.fillStyle = '#ffffff';
                    ctx.fillText(displayValue.toString(), circleX, circleY - radius * 0.12 * this._expAlpha);

                    ctx.save();
                    ctx.globalAlpha = this._setSpeedAlpha * this._expAlpha * this._gasOverrideDim;
                    const expPx = this._floorPx(this.SET_SPEED_EXP_SIZE, scale, this.SET_SPEED_EXP_MIN);
                    ctx.font = `bold ${expPx}px "Geist Mono", monospace`;
                    ctx.fillStyle = `rgba(255,255,255,${this.GEAR_ALPHA})`;
                    ctx.fillText('EXP', circleX, circleY + radius * 0.48);
                    ctx.restore();
                } else {
                    ctx.font = this._setSpeedFont;
                    ctx.fillStyle = '#ffffff';
                    ctx.fillText(displayValue.toString(), circleX, circleY);
                }
            }
            ctx.restore();
        } else {
            this._setSpeedBounds = null;
        }

        // --- Steering wheel indicator (RIGHT of speed) ---
        // Shows when ALKA is active OR the car's cruise is enabled.
        // When the driver applies torque (steeringPressed), the wheel
        // DIMS rather than hides — same Tesla-style "still armed,
        // you're just co-steering" semantics as the gas-override dim
        // on set-speed.
        const cruiseEnabled = !!carState.cruiseEnabled;
        const steeringPressed = !!carState.steeringPressed;
        const wheelVisible = alkaActive || cruiseEnabled;
        this._wheelAlpha = this._filterUpdate(this._wheelAlpha, wheelVisible ? 1 : 0, this.STATE_FADE_RATE);
        this._steerOverrideDim = this._filterUpdate(
            this._steerOverrideDim,
            steeringPressed && wheelVisible ? this.GAS_OVERRIDE_DIM : 1.0,
            this.STATE_FADE_RATE
        );

        const wheelX = centerX + this._maxSpeedWidth / 2 + circleGap + radius;
        const wheelY = circleY;

        if (this._wheelAlpha > 0.02) {
            const steerDeg = carState.steeringAngleDeg || 0;
            const steerRad = steerDeg * Math.PI / 180;

            // Same breathing pulse as the set-speed ring so the two
            // engagement glyphs feel like siblings. Multiplied by the
            // steer-override dim so the whole wheel softens when the
            // driver is applying torque.
            const pulse = 0.85 + 0.15 * Math.sin(timestamp * 0.0021);
            const ringAlpha = this._wheelAlpha * pulse * this._steerOverrideDim;

            ctx.save();
            ctx.globalAlpha = ringAlpha;
            // shadowBlur intentionally 0 — light cluster, no expensive glow halo.
            ctx.shadowBlur = 0;
            ctx.beginPath();
            ctx.arc(wheelX, wheelY, radius, 0, Math.PI * 2);
            ctx.strokeStyle = this.ENGAGED_COLOR;
            ctx.lineWidth = Math.max(3, 4 * scale);
            ctx.stroke();
            ctx.shadowBlur = 0;

            // Wheel internals at full state alpha (no pulse) so the
            // turn is always cleanly readable. Canvas rotation is
            // clockwise for positive angles, but openpilot's
            // steeringAngleDeg is positive for LEFT turns
            // (counterclockwise in driver's view), so negate.
            ctx.globalAlpha = this._wheelAlpha * this._steerOverrideDim;
            ctx.translate(wheelX, wheelY);
            ctx.rotate(-steerRad);

            ctx.lineCap = 'round';
            ctx.lineWidth = Math.max(2, 3 * scale);
            ctx.strokeStyle = '#ffffff';

            const innerR = radius * 0.7;   // wheel rim radius (inside the engagement ring)
            const hubR = radius * 0.16;
            const rimInner = innerR * 0.88;

            // Inner rim
            ctx.beginPath();
            ctx.arc(0, 0, innerR, 0, Math.PI * 2);
            ctx.stroke();

            // Three spokes — 9 + 3 + 6. Horizontal bar through the hub,
            // third spoke going DOWN from the hub. Matches the
            // standard automotive steering-wheel icon convention (the
            // bottom spoke anchors the wheel's "up" reference visually
            // even when tilted).
            ctx.beginPath();
            ctx.moveTo(-rimInner, 0); ctx.lineTo(-hubR, 0);
            ctx.moveTo(hubR, 0);      ctx.lineTo(rimInner, 0);
            ctx.moveTo(0, hubR);      ctx.lineTo(0, rimInner);
            ctx.stroke();

            // Hub
            ctx.beginPath();
            ctx.arc(0, 0, hubR, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();

            ctx.restore();
        }

        // --- Gear pill (centered, directly below the unit) ------------
        // Show only when not in Drive — D is the default 95% of the
        // time and the pill becomes daily visual noise. R / N / P are
        // the exceptions worth surfacing.
        const gear = carState.gearShifter;
        const showGear = !!(gear && gear !== 'unknown' && gear !== 'drive');
        const gearLetter = showGear ? gear.charAt(0).toUpperCase() : '';
        const gearFontPx = this._floorPx(this.GEAR_FONT_SIZE, scale, this.GEAR_FONT_MIN);
        this._gearAlpha = this._filterUpdate(this._gearAlpha, showGear ? 1 : 0, this.STATE_FADE_RATE);

        const gearPadX = Math.max(8, this.PILL_PAD_X * scale);
        const gearPadY = Math.max(4, this.PILL_PAD_Y * scale);
        const gearPillH = Math.round(gearFontPx * 1.05 + gearPadY * 2);
        const gearGapAbove = Math.max(6, vertGap * 0.4);
        const gearY = unitY + this._unitFontPx + gearGapAbove + gearPillH / 2;

        if (this._gearAlpha > 0.02) {
            ctx.save();
            ctx.globalAlpha = this._gearAlpha;
            ctx.font = `bold ${gearFontPx}px "Geist Mono", monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            this._drawPillText(ctx, gearLetter, centerX, gearY,
                `rgba(255,255,255,${this.GEAR_ALPHA})`,
                gearPadX, gearPadY, gearFontPx);
            ctx.restore();
        }

        // --- ALKA badge (centered, below the gear) --------------------
        this._alkaAlpha = this._filterUpdate(this._alkaAlpha, alkaActive ? 1 : 0, this.STATE_FADE_RATE);
        if (this._alkaAlpha > 0.02) {
            const badgePx = this._floorPx(this.BADGE_FONT_SIZE, scale, this.BADGE_FONT_MIN);
            const alkaPadX = Math.max(8, this.PILL_PAD_X * scale);
            const alkaPadY = Math.max(3, this.PILL_PAD_Y * scale * 0.8);
            const alkaPillH = Math.round(badgePx * 1.05 + alkaPadY * 2);
            const gearBottom = this._gearAlpha > 0.5 ? gearY + gearPillH / 2 : unitY + this._unitFontPx;
            const alkaY = gearBottom + vertGap * 0.5 + alkaPillH / 2;
            ctx.save();
            ctx.globalAlpha = this._alkaAlpha;
            ctx.font = `bold ${badgePx}px "Geist Mono", monospace`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            // ALKA gets an OUTLINED pill — distinct from the filled
            // gear pill so the two pills don't visually conflate.
            // Tesla-blue stroke, transparent fill, blue text.
            const alkaText = 'ALKA';
            const alkaW = ctx.measureText(alkaText).width;
            const rectW = Math.round(alkaW + alkaPadX * 2);
            const rectH = Math.round(badgePx * 1.05 + alkaPadY * 2);
            const rectX = Math.round(centerX - rectW / 2);
            const rectY = Math.round(alkaY - rectH / 2);
            const r = Math.min(rectH / 2, 12);
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(rectX, rectY, rectW, rectH, r);
            else ctx.rect(rectX, rectY, rectW, rectH);
            ctx.strokeStyle = this.ALKA_COLOR;
            ctx.lineWidth = Math.max(1.5, 2 * scale);
            ctx.stroke();
            ctx.fillStyle = this.ALKA_COLOR;
            ctx.fillText(alkaText, centerX, alkaY);
            ctx.restore();
        }
    },

    // Build the list of currently-active device warnings.
    _activeSystemWarnings(sm) {
        const ds = sm?.deviceState;
        const out = [];
        if (!ds) return out;
        if (this.SYSWARN_HOT_STATUSES.includes(ds.thermalStatus)) {
            out.push({ key: 'HOT', label: 'HOT', color: this.SYSWARN_COLOR_HOT });
        }
        if (typeof ds.freeSpacePercent === 'number' && ds.freeSpacePercent < this.SYSWARN_STORAGE_PCT) {
            out.push({ key: 'STORAGE', label: 'STORAGE', color: this.SYSWARN_COLOR_NOTICE });
        }
        if (typeof ds.memoryUsagePercent === 'number' && ds.memoryUsagePercent > this.SYSWARN_MEMORY_PCT) {
            out.push({ key: 'MEM', label: 'MEM', color: this.SYSWARN_COLOR_NOTICE });
        }
        return out;
    },

    _drawSystemWarning(ctx, rect, sm, scale) {
        const active = this._activeSystemWarnings(sm);
        const activeKeys = new Set(active.map(w => w.key));

        // Fade each warning type independently — they animate in/out
        // separately so a new condition appearing doesn't disturb the
        // layout of existing ones.
        for (const key of Object.keys(this._sysWarnAlphas)) {
            const target = activeKeys.has(key) ? 1 : 0;
            this._sysWarnAlphas[key] = this._filterUpdate(
                this._sysWarnAlphas[key], target, this.STATE_FADE_RATE
            );
        }

        // Pre-compose render list with fade-out support: any warning
        // whose alpha is still > 0.02 is drawn even if it just cleared,
        // so we get a clean fade rather than a pop.
        const renderable = [];
        const order = [
            { key: 'HOT',     color: this.SYSWARN_COLOR_HOT },
            { key: 'STORAGE', color: this.SYSWARN_COLOR_NOTICE },
            { key: 'MEM',     color: this.SYSWARN_COLOR_NOTICE },
        ];
        for (const slot of order) {
            const a = this._sysWarnAlphas[slot.key];
            if (a < 0.02) continue;
            renderable.push({ label: slot.key, color: slot.color, alpha: a });
        }
        if (renderable.length === 0) return;

        const badgePx = this._floorPx(this.BADGE_FONT_SIZE, scale, this.BADGE_FONT_MIN);
        const padX = Math.max(8, this.PILL_PAD_X * scale);
        const padY = Math.max(3, this.PILL_PAD_Y * scale * 0.8);
        const gap = Math.max(8, 12 * scale);
        const inset = Math.max(12, 20 * scale);

        ctx.font = `bold ${badgePx}px "Geist Mono", monospace`;
        // Measure each pill, then center the whole row at top.
        const widths = renderable.map(w => ctx.measureText(w.label).width + padX * 2);
        const totalW = widths.reduce((s, w) => s + w, 0) + gap * (renderable.length - 1);
        const pillH = Math.round(badgePx * 1.05 + padY * 2);
        const centerX = rect.x + rect.width / 2;
        let cursorX = centerX - totalW / 2;
        const y = rect.y + inset + pillH / 2;

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let i = 0; i < renderable.length; i++) {
            const w = renderable[i];
            const pillW = widths[i];
            ctx.save();
            ctx.globalAlpha = w.alpha;
            this._drawPillText(ctx, w.label, cursorX + pillW / 2, y, w.color,
                padX, padY, badgePx);
            ctx.restore();
            cursorX += pillW + gap;
        }
    },

    // Render the speed number with per-digit roll animation.
    // When any digit changes vs the last frame, its slot starts a roll:
    // the previous digit slides UP and out, the new digit slides IN from
    // below. Each digit slot animates independently so "29 -> 30" can
    // have both digits rolling simultaneously without a single big swap.
    _drawRollingSpeed(ctx, text, x, y, timestamp) {
        const prev = this._speedPrevText || '';

        // If lengths differ, reset all roll state — animating across
        // length changes (1 -> 10, 99 -> 100) requires special handling
        // we skip for simplicity.
        const sameLen = prev.length === text.length;
        if (!sameLen) {
            this._speedDigitRollStart = new Array(text.length).fill(0);
            this._speedDigitFromChar = new Array(text.length).fill('');
        }

        // Detect newly-changed digits this frame; arm their roll timers.
        for (let i = 0; i < text.length; i++) {
            const prevCh = sameLen ? prev[i] : '';
            const curCh = text[i];
            if (prevCh && prevCh !== curCh) {
                this._speedDigitRollStart[i] = timestamp;
                this._speedDigitFromChar[i] = prevCh;
            }
        }

        // Measure total width to layout digit-by-digit.
        const widths = [];
        let totalW = 0;
        for (let i = 0; i < text.length; i++) {
            const w = ctx.measureText(text[i]).width;
            widths.push(w);
            totalW += w;
        }
        let cx = x - totalW / 2;
        const fontPx = this._speedFontPx;

        ctx.save();
        // Clip to a horizontal band the height of the digits, so the
        // rolling old digit gets cleanly cut off above and the new one
        // appears from below the baseline.
        ctx.beginPath();
        ctx.rect(x - totalW / 2 - 8, y - 2, totalW + 16, fontPx + 4);
        ctx.clip();

        for (let i = 0; i < text.length; i++) {
            const slotW = widths[i];
            const slotCenterX = cx + slotW / 2;
            const startTs = this._speedDigitRollStart[i] || 0;
            const elapsed = startTs > 0 ? (timestamp - startTs) : Infinity;

            if (startTs > 0 && elapsed < this.ROLL_DURATION_MS) {
                // In-roll: ease-out, old digit slides up + out, new digit comes in from below.
                const t = Math.min(1, elapsed / this.ROLL_DURATION_MS);
                const eased = 1 - Math.pow(1 - t, 3);

                ctx.save();
                ctx.textAlign = 'center';
                // Old digit fades + moves UP
                ctx.globalAlpha = (1 - eased);
                ctx.fillText(this._speedDigitFromChar[i] || ' ', slotCenterX, y - eased * fontPx);
                // New digit comes in from BELOW
                ctx.globalAlpha = eased;
                ctx.fillText(text[i], slotCenterX, y + (1 - eased) * fontPx);
                ctx.restore();
            } else {
                // Static — clear any spent roll state
                if (startTs > 0 && elapsed >= this.ROLL_DURATION_MS) {
                    this._speedDigitRollStart[i] = 0;
                }
                ctx.textAlign = 'center';
                ctx.fillText(text[i], slotCenterX, y);
            }

            cx += slotW;
        }
        ctx.restore();

        this._speedPrevText = text;
    },

    _drawSidePanel(ctx, rect, vizWidth, side, blinker, blindspot, blinkerAlpha) {
        // Decide color + alpha by state:
        //   blinker + blindspot -> yellow, flashing at the BSM-fast rate (uses blinkerAlpha)
        //   blinker only        -> green, flashing at the normal rate (uses blinkerAlpha)
        //   blindspot only      -> yellow, steady at SIDE_FLASH_STATIC_ALPHA
        //   neither             -> not drawn
        let rgb, alpha;
        if (blinker && blindspot) {
            rgb = this.SIDE_FLASH_BSM_RGB;
            alpha = Math.min(1, blinkerAlpha) * this.SIDE_FLASH_MAX_ALPHA;
        } else if (blinker) {
            rgb = this.SIDE_FLASH_BLINKER_RGB;
            alpha = Math.min(1, blinkerAlpha) * this.SIDE_FLASH_MAX_ALPHA;
        } else if (blindspot) {
            rgb = this.SIDE_FLASH_BSM_RGB;
            alpha = this.SIDE_FLASH_STATIC_ALPHA;
        } else {
            return;
        }
        if (alpha < 0.01) return;

        const panelWidth = vizWidth * this.SIDE_FLASH_WIDTH_PCT;
        const x = side === 'left' ? rect.x : rect.x + vizWidth - panelWidth;
        const grad = side === 'left'
            ? ctx.createLinearGradient(rect.x, 0, rect.x + panelWidth, 0)
            : ctx.createLinearGradient(rect.x + vizWidth, 0, rect.x + vizWidth - panelWidth, 0);
        // Three-stop gradient: solid at the screen edge, ~half alpha at
        // the midpoint, transparent at the inner edge. Holds presence
        // longer instead of fading linearly to zero.
        grad.addColorStop(0,    `rgba(${rgb}, ${alpha})`);
        grad.addColorStop(0.45, `rgba(${rgb}, ${alpha * 0.55})`);
        grad.addColorStop(1,    `rgba(${rgb}, 0)`);

        ctx.fillStyle = grad;
        ctx.fillRect(x, rect.y, panelWidth, rect.height);
    },

    // Check if a click is within the set speed circle
    hitTestSetSpeed(x, y) {
        if (!this._setSpeedBounds) return false;
        const dx = x - this._setSpeedBounds.x;
        const dy = y - this._setSpeedBounds.y;
        return (dx * dx + dy * dy) <= (this._setSpeedBounds.radius * this._setSpeedBounds.radius);
    }
};

window.HudRenderer = HudRenderer;
