// ============================================
// ScreenObserver - Centralized Screen Dimension Management
// ============================================
// Handles canvas resize, UI scaling, and responsive breakpoints

const ScreenObserver = {
    // Breakpoint definitions (mobile-first)
    BREAKPOINTS: {
        xs: 0,      // Phone portrait
        sm: 480,    // Phone landscape
        md: 768,    // Tablet
        lg: 1024,   // Desktop
        xl: 1280    // Large desktop
    },

    // Reference dimensions for scaling
    REF_WIDTH: 1920,
    REF_HEIGHT: 1080,

    // State
    _width: 0,
    _height: 0,
    _scale: 1,
    _breakpoint: 'md',
    _orientation: 'landscape',
    _pixelRatio: 1,
    _subscribers: [],
    _resizeTimeout: null,
    _initialized: false,
    _resizeHandler: null,
    _orientationHandler: null,
    _fullscreenHandler: null,

    // Initialize the observer
    init() {
        if (this._initialized) return;
        this._initialized = true;

        this._update();

        this._resizeHandler = () => this._onResize();
        this._orientationHandler = () => setTimeout(() => this._onResize(), 100);
        this._fullscreenHandler = () => this._onResize();

        window.addEventListener('resize', this._resizeHandler);
        window.addEventListener('orientationchange', this._orientationHandler);
        document.addEventListener('fullscreenchange', this._fullscreenHandler);

        console.log('[ScreenObserver] Initialized:', this.getState());
    },

    // Subscribe to dimension changes
    subscribe(callback) {
        if (typeof callback === 'function') {
            this._subscribers.push(callback);
            // Immediately call with current state
            callback(this.getState());
        }
        return () => this.unsubscribe(callback);
    },

    // Unsubscribe from changes
    unsubscribe(callback) {
        this._subscribers = this._subscribers.filter(cb => cb !== callback);
    },

    // Get current state
    getState() {
        return {
            width: this._width,
            height: this._height,
            scale: this._scale,
            breakpoint: this._breakpoint,
            orientation: this._orientation,
            pixelRatio: this._pixelRatio,
            isPortrait: this._orientation === 'portrait',
            isLandscape: this._orientation === 'landscape',
            isMobile: this._breakpoint === 'xs' || this._breakpoint === 'sm',
            isTablet: this._breakpoint === 'md',
            isDesktop: this._breakpoint === 'lg' || this._breakpoint === 'xl'
        };
    },

    // Private: Handle resize with debounce
    _onResize() {
        if (this._resizeTimeout) {
            clearTimeout(this._resizeTimeout);
        }
        this._resizeTimeout = setTimeout(() => {
            this._update();
            this._notify();
        }, 50); // 50ms debounce
    },

    // Private: Update dimensions
    _update() {
        this._width = window.innerWidth;
        this._height = window.innerHeight;
        this._pixelRatio = window.devicePixelRatio || 1;

        // Calculate scale based on height (most consistent for HUD)
        this._scale = this._height / this.REF_HEIGHT;

        // Determine orientation
        this._orientation = this._width > this._height ? 'landscape' : 'portrait';

        // Determine breakpoint
        this._breakpoint = 'xs';
        for (const [bp, minWidth] of Object.entries(this.BREAKPOINTS)) {
            if (this._width >= minWidth) {
                this._breakpoint = bp;
            }
        }
    },

    // Private: Notify all subscribers
    _notify() {
        const state = this.getState();
        this._subscribers.forEach(callback => {
            try {
                callback(state);
            } catch (e) {
                console.error('[ScreenObserver] Subscriber error:', e);
            }
        });
    },

    // Cleanup
    destroy() {
        this._subscribers = [];
        if (this._resizeTimeout) {
            clearTimeout(this._resizeTimeout);
            this._resizeTimeout = null;
        }
        if (this._resizeHandler) {
            window.removeEventListener('resize', this._resizeHandler);
            this._resizeHandler = null;
        }
        if (this._orientationHandler) {
            window.removeEventListener('orientationchange', this._orientationHandler);
            this._orientationHandler = null;
        }
        if (this._fullscreenHandler) {
            document.removeEventListener('fullscreenchange', this._fullscreenHandler);
            this._fullscreenHandler = null;
        }
        this._initialized = false;
    }
};

// Auto-initialize
ScreenObserver.init();

// Export
window.ScreenObserver = ScreenObserver;
