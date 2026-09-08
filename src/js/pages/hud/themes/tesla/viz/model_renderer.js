// Tesla-Inspired Theme (Optimized)
// Full-width data-driven visualization.

// ============================================
// ModelRenderer - Road Visualization
// ============================================
const ModelRenderer = {
    // Layout constants
    // Vanishing point Y, adapted to the viewport. Two inputs:
    //   - Aspect ratio: tall screens get a high horizon (more apparent
    //     depth), wide-short viewports get a lower one.
    //   - HUD reserved pixels: short viewports must reserve absolute
    //     space at the top for the HUD stack regardless of aspect.
    // The final pct is the larger of the two, so the road never apexes
    // into HUD territory.
    VANISH_Y_PCT_MIN: 1/3,    // Path occupies the bottom ~2/3
    VANISH_Y_PCT_MAX: 0.45,   // Very wide-short viewports
    VANISH_ASPECT_LOW: 1.78,  // 16:9 — start interpolating above this
    VANISH_ASPECT_HIGH: 2.40, // Beyond this, vanish point is at MAX
    // Reserved pixels for the centered HUD column (speed + unit + gear
    // + ALKA stacked). Compact — the speed/unit hero sits OVER the
    // top of the road, lanes pass behind it.
    HUD_RESERVED_PX: 150,
    VANISH_Y_PCT_HARD_MAX: 0.55,  // Don't push the road past 45% of screen

    _vanishYPctFor(width, height) {
        if (height <= 0) return this.VANISH_Y_PCT_MIN;
        const aspect = width / height;
        let pct;
        if (aspect <= this.VANISH_ASPECT_LOW) pct = this.VANISH_Y_PCT_MIN;
        else if (aspect >= this.VANISH_ASPECT_HIGH) pct = this.VANISH_Y_PCT_MAX;
        else {
            const t = (aspect - this.VANISH_ASPECT_LOW) / (this.VANISH_ASPECT_HIGH - this.VANISH_ASPECT_LOW);
            pct = this.VANISH_Y_PCT_MIN + t * (this.VANISH_Y_PCT_MAX - this.VANISH_Y_PCT_MIN);
        }
        const reservedPct = this.HUD_RESERVED_PX / height;
        return Math.min(this.VANISH_Y_PCT_HARD_MAX, Math.max(pct, reservedPct));
    },

    // Perspective settings.
    //
    // VIZ_ZOOM is the camera zoom (higher = closer overall).
    // BASE_LATERAL_SCALE_REF and BASE_PERSP_DIST_REF together encode
    // the synthetic camera's "FOV feel":
    //
    //   - Higher BASE_LATERAL_SCALE_REF: lanes diverge faster as they
    //     approach. Reads as a wider-angle camera.
    //   - Lower BASE_PERSP_DIST_REF: near foreground dominates more
    //     vs the far field. Also reads as wider-angle.
    //
    // Current values target a "wide road camera" feel — close to what
    // openpilot's wide camera would see at the same vehicle position,
    // without doing a full calibration-based projection. The path
    // stays at the 1/3 vanishing point so the path still owns 2/3 of
    // the vertical.
    VIZ_ZOOM: 1.1,
    // Tuning notes: this set is the closest match (among our preset
    // tunings) to what the stock narrow road camera projects in the
    // comma UI. Earlier "narrow" tuning (L=38, D=45) overspread the
    // far field — curves at 50-80m took too much screen Y, made
    // turns look earlier on the dashy cluster than on the comma UI.
    // For a true camera-matched projection we'd swap the softened
    // hyperbolic for a clamped 1/d pinhole; for now these values
    // are the closest approximation in our existing formula.
    BASE_LATERAL_SCALE_REF: 72,
    BASE_PERSP_DIST_REF: 26,
    MAX_DISTANCE: 120,
    REF_HEIGHT: 414,

    // Derived projection values — referenced by _toScreen and draw().
    // Computed via getters so changing VIZ_ZOOM updates them automatically.
    get BASE_LATERAL_SCALE() { return this.BASE_LATERAL_SCALE_REF * this.VIZ_ZOOM; },
    get PERSP_DIST() { return this.BASE_PERSP_DIST_REF / this.VIZ_ZOOM; },

    // Smoothing rate
    SMOOTH_RATE: 0.3,

    // Path settings
    PATH_WIDTH: 0.9,            // Lateral half-width in meters (for the colored fill)
    PATH_BLEND_RATE: 0.033,     // Transition rate between path colors

    // Tesla-feel geometry:
    //   PATH_TAPER_START_M = distance where the path begins narrowing
    //     toward a point at the horizon. Below this, full PATH_WIDTH.
    //   NEAR_PATH_START_M  = skip the first N meters; the path starts
    //     visibly ahead of the ego instead of glued to the bumper.
    //   LANE_LINE_MAX_DIST = lanes fade out before the path does.
    //     Model confidence drops past ~70m anyway.
    PATH_TAPER_START_M: 90,
    NEAR_PATH_START_M: 3,
    LANE_LINE_MAX_DIST: 70,

    // Rainbow Road — animated multi-stop gradient on the path. Hue
    // rotation advances proportional to v_ego so the bands appear to
    // scroll toward the car. Mirrors the dragonpilot UI rainbow code.
    RAINBOW_STOPS: 48,          // Gradient color stops — more = smoother bands
    RAINBOW_REPEATS: 2,         // Rainbow cycles between ego and vanishing point (fewer = less busy)
    RAINBOW_ALPHA: 0.55,        // Fill opacity (~128/255 in dragonpilot)
    RAINBOW_SCROLL_FACTOR: 20.0, // Higher = slower scroll. Match dragonpilot.
    _rainbowRotation: 0,
    _rainbowLastTs: 0,

    // Road settings
    ROAD_FALLBACK_WIDTH: 7.4,   // Fallback road width in meters
    LANE_LINE_WIDTH: 2,
    // Below this probability the model is unsure about the lane. Instead
    // of fading the line to invisibility (= silent "no lane detected"),
    // we keep it visible as a tight ghost-dash at a floor alpha — so the
    // driver can SEE that the model is uncertain rather than blind.
    LANE_PROB_GHOST: 0.35,
    LANE_ALPHA_GHOST: 0.18,
    ROAD_EDGE_WIDTH: 2,
    LANE_ALPHA_MULT: 0.7,       // Lane line opacity multiplier
    EDGE_ALPHA_BASE: 0.55,    // visible but not shouty
    EDGE_ALPHA_MIN: 0.22,
    EDGE_ALPHA_STD_MULT: 0.25,

    // Lead car settings
    LEAD_RADIUS_MIN: 12,    // was 8 — bigger at the horizon
    LEAD_RADIUS_MAX: 36,    // was 24 — bigger near the camera
    LEAD_DANGER_DIST: 15,       // Distance threshold for danger color
    LEAD_WARN_DIST: 30,         // Distance threshold for warning color
    LEAD_DANGER_VREL: -5,       // Relative velocity threshold for danger
    LEAD_WARN_VREL: -2,         // Relative velocity threshold for warning
    LEAD_SECONDARY_SIZE: 0.7,   // Size multiplier for secondary lead
    LEAD_SECONDARY_ALPHA: 0.6,  // Alpha multiplier for secondary lead

    // Ego marker settings
    EGO_RADIUS: 36,    // was 24 — bigger ego marker at the camera
    // Floating look: the marker stays still, but a wider, softer
    // shadow with vertical offset under it sells "this is hovering
    // above the road, not painted on it". No animation.
    EGO_SHADOW_OFFSET_Y: 1.0,    // shadow center vs marker center, in marker radii
    EGO_SHADOW_SCALE_X: 1.6,     // shadow ellipse width relative to marker radius (wider)
    EGO_SHADOW_SCALE_Y: 0.55,    // shadow ellipse height (flatter)
    EGO_SHADOW_ALPHA: 0.65,      // soft darkness
    EGO_RING_DURATION: 3000,    // ms per ring cycle
    EGO_RING_COUNT: 2,
    EGO_RING_START: 1.2,        // Ring start radius multiplier
    EGO_RING_EXPAND: 2.3,       // Ring expansion amount
    EGO_RING_OPACITY: 0.5,
    EGO_RING_FADE_POW: 1.5,
    EGO_RING_WIDTH_START: 2.5,
    EGO_RING_WIDTH_END: 1.5,

    // Shadow settings
    SHADOW_Y_MULT: 0.5,
    SHADOW_X_MULT: 1.2,
    SHADOW_ELLIPSE_Y: 0.4,

    // Center dot (relative to radius)
    EGO_DOT_X: 0.3,
    EGO_DOT_Y: 0.15,

    // Point pool
    POOL_SIZE: 500,

    // Pre-allocated dash patterns (avoid array creation)
    DASH_LANE: [8, 12],
    DASH_LANE_GHOST: [3, 8],  // Denser dash for low-confidence (ghost) lanes
    DASH_EDGE: [12, 8],
    DASH_NONE: [],

    // Cached state
    _smoothedLanes: null,
    _smoothedEdges: null,
    _smoothedPath: null,

    // Per-lead IIR-smoothed (dRel, yRel). Radar values jitter by ~0.2-
    // 0.5m frame-to-frame even when the lead is steady; smoothing here
    // stops the marker from twitching and stabilizes the depth read
    // (via marker size). Two slots — primary lead, secondary lead.
    _smoothLeadOne: { dRel: null, yRel: null, prevStatus: false },
    _smoothLeadTwo: { dRel: null, yRel: null, prevStatus: false },
    LEAD_SMOOTH_RATE: 0.35,
    // Hybrid lateral blend — when the lead is within this many meters
    // of the predicted path centerline, the marker rides the path
    // (stable, "we're following this car"). Beyond it, the marker
    // peels off toward radar's actual position (honest, "different
    // lane"). Half a lane width is a good default.
    LEAD_LANE_THRESHOLD_M: 1.0,
    _smoothedMaxPathDist: null,
    _lastWidth: 0,
    _lastHeight: 0,

    // Lead stats box fade. Alpha animates between 0 and 1 as the lead
    // appears/disappears. _lastLeadStats keeps the last shown values
    // alive during fade-out so the box doesn't pop to "--" before it
    // disappears.
    _leadStatsAlpha: 0,
    _lastLeadStats: null,
    // Slower than the engagement glyphs — the box is a bigger visual
    // surface so a snappy in/out reads as "popping" rather than fading.
    // ~350ms total transition, gentle slide.
    LEAD_STATS_FADE_RATE: 0.12,

    // Pre-allocated point pools (avoid GC)
    _pointPool: null,
    _poolIndex: 0,
    _leftPoints: null,
    _rightPoints: null,
    _pathLeft: null,
    _pathRight: null,

    // Cached gradients (recreate on resize only)
    _bgGrad: null,
    _roadGrad: null,
    _pathGradGreen: null,
    _pathGradWhite: null,

    // Pre-rendered shadow canvas (avoids createRadialGradient per frame)
    _shadowCanvas: null,
    _shadowCtx: null,
    _egoShadowCanvas: null,
    _egoShadowCtx: null,

    // Reusable point object for _toScreen
    _tempPoint: { x: 0, y: 0, t: 0, p: 0 },

    // Initialize pools
    _initPools() {
        if (this._pointPool) return;
        // Pool of reusable point objects
        this._pointPool = [];
        for (let i = 0; i < this.POOL_SIZE; i++) {
            this._pointPool.push({ x: 0, y: 0 });
        }
        this._leftPoints = [];
        this._rightPoints = [];
        this._pathLeft = [];
        this._pathRight = [];
    },

    _getPoint(x, y) {
        if (this._poolIndex >= this._pointPool.length) {
            // Fallback if pool exhausted
            return { x, y };
        }
        const pt = this._pointPool[this._poolIndex++];
        pt.x = x;
        pt.y = y;
        return pt;
    },

    _resetPool() {
        this._poolIndex = 0;
    },

    // Smoothing helpers
    _smooth(current, target, rate) {
        if (current === null || current === undefined) return target;
        return current + (target - current) * rate;
    },

    _smoothArray(cached, newData, rate) {
        if (!newData) return cached;
        if (!cached || cached.length !== newData.length) {
            return newData.slice();
        }
        for (let i = 0; i < cached.length; i++) {
            cached[i] = this._smooth(cached[i], newData[i], rate);
        }
        return cached;
    },

    // Colors
    COLORS: {
        lead: '#00ff88',
        leadWarn: '#ffaa00',
        leadDanger: '#ff4444',
        track: '#888888'
    },

    // Live tracks settings (same size as lead)
    TRACK_ALPHA: 0.4,

    // Transform - fills reusable _tempPoint instead of creating object.
    // modelV2.position.z follows openpilot's device-frame convention
    // (z positive = DOWN), so a positive z value shifts the projected
    // point DOWN on screen by the same perspective-scaled amount that
    // a lateral offset would shift it sideways.
    _toScreen(xFwd, yLat, z = 0) {
        if (xFwd < 0) return null;

        const p = 1 / (1 + xFwd / this.PERSP_DIST);
        const t = 1 - p;

        this._tempPoint.x = this._egoX + (this._vanishX - this._egoX) * t + yLat * this._lateralScale * p;
        this._tempPoint.y = this._egoY + (this._vanishY - this._egoY) * t + z * this._lateralScale * p;
        this._tempPoint.t = t;
        this._tempPoint.p = p;

        return this._tempPoint;
    },

    _toScreenPooled(xFwd, yLat, z = 0) {
        if (xFwd < 0) return null;

        const p = 1 / (1 + xFwd / this.PERSP_DIST);
        const t = 1 - p;

        const screenX = this._egoX + (this._vanishX - this._egoX) * t + yLat * this._lateralScale * p;
        const screenY = this._egoY + (this._vanishY - this._egoY) * t + z * this._lateralScale * p;

        return this._getPoint(screenX, screenY);
    },

    // Rebuild gradients on resize
    _rebuildGradients(ctx) {
        // Background gradient — near-black with a hint of cool blue
        // toward the top, reads as "deep dark" rather than "off."
        this._bgGrad = ctx.createLinearGradient(
            this._vizX, this._vizY,
            this._vizX, this._egoY
        );
        this._bgGrad.addColorStop(0, '#0c1018');
        this._bgGrad.addColorStop(0.35, '#070a0f');
        this._bgGrad.addColorStop(1, '#05070b');

        // Road gradient
        this._roadGrad = ctx.createLinearGradient(
            this._egoX, this._vanishY,
            this._egoX, this._egoY
        );
        this._roadGrad.addColorStop(0, '#0a0a0a');
        this._roadGrad.addColorStop(1, '#141414');

        // Path gradients (green and white)
        this._pathGradGreen = ctx.createLinearGradient(
            this._egoX, this._egoY,
            this._egoX, this._vanishY
        );
        this._pathGradGreen.addColorStop(0, 'rgba(13, 248, 122, 0.4)');
        this._pathGradGreen.addColorStop(0.5, 'rgba(13, 248, 122, 0.35)');
        this._pathGradGreen.addColorStop(1, 'rgba(13, 248, 122, 0)');

        this._pathGradWhite = ctx.createLinearGradient(
            this._egoX, this._egoY,
            this._egoX, this._vanishY
        );
        this._pathGradWhite.addColorStop(0, 'rgba(242, 242, 242, 0.4)');
        this._pathGradWhite.addColorStop(0.5, 'rgba(242, 242, 242, 0.35)');
        this._pathGradWhite.addColorStop(1, 'rgba(242, 242, 242, 0)');

        // ALKA blue gradient (winning blue - when disengaged but ALKA active)
        this._pathGradBlue = ctx.createLinearGradient(
            this._egoX, this._egoY,
            this._egoX, this._vanishY
        );
        this._pathGradBlue.addColorStop(0, 'rgba(40, 117, 165, 0.4)');
        this._pathGradBlue.addColorStop(0.5, 'rgba(60, 140, 190, 0.35)');
        this._pathGradBlue.addColorStop(1, 'rgba(60, 140, 190, 0)');

        // Pre-render lead shadow (3-stop radial gradient) to offscreen canvas
        const S = 128;
        if (!this._shadowCanvas) {
            this._shadowCanvas = document.createElement('canvas');
            this._shadowCanvas.width = S;
            this._shadowCanvas.height = S;
            this._shadowCtx = this._shadowCanvas.getContext('2d');
        }
        this._shadowCtx.clearRect(0, 0, S, S);
        const sg = this._shadowCtx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
        sg.addColorStop(0, 'rgba(0,0,0,0.5)');
        sg.addColorStop(0.5, 'rgba(0,0,0,0.25)');
        sg.addColorStop(1, 'rgba(0,0,0,0)');
        this._shadowCtx.fillStyle = sg;
        this._shadowCtx.fillRect(0, 0, S, S);

        // Pre-render ego shadow (2-stop radial gradient)
        if (!this._egoShadowCanvas) {
            this._egoShadowCanvas = document.createElement('canvas');
            this._egoShadowCanvas.width = S;
            this._egoShadowCanvas.height = S;
            this._egoShadowCtx = this._egoShadowCanvas.getContext('2d');
        }
        this._egoShadowCtx.clearRect(0, 0, S, S);
        const eg = this._egoShadowCtx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
        eg.addColorStop(0, 'rgba(0,0,0,0.5)');
        eg.addColorStop(1, 'rgba(0,0,0,0)');
        this._egoShadowCtx.fillStyle = eg;
        this._egoShadowCtx.fillRect(0, 0, S, S);
    },

    // Main draw
    draw(ctx, rect, sm, timestamp, vizWidth) {
        this._initPools();
        this._resetPool();

        const vizHeight = rect.height;
        const sizeChanged = (rect.width !== this._lastWidth || rect.height !== this._lastHeight);

        this._scale = rect.height / this.REF_HEIGHT;
        this._lateralScale = this.BASE_LATERAL_SCALE * this._scale;

        this._vizX = rect.x;
        this._vizY = rect.y;
        this._vizW = vizWidth;
        this._vizH = vizHeight;
        this._vanishX = rect.x + vizWidth / 2;
        this._vanishY = rect.y + vizHeight * this._vanishYPctFor(vizWidth, vizHeight);
        this._egoX = rect.x + vizWidth / 2;
        this._vizBottom = rect.y + vizHeight;
        // Raise ego origin so the marker at 0m is fully visible above the bottom edge
        this._egoY = this._vizBottom - this.EGO_RADIUS * this._scale;

        // Rebuild gradients on resize
        if (sizeChanged) {
            this._rebuildGradients(ctx);
            this._lastWidth = rect.width;
            this._lastHeight = rect.height;
        }

        // Clip to viz area
        ctx.save();
        ctx.beginPath();
        ctx.rect(rect.x, rect.y, vizWidth, vizHeight);
        ctx.clip();

        this._drawBackground(ctx);

        const model = sm.modelV2;
        const radar = sm.radarState;

        this._drawRoad(ctx, model);

        if (model) {
            this._drawRoadEdges(ctx, model);
            this._drawLaneLines(ctx, model);
            this._drawPath(ctx, model, sm, radar?.leadOne, timestamp);
        }

        // Draw live radar tracks (behind lead vehicles). Only the ones
        // inside the projected driving path — keeps the viz focused on
        // what's actually in front of the car.
        if (sm.radarTracks && model) {
            this._drawLiveTracks(ctx, sm.radarTracks, model);
        }

        // Draw lead vehicles (leadTwo first so leadOne draws on top).
        // Clear smoothed-state when a lead disappears so the next
        // appearance snaps to current radar instead of drifting in
        // from stale values.
        if (radar?.leadTwo?.status) {
            this._drawLead(ctx, radar.leadTwo, model, true, timestamp);
        } else {
            this._smoothLeadTwo.prevStatus = false;
        }
        if (radar?.leadOne?.status) {
            this._drawLead(ctx, radar.leadOne, model, false, timestamp);
        } else {
            this._smoothLeadOne.prevStatus = false;
        }

        this._drawEgo(ctx, sm, timestamp);

        // Lead stats — fixed bottom-center box, fades in/out with the
        // lead's presence. Gated by the user toggle so it can be hidden
        // entirely. When toggled off mid-drive, the box fades out
        // gracefully (target alpha goes to 0 even though lead is present).
        const leadStatsOn = !(window.state && window.state.get
            && window.state.get('ui.leadStatsEnabled') === false);
        this._drawLeadStats(ctx, rect, leadStatsOn ? radar?.leadOne : null);

        ctx.restore();
    },

    _drawBackground(ctx) {
        ctx.fillStyle = this._bgGrad;
        ctx.fillRect(this._vizX, this._vizY, this._vizW, this._vizH);
    },

    _drawRoad(ctx, model) {
        const edges = model?.roadEdges;
        const fallbackWidth = this.ROAD_FALLBACK_WIDTH;

        if (!this._smoothedEdges) {
            this._smoothedEdges = [{ y: null }, { y: null }];
        }

        // Reuse arrays
        this._leftPoints.length = 0;
        this._rightPoints.length = 0;

        if (edges && edges[0]?.x && edges[1]?.x) {
            this._smoothedEdges[0].y = this._smoothArray(
                this._smoothedEdges[0].y, edges[0].y, this.SMOOTH_RATE
            );
            this._smoothedEdges[1].y = this._smoothArray(
                this._smoothedEdges[1].y, edges[1].y, this.SMOOTH_RATE
            );

            const leftEdgeY = this._smoothedEdges[0].y || edges[0].y;
            const rightEdgeY = this._smoothedEdges[1].y || edges[1].y;
            // Single elevation source (position.z) so the dark road
            // surface aligns with the lanes/path/lead drawn on top.
            const posX = model?.position?.x;
            const posZ = model?.position?.z;
            const zAt = (x) => (posX && posZ) ? (this._interpolateY(posX, posZ, x) ?? 0) : 0;

            for (let i = 0; i < edges[0].x.length; i++) {
                const xFwd = edges[0].x[i];
                if (xFwd < 0 || xFwd > this.MAX_DISTANCE) continue;
                const pt = this._toScreenPooled(xFwd, leftEdgeY[i], zAt(xFwd));
                if (pt) this._leftPoints.push(pt);
            }

            for (let i = 0; i < edges[1].x.length; i++) {
                const xFwd = edges[1].x[i];
                if (xFwd < 0 || xFwd > this.MAX_DISTANCE) continue;
                const pt = this._toScreenPooled(xFwd, rightEdgeY[i], zAt(xFwd));
                if (pt) this._rightPoints.push(pt);
            }

            if (leftEdgeY[0] !== undefined) {
                const pt = this._getPoint(this._egoX + leftEdgeY[0] * this._lateralScale, this._vizBottom);
                this._leftPoints.unshift(pt);
            }
            if (rightEdgeY[0] !== undefined) {
                const pt = this._getPoint(this._egoX + rightEdgeY[0] * this._lateralScale, this._vizBottom);
                this._rightPoints.unshift(pt);
            }
        }

        if (this._leftPoints.length < 2 || this._rightPoints.length < 2) {
            const nearHalfWidth = fallbackWidth/2 * this._lateralScale;

            this._leftPoints.length = 0;
            this._rightPoints.length = 0;

            // Must copy immediately - _toScreen reuses _tempPoint
            this._leftPoints.push(this._getPoint(this._egoX + nearHalfWidth, this._vizBottom));
            const farLeft = this._toScreen(this.MAX_DISTANCE, fallbackWidth/2);
            if (farLeft) this._leftPoints.push(this._getPoint(farLeft.x, farLeft.y));

            this._rightPoints.push(this._getPoint(this._egoX - nearHalfWidth, this._vizBottom));
            const farRight = this._toScreen(this.MAX_DISTANCE, -fallbackWidth/2);
            if (farRight) this._rightPoints.push(this._getPoint(farRight.x, farRight.y));
        }

        if (this._leftPoints.length < 2 || this._rightPoints.length < 2) return;

        ctx.beginPath();
        ctx.moveTo(this._leftPoints[0].x, this._leftPoints[0].y);
        for (let i = 1; i < this._leftPoints.length; i++) {
            ctx.lineTo(this._leftPoints[i].x, this._leftPoints[i].y);
        }
        for (let i = this._rightPoints.length - 1; i >= 0; i--) {
            ctx.lineTo(this._rightPoints[i].x, this._rightPoints[i].y);
        }
        ctx.closePath();

        ctx.fillStyle = this._roadGrad;
        ctx.fill();
    },

    _drawLaneLines(ctx, model) {
        const lanes = model?.laneLines;
        const probs = model?.laneLineProbs || [0.5, 0.5, 0.5, 0.5];
        if (!lanes) return;

        if (!this._smoothedLanes) {
            this._smoothedLanes = [{ y: null }, { y: null }, { y: null }, { y: null }];
        }

        ctx.lineCap = 'round';
        ctx.lineWidth = this.LANE_LINE_WIDTH;

        for (let i = 0; i < 4; i++) {
            const lane = lanes[i];
            if (!lane?.x || lane.x.length < 2) continue;

            this._smoothedLanes[i].y = this._smoothArray(
                this._smoothedLanes[i].y, lane.y, this.SMOOTH_RATE
            );
            const smoothedY = this._smoothedLanes[i].y || lane.y;

            // Confident lanes: alpha tracks model prob (with a soft cap),
            // wide dash. Uncertain lanes: floor alpha + tight ghost dash
            // — visible as a hint, never invisible.
            const prob = probs[i] || 0;
            let alpha, dash;
            if (prob >= this.LANE_PROB_GHOST) {
                alpha = prob * this.LANE_ALPHA_MULT;
                dash = this.DASH_LANE;
            } else {
                alpha = this.LANE_ALPHA_GHOST;
                dash = this.DASH_LANE_GHOST;
            }
            ctx.setLineDash(dash);
            ctx.strokeStyle = `rgba(255,255,255,${alpha.toFixed(2)})`;
            ctx.beginPath();

            // Use the centerline elevation (model.position.z) as the
            // single z source for the whole scene — lanes / edges /
            // surface / lead / tracks all line up coherently. The model's
            // per-lane/per-edge z arrays drift from position.z at the
            // same x, which would float elements off the road surface.
            const posX = model?.position?.x;
            const posZ = model?.position?.z;

            let started = false;
            for (let j = 0; j < lane.x.length; j++) {
                const xFwd = lane.x[j];
                // Lanes fade out at LANE_LINE_MAX_DIST (model confidence
                // drops past that anyway; matches Tesla's compact lane
                // rendering).
                if (xFwd < 0 || xFwd > this.LANE_LINE_MAX_DIST) continue;

                const z = (posX && posZ) ? (this._interpolateY(posX, posZ, xFwd) ?? 0) : 0;
                const pt = this._toScreen(xFwd, smoothedY[j], z);
                if (!pt) continue;

                if (!started) {
                    ctx.moveTo(pt.x, pt.y);
                    started = true;
                } else {
                    ctx.lineTo(pt.x, pt.y);
                }
            }
            ctx.stroke();
        }
        ctx.setLineDash(this.DASH_NONE);
    },

    _drawRoadEdges(ctx, model) {
        const edges = model?.roadEdges;
        const stds = model?.roadEdgeStds || [1, 1];
        if (!edges) return;

        ctx.lineCap = 'round';
        ctx.setLineDash(this.DASH_EDGE);
        ctx.lineWidth = this.ROAD_EDGE_WIDTH;

        for (let i = 0; i < 2; i++) {
            const edge = edges[i];
            if (!edge?.x || edge.x.length < 2) continue;

            const smoothedY = (this._smoothedEdges && this._smoothedEdges[i]?.y) || edge.y;

            const alpha = Math.max(this.EDGE_ALPHA_MIN, this.EDGE_ALPHA_BASE - stds[i] * this.EDGE_ALPHA_STD_MULT);
            // Soft amber — warm "edge of pavement" hue. Distinct from
            // the lane-line white but not danger-saturated like red.
            ctx.strokeStyle = `rgba(255,196,90,${alpha.toFixed(2)})`;
            ctx.beginPath();

            const posX = model?.position?.x;
            const posZ = model?.position?.z;

            let started = false;
            for (let j = 0; j < edge.x.length; j++) {
                const xFwd = edge.x[j];
                if (xFwd < 0 || xFwd > this.MAX_DISTANCE) continue;

                const z = (posX && posZ) ? (this._interpolateY(posX, posZ, xFwd) ?? 0) : 0;
                const pt = this._toScreen(xFwd, smoothedY[j], z);
                if (!pt) continue;

                if (!started) {
                    ctx.moveTo(pt.x, pt.y);
                    started = true;
                } else {
                    ctx.lineTo(pt.x, pt.y);
                }
            }
            ctx.stroke();
        }
        ctx.setLineDash(this.DASH_NONE);
    },

    // Path state
    _pathBlendFactor: 1.0,
    _prevAllowThrottle: null,

    // HSV (0..1) -> [r, g, b] in 0..1 with S=V=1.
    _hsvToRgb(h) {
        const i = Math.floor(h * 6);
        const f = h * 6 - i;
        const q = 1 - f;
        switch (i % 6) {
            case 0: return [1, f, 0];
            case 1: return [q, 1, 0];
            case 2: return [0, 1, f];
            case 3: return [0, q, 1];
            case 4: return [f, 0, 1];
            case 5: return [1, 0, q];
        }
        return [1, 1, 1];
    },

    _updateRainbowRotation(timestamp, vEgo) {
        const dt = this._rainbowLastTs ? (timestamp - this._rainbowLastTs) / 1000 : 0;
        this._rainbowLastTs = timestamp;
        // Scroll proportional to speed; clamp so a stationary car still drifts
        // slowly (matches dragonpilot's max(0.01, v_ego)).
        const speed = Math.max(0.01, vEgo || 0);
        this._rainbowRotation += dt * speed / this.RAINBOW_SCROLL_FACTOR;
        this._rainbowRotation %= 1;
    },

    // Cache the HSV-to-RGB color string per stop so we only compute it
    // once per rotation step. The gradient itself still rebuilds every
    // frame (canvas gradients are bound to a single ctx), but the color
    // math is now memoized — biggest cost saving on the rainbow path.
    _rainbowColorCache: null,
    _rainbowCacheRotation: -1,

    _buildRainbowGradient(ctx) {
        const grad = ctx.createLinearGradient(
            this._egoX, this._egoY,
            this._egoX, this._vanishY
        );
        // Quantize rotation to ~360 buckets per cycle. Visually
        // indistinguishable from continuous, but the color array only
        // recomputes when we cross a bucket boundary.
        const bucket = Math.floor(this._rainbowRotation * 360);
        if (!this._rainbowColorCache || this._rainbowCacheRotation !== bucket) {
            this._rainbowCacheRotation = bucket;
            const rot = bucket / 360;
            const colors = new Array(this.RAINBOW_STOPS);
            for (let i = 0; i < this.RAINBOW_STOPS; i++) {
                const t = i / (this.RAINBOW_STOPS - 1);
                const hue = (t * this.RAINBOW_REPEATS + rot) % 1;
                const [r, g, b] = this._hsvToRgb(hue);
                colors[i] = `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${this.RAINBOW_ALPHA})`;
            }
            this._rainbowColorCache = colors;
        }
        for (let i = 0; i < this.RAINBOW_STOPS; i++) {
            grad.addColorStop(i / (this.RAINBOW_STOPS - 1), this._rainbowColorCache[i]);
        }
        return grad;
    },

    _drawPath(ctx, model, sm, lead, timestamp) {
        const pos = model?.position;
        if (!pos?.x || pos.x.length < 2) return;

        this._smoothedPath = this._smoothArray(this._smoothedPath, pos.y, this.SMOOTH_RATE);
        const smoothedY = this._smoothedPath || pos.y;

        // Calculate max path distance — stop visibly BEFORE the lead
        // car (not right at it). Matches dragonpilot's pullback:
        //   pullback = min(dRel × 0.35, 10m)
        // So the path stops behind the lead instead of touching it,
        // which reads visually as "we're following this car" rather
        // than "we're driving through it".
        let targetMaxDist = this.MAX_DISTANCE;
        if (lead && lead.status && lead.dRel > 0) {
            const pullback = Math.min(lead.dRel * 0.35, 10);
            targetMaxDist = Math.min(targetMaxDist, lead.dRel - pullback);
        }
        // Smooth the max distance to prevent path endpoint jitter
        this._smoothedMaxPathDist = this._smooth(this._smoothedMaxPathDist, targetMaxDist, this.SMOOTH_RATE);
        const maxPathDist = this._smoothedMaxPathDist ?? targetMaxDist;

        const pathWidth = this.PATH_WIDTH;
        this._pathLeft.length = 0;
        this._pathRight.length = 0;

        const pzArr = pos.z;     // 3D path elevation, used to lift the path off the road plane
        const nearStart = this.NEAR_PATH_START_M;
        const taperStart = this.PATH_TAPER_START_M;
        const taperRange = Math.max(1, maxPathDist - taperStart);

        // Helper: world-space half-width at this forward distance.
        // Constant up to PATH_TAPER_START_M, then linear taper to 0 at
        // maxPathDist. Gives the cinematic narrowing toward the horizon.
        const widthAt = (xFwd) => {
            if (xFwd <= taperStart) return pathWidth;
            const t = (xFwd - taperStart) / taperRange;
            return pathWidth * Math.max(0, 1 - t);
        };

        // Path starts at NEAR_PATH_START_M ahead of the ego (not at
        // the bumper), interpolated from the first two model points
        // that bracket that distance.
        let startYLat = 0;
        let startZ = 0;
        for (let i = 0; i < pos.x.length - 1; i++) {
            if (pos.x[i] <= nearStart && pos.x[i + 1] >= nearStart) {
                const tt = (nearStart - pos.x[i]) / (pos.x[i + 1] - pos.x[i]);
                startYLat = smoothedY[i] + tt * (smoothedY[i + 1] - smoothedY[i]);
                if (pzArr) startZ = pzArr[i] + tt * (pzArr[i + 1] - pzArr[i]);
                break;
            }
        }
        const wStart = widthAt(nearStart);
        const startL = this._toScreen(nearStart, startYLat + wStart, startZ);
        if (startL) this._pathLeft.push(this._getPoint(startL.x, startL.y));
        const startR = this._toScreen(nearStart, startYLat - wStart, startZ);
        if (startR) this._pathRight.push(this._getPoint(startR.x, startR.y));

        for (let i = 0; i < pos.x.length; i++) {
            const xFwd = pos.x[i];
            if (xFwd <= nearStart) continue;
            if (xFwd > maxPathDist) {
                // Interpolate final point exactly at maxPathDist (width = 0
                // there by construction, so the path ends in a clean point).
                if (i > 0 && pos.x[i - 1] < maxPathDist) {
                    const tt = (maxPathDist - pos.x[i - 1]) / (xFwd - pos.x[i - 1]);
                    const yLat = smoothedY[i - 1] + tt * (smoothedY[i] - smoothedY[i - 1]);
                    const z    = pzArr ? (pzArr[i - 1] + tt * (pzArr[i] - pzArr[i - 1])) : 0;
                    const w    = widthAt(maxPathDist);
                    const ptL = this._toScreen(maxPathDist, yLat + w, z);
                    if (ptL) this._pathLeft.push(this._getPoint(ptL.x, ptL.y));
                    const ptR = this._toScreen(maxPathDist, yLat - w, z);
                    if (ptR) this._pathRight.push(this._getPoint(ptR.x, ptR.y));
                }
                break;
            }

            const yLat = smoothedY[i];
            const z    = pzArr ? pzArr[i] : 0;
            const w    = widthAt(xFwd);
            const ptL = this._toScreen(xFwd, yLat + w, z);
            if (ptL) {
                this._pathLeft.push(this._getPoint(ptL.x, ptL.y));
            }
            const ptR = this._toScreen(xFwd, yLat - w, z);
            if (ptR) {
                this._pathRight.push(this._getPoint(ptR.x, ptR.y));
            }
        }

        // Y-inversion filter: on a cresting hill the projected Y can
        // briefly increase as the path goes over the top, then decrease
        // again. That makes the polygon fold back on itself (visual
        // wobble / loop). Keep only the monotonic prefix where Y stays
        // ≤ the running minimum. Matches dragonpilot's allow_invert=False
        // behavior for the path.
        {
            let minY = Infinity;
            let keepLen = 0;
            for (let i = 0; i < this._pathLeft.length; i++) {
                const y = this._pathLeft[i].y;
                if (y <= minY) {
                    minY = y;
                    if (keepLen !== i) {
                        this._pathLeft[keepLen] = this._pathLeft[i];
                        this._pathRight[keepLen] = this._pathRight[i];
                    }
                    keepLen++;
                }
            }
            this._pathLeft.length = keepLen;
            this._pathRight.length = keepLen;
        }

        if (this._pathLeft.length < 2) return;

        ctx.beginPath();
        ctx.moveTo(this._pathLeft[0].x, this._pathLeft[0].y);
        for (let i = 1; i < this._pathLeft.length; i++) {
            ctx.lineTo(this._pathLeft[i].x, this._pathLeft[i].y);
        }
        for (let i = this._pathRight.length - 1; i >= 0; i--) {
            ctx.lineTo(this._pathRight[i].x, this._pathRight[i].y);
        }
        ctx.closePath();

        // Rainbow Road override: animated rainbow gradient takes priority
        // over the engagement/ALKA colors when the user opts in.
        const rainbowOn = !!(window.state && window.state.get && window.state.get('ui.rainbowEnabled'));

        let pathGrad;
        if (rainbowOn) {
            const vEgo = sm?.carState?.vEgo || 0;
            this._updateRainbowRotation(timestamp || 0, vEgo);
            pathGrad = this._buildRainbowGradient(ctx);
        } else {
            // Check ALKA state (disengaged but lane keeping active)
            const isEngaged = sm?.selfdriveState?.enabled || false;
            const alkaActive = sm?.controlsStateExt?.alkaActive || false;

            if (!isEngaged && alkaActive) {
                pathGrad = this._pathGradBlue;
            } else {
                const allowThrottle = sm?.longitudinalPlan?.allowThrottle ?? true;

                if (allowThrottle !== this._prevAllowThrottle && this._prevAllowThrottle !== null) {
                    this._pathBlendFactor = Math.max(1.0 - this._pathBlendFactor, 0.0);
                }
                this._prevAllowThrottle = allowThrottle;

                if (this._pathBlendFactor < 1.0) {
                    this._pathBlendFactor = Math.min(this._pathBlendFactor + this.PATH_BLEND_RATE, 1.0);
                }

                pathGrad = allowThrottle ? this._pathGradGreen : this._pathGradWhite;
            }
        }

        ctx.fillStyle = pathGrad;
        ctx.fill();
    },

    _drawLead(ctx, lead, model, isSecondary = false, timestamp = 0) {
        // Smooth dRel/yRel — radar jitters by ~0.2-0.5m even on a
        // steady lead. Snap on lead-(re)appearance so the marker
        // doesn't slide in from stale values.
        const slot = isSecondary ? this._smoothLeadTwo : this._smoothLeadOne;
        const justAppeared = !slot.prevStatus;
        slot.prevStatus = true;
        if (justAppeared || slot.dRel === null) {
            slot.dRel = lead.dRel;
            slot.yRel = lead.yRel || 0;
        } else {
            const r = this.LEAD_SMOOTH_RATE;
            slot.dRel += (lead.dRel - slot.dRel) * r;
            slot.yRel += ((lead.yRel || 0) - slot.yRel) * r;
        }
        const dRel = slot.dRel;

        // Hybrid lateral blend:
        //   |diff| ≤ LEAD_LANE_THRESHOLD_M  → marker rides path centerline
        //                                      (stable, "we're following")
        //   |diff| ≥ 2× threshold           → marker at radar's actual yRel
        //                                      (honest, "different lane")
        //   in between                      → linear blend, no jump.
        // radar.yRel is CAR frame (positive = LEFT). Our projection
        // wants DEVICE frame (positive = RIGHT). Flip the sign.
        const pos = model?.position;
        const pathYArr = this._smoothedPath || pos?.y;
        let pathY = 0;
        if (pos?.x && pathYArr) {
            pathY = this._interpolateY(pos.x, pathYArr, dRel) ?? 0;
        }
        const radarY = -slot.yRel;
        const diff   = radarY - pathY;
        const ramp   = Math.min(1, Math.abs(diff) / this.LEAD_LANE_THRESHOLD_M);
        const yLat   = pathY + ramp * diff;

        // For z (elevation), interpolate the road's z from
        // model.position.z at the lead's distance — keeps the marker
        // sitting on the elevated road surface on hills/dips.
        let zRoad = 0;
        if (pos?.x && pos?.z) {
            zRoad = this._interpolateY(pos.x, pos.z, dRel) ?? 0;
        }

        const pt = this._toScreen(dRel, yLat, zRoad);
        if (!pt) return;

        const screenX = pt.x;
        const screenY = pt.y;
        const p = pt.p;

        // Secondary lead is smaller and more transparent
        const sizeMult = isSecondary ? this.LEAD_SECONDARY_SIZE : 1.0;
        const alphaMult = isSecondary ? this.LEAD_SECONDARY_ALPHA : 1.0;
        const r = Math.max(this.LEAD_RADIUS_MIN * this._scale, this.LEAD_RADIUS_MAX * this._scale * p) * sizeMult;

        let color = this.COLORS.lead;
        if (lead.dRel < this.LEAD_DANGER_DIST || lead.vRel < this.LEAD_DANGER_VREL) {
            color = this.COLORS.leadDanger;
        } else if (lead.dRel < this.LEAD_WARN_DIST || lead.vRel < this.LEAD_WARN_VREL) {
            color = this.COLORS.leadWarn;
        }

        // Shadow (pre-rendered offscreen canvas, stamped with drawImage)
        const shadowY = screenY + r * this.SHADOW_Y_MULT;
        if (this._shadowCanvas) {
            const sw = r * this.SHADOW_X_MULT * 2;
            const sh = r * this.SHADOW_ELLIPSE_Y * 2;
            ctx.globalAlpha = alphaMult;
            ctx.drawImage(this._shadowCanvas, screenX - sw / 2, shadowY - sh / 2, sw, sh);
            ctx.globalAlpha = 1.0;
        }

        // Approach pulse — when lead is genuinely closing fast (vRel
        // negative AND close enough that braking matters), expanding
        // ring around the marker. Primary lead only; secondary stays
        // quiet. Pulse period ~1s, fades with distance.
        if (!isSecondary && lead.vRel < -1.5 && lead.dRel < 50) {
            const phase = ((timestamp || 0) % 1000) / 1000;
            const pulseR = r * (1 + phase * 1.2);
            const pulseAlpha = (1 - phase) * 0.55;
            ctx.beginPath();
            ctx.ellipse(screenX, screenY, pulseR, pulseR * this.SHADOW_ELLIPSE_Y, 0, 0, Math.PI * 2);
            ctx.strokeStyle = `rgba(255, 80, 80, ${pulseAlpha.toFixed(2)})`;
            ctx.lineWidth = 2 * this._scale;
            ctx.stroke();
        }

        // Marker
        ctx.beginPath();
        ctx.ellipse(screenX, screenY, r, r * this.SHADOW_ELLIPSE_Y, 0, 0, Math.PI * 2);
        ctx.globalAlpha = alphaMult;
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2 * this._scale;
        ctx.stroke();
        ctx.globalAlpha = 1.0;

        // Center dot (skip for secondary)
        if (!isSecondary) {
            ctx.beginPath();
            ctx.ellipse(screenX, screenY, r * 0.3, r * 0.15, 0, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();
        }

        // Lead text removed from the marker — see _drawLeadStats for
        // the fixed-position bottom-left readout used for the primary
        // lead. Secondary leads have no text label.
    },

    // Linear interpolation of yArr at the given x value, using xArr as
    // the lookup keys. Returns null if x is outside xArr's range.
    _interpolateY(xArr, yArr, x) {
        if (!xArr || !yArr || xArr.length < 2) return null;
        for (let i = 0; i < xArr.length - 1; i++) {
            if (xArr[i] <= x && xArr[i + 1] >= x) {
                const t = (x - xArr[i]) / (xArr[i + 1] - xArr[i]);
                return yArr[i] + t * (yArr[i + 1] - yArr[i]);
            }
        }
        return null;
    },

    _drawLiveTracks(ctx, liveTracks, model) {
        if (!liveTracks?.points) return;

        // Road-edge filter: anything outside the left/right road edges is
        // off-road and hidden. Includes adjacent lanes. No forward limit —
        // far tracks just converge toward the vanishing point. Falls back
        // to no lateral filter if edges aren't available at that distance.
        const edges = model?.roadEdges;
        const leftEdge = edges?.[0];
        const rightEdge = edges?.[1];
        const leftY = (this._smoothedEdges && this._smoothedEdges[0]?.y) || leftEdge?.y;
        const rightY = (this._smoothedEdges && this._smoothedEdges[1]?.y) || rightEdge?.y;
        const haveEdges = leftEdge?.x && rightEdge?.x && leftY && rightY;

        ctx.globalAlpha = this.TRACK_ALPHA;

        for (const track of liveTracks.points) {
            // d = forward distance (dRel), y = radar's lateral position.
            // track.y is in CAR frame (positive = LEFT). Our projection
            // and road-edge data are in DEVICE frame (positive = RIGHT).
            // Flip the sign once at the top so both the filter and the
            // projection see consistent coords.
            if (track.d <= 0) continue;
            const ty = -track.y;

            if (haveEdges) {
                const lY = this._interpolateY(leftEdge.x, leftY, track.d);
                const rY = this._interpolateY(rightEdge.x, rightY, track.d);
                // Only filter when both edges cover this distance; tracks
                // beyond the model's edge range pass through unfiltered.
                if (lY !== null && rY !== null) {
                    const minY = Math.min(lY, rY);
                    const maxY = Math.max(lY, rY);
                    if (ty < minY || ty > maxY) continue;
                }
            }

            // Interpolate the road's z at this distance so the track
            // dot sits on the elevated road surface, not floating.
            const pos = model?.position;
            const zRoad = (pos?.x && pos?.z) ? (this._interpolateY(pos.x, pos.z, track.d) ?? 0) : 0;
            const pt = this._toScreen(track.d, ty, zRoad);
            if (!pt) continue;

            const screenX = pt.x;
            const screenY = pt.y;
            const p = pt.p;

            // Same size as lead vehicles
            const r = Math.max(
                this.LEAD_RADIUS_MIN * this._scale,
                this.LEAD_RADIUS_MAX * this._scale * p
            );

            ctx.beginPath();
            ctx.ellipse(screenX, screenY, r, r * this.SHADOW_ELLIPSE_Y, 0, 0, Math.PI * 2);
            ctx.fillStyle = this.COLORS.track;
            ctx.fill();
        }

        ctx.globalAlpha = 1.0;
    },

    _drawLeadStats(ctx, rect, lead) {
        // Drive the fade alpha from lead presence + cache the last
        // shown values so the fade-out still has data to draw.
        const present = !!(lead && lead.status);
        if (present) {
            this._lastLeadStats = {
                distValue:  lead.distValue,  distUnit:  lead.distUnit,
                speedValue: lead.speedValue, speedUnit: lead.speedUnit,
                ttcValue:   lead.ttcValue,   ttcUnit:   lead.ttcUnit,
                ttcUrgent:  lead.ttcUrgent,
            };
        }
        const target = present ? 1 : 0;
        this._leadStatsAlpha += (target - this._leadStatsAlpha) * this.LEAD_STATS_FADE_RATE;
        if (this._leadStatsAlpha < 0.02) return;

        const src = present ? lead : this._lastLeadStats;
        if (!src) return;

        const labelPx = Math.max(11, 13 * this._scale);
        const valPx   = Math.max(15, 18 * this._scale);
        const rowH    = Math.max(20, 24 * this._scale);
        const padX    = Math.max(12, 16 * this._scale);
        const padY    = Math.max(10, 14 * this._scale);
        const inset   = Math.max(16, 24 * this._scale);
        const labelColW = Math.max(56, 68 * this._scale);
        // Fixed value-column width — wide enough for worst-case strings
        // ("▼ 100 km/h", "999m", "TTC 9.9s") so the box doesn't jump
        // around when values change length frame to frame.
        const valColW = Math.max(120, 145 * this._scale);

        // Always render the same 3-row layout so the box doesn't
        // reflow. Each row has its own value/unit pair; units stay
        // visible even when value is a placeholder.
        const rows = [
            { label: 'DIST',  value: src.distValue,  unit: src.distUnit,  color: '#ffffff' },
            { label: 'SPEED', value: src.speedValue, unit: src.speedUnit, color: 'rgba(255,255,255,0.85)' },
            // Urgency signalled by full-white vs dim-white (not red) —
            // matches the cluster's restrained one-accent palette.
            { label: 'TTC',   value: src.ttcValue,   unit: src.ttcUnit,
              color: src.ttcUrgent ? '#ffffff' : 'rgba(255,255,255,0.4)' },
        ];

        const boxW = padX * 2 + labelColW + valColW;
        const boxH = padY * 2 + rowH * rows.length;
        // Bottom-center placement — symmetric for LHD/RHD seating and
        // close to the natural eye-anchor below the road viz.
        const boxX = rect.x + (rect.width - boxW) / 2;
        const boxY = rect.y + rect.height - inset - boxH;

        // Background pill — translucent dark plate, no border. Reads
        // as a soft inset over the road rather than a stamped card.
        ctx.save();
        ctx.globalAlpha = this._leadStatsAlpha;
        ctx.fillStyle = 'rgba(0,0,0,0.4)';
        const radius = Math.max(8, 10 * this._scale);
        this._roundRect(ctx, boxX, boxY, boxW, boxH, radius);
        ctx.fill();

        // Tabular alignment within each row:
        //   [label  left-aligned]   [number-part  right-aligned]   [unit  left-aligned]
        // Numbers across rows share the same right edge (numRightX) so
        // their trailing digits line up vertically. Units share the
        // same left edge (unitLeftX) so they all start at the same column.
        const valLeft = boxX + padX + labelColW;
        const valW    = valColW;
        // Place the number/unit split a bit past midway so there's room
        // for arrows + 3-digit numbers in the number column.
        const numRightX = valLeft + valW * 0.62;
        const unitLeftX = numRightX + Math.max(6, 8 * this._scale);

        ctx.textBaseline = 'middle';
        const labelX = boxX + padX;
        let cy = boxY + padY + rowH / 2;
        for (const row of rows) {
            ctx.textAlign = 'left';
            ctx.font = `bold ${labelPx}px "Geist Mono", monospace`;
            ctx.fillStyle = 'rgba(255,255,255,0.5)';
            ctx.fillText(row.label, labelX, cy);

            ctx.font = `bold ${valPx}px "Geist Mono", monospace`;
            ctx.fillStyle = row.color;
            ctx.textAlign = 'right';
            ctx.fillText(row.value || '—', numRightX, cy);
            // Units always shown (even when value is "—") and dimmed
            // slightly so they don't compete with the value glyphs.
            if (row.unit) {
                ctx.textAlign = 'left';
                ctx.fillStyle = 'rgba(255,255,255,0.45)';
                ctx.fillText(row.unit, unitLeftX, cy);
            }
            cy += rowH;
        }
        ctx.restore();
    },

    // Helper: rounded rect path. Inlined here so we don't depend on
    // ctx.roundRect (older browsers may lack it).
    _roundRect(ctx, x, y, w, h, r) {
        const rr = Math.min(r, w / 2, h / 2);
        ctx.beginPath();
        ctx.moveTo(x + rr, y);
        ctx.lineTo(x + w - rr, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
        ctx.lineTo(x + w, y + h - rr);
        ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
        ctx.lineTo(x + rr, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
        ctx.lineTo(x, y + rr);
        ctx.quadraticCurveTo(x, y, x + rr, y);
        ctx.closePath();
    },

    _drawEgo(ctx, sm, timestamp) {
        const engaged = sm.selfdriveState?.enabled || false;
        const r = this.EGO_RADIUS * this._scale;
        const markerY = this._egoY;

        // Winning blue when engaged, gray when not
        const markerColor = engaged ? '#0066ff' : '#666666';
        const glowColor = '255, 255, 255';

        if (engaged) {
            // Outward expanding rings effect
            for (let i = 0; i < this.EGO_RING_COUNT; i++) {
                const rawPhase = ((timestamp + i * (this.EGO_RING_DURATION / this.EGO_RING_COUNT)) % this.EGO_RING_DURATION) / this.EGO_RING_DURATION;
                const phase = 1 - Math.pow(1 - rawPhase, 2);
                const ringRadius = r * (this.EGO_RING_START + phase * this.EGO_RING_EXPAND);
                const opacity = this.EGO_RING_OPACITY * Math.pow(1 - rawPhase, this.EGO_RING_FADE_POW);

                if (opacity > 0.02) {
                    ctx.beginPath();
                    ctx.ellipse(this._egoX, markerY, ringRadius, ringRadius * this.SHADOW_ELLIPSE_Y, 0, 0, Math.PI * 2);
                    ctx.strokeStyle = `rgba(${glowColor},${opacity.toFixed(2)})`;
                    ctx.lineWidth = (this.EGO_RING_WIDTH_START - phase * this.EGO_RING_WIDTH_END) * this._scale;
                    ctx.stroke();
                }
            }
        }

        // Floating shadow — sits below the marker, wider and flatter
        // than the marker itself so the eye reads it as a projected
        // shadow on the road. Marker doesn't move.
        const shadowY = markerY + r * this.EGO_SHADOW_OFFSET_Y;
        if (this._egoShadowCanvas) {
            const sw = r * this.EGO_SHADOW_SCALE_X * 2;
            const sh = r * this.EGO_SHADOW_SCALE_Y * 2;
            ctx.save();
            ctx.globalAlpha = this.EGO_SHADOW_ALPHA;
            ctx.drawImage(this._egoShadowCanvas, this._egoX - sw / 2, shadowY - sh / 2, sw, sh);
            ctx.restore();
        }

        // Marker dot (like lead car)
        ctx.beginPath();
        ctx.ellipse(this._egoX, markerY, r, r * this.SHADOW_ELLIPSE_Y, 0, 0, Math.PI * 2);
        ctx.fillStyle = markerColor;
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2 * this._scale;
        ctx.stroke();

        // Center dot
        ctx.beginPath();
        ctx.ellipse(this._egoX, markerY, r * this.EGO_DOT_X, r * this.EGO_DOT_Y, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
    }
};

window.ModelRenderer = ModelRenderer;
