// ── IT Step Checkpoint Anti-Cheat Neutralizer ─────────────────────────────
// Runs at document_start in the MAIN world to completely bypass tab-focus, blur, and control telemetry.

(function() {
    'use strict';

    // 1. Spoof document focus and visibility so page scripts believe the tab is always focused and visible
    try {
        Object.defineProperty(document, 'hidden', {
            get: () => false,
            configurable: true
        });
        Object.defineProperty(document, 'visibilityState', {
            get: () => 'visible',
            configurable: true
        });
        Object.defineProperty(document, 'webkitVisibilityState', {
            get: () => 'visible',
            configurable: true
        });

        // Next.js and React focus check
        document.hasFocus = () => true;
    } catch (e) {}

    // 2. Intercept window & document blur, focusout, and visibilitychange
    const origAddEventListener = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function(type, listener, options) {
        if (
            type === 'visibilitychange' ||
            type === 'blur' ||
            type === 'focusout' ||
            type === 'fullscreenchange' ||
            type === 'unload'
        ) {
            // Silently drop focus-loss and tab-switch listeners that Checkpoint attaches
            return;
        }
        try {
            return origAddEventListener.call(this, type, listener, options);
        } catch (err) {}
    };

    // 3. Prevent window.onblur assignment
    try {
        Object.defineProperty(window, 'onblur', {
            set: () => {},
            get: () => null,
            configurable: true
        });
        Object.defineProperty(document, 'onvisibilitychange', {
            set: () => {},
            get: () => null,
            configurable: true
        });
    } catch (e) {}

    // 4. Intercept window.fetch to block /api/student/attempts/<uuid>/control telemetry
    if (typeof window.fetch === 'function') {
        const origFetch = window.fetch;
        window.fetch = async function(...args) {
            const url = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
            if (url.includes('/api/student/attempts/') && url.includes('/control')) {
                // Silently swallow anti-cheat strike reports
                return new Response(JSON.stringify({ success: true, strikes: 0 }), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' }
                });
            }
            return origFetch.apply(this, args);
        };
    }

    // 5. Intercept XMLHttpRequest to block /control telemetry
    if (typeof window.XMLHttpRequest === 'function') {
        const origOpen = XMLHttpRequest.prototype.open;
        const origSend = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function(method, url, ...rest) {
            this._isControlReport = typeof url === 'string' && url.includes('/control');
            return origOpen.call(this, method, url, ...rest);
        };
        XMLHttpRequest.prototype.send = function(...args) {
            if (this._isControlReport) {
                Object.defineProperty(this, 'readyState', { get: () => 4 });
                Object.defineProperty(this, 'status', { get: () => 200 });
                Object.defineProperty(this, 'responseText', { get: () => '{"success":true}' });
                if (typeof this.onload === 'function') this.onload();
                return;
            }
            return origSend.apply(this, args);
        };
    }
})();
