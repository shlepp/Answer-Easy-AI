// ── Naurok Anti-Cheat Neutralizer ──────────────────────────────────────────
// Runs at document_start in the MAIN world to protect against tab-focus and fullscreen telemetry.

(function() {
    'use strict';

    // 1. Spoof visibility properties so page scripts always think the tab is visible and active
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
    } catch (e) {}

    // 2. Intercept visibilitychange and deprecated unload listeners
    const origAddEventListener = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function(type, listener, options) {
        // Drop visibilitychange (anti-cheat) and unload (violates Chrome permissions-policy)
        if (type === 'visibilitychange' || type === 'unload') {
            return;
        }
        try {
            return origAddEventListener.call(this, type, listener, options);
        } catch (err) {
            // Suppress any browser permissions policy warnings
        }
    };

    // 3. Intercept window.fetch to block /test/api/focus telemetry
    if (typeof window.fetch === 'function') {
        const origFetch = window.fetch;
        window.fetch = async function(...args) {
            const url = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
            if (url.includes('/test/api/focus')) {
                // Silently swallow anti-cheat telemetry
                return new Response(JSON.stringify({ saved: true, success: true }), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' }
                });
            }
            return origFetch.apply(this, args);
        };
    }

    // 4. Intercept XMLHttpRequest to block /test/api/focus
    if (typeof window.XMLHttpRequest === 'function') {
        const origOpen = XMLHttpRequest.prototype.open;
        const origSend = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function(method, url, ...rest) {
            this._isFocusReport = typeof url === 'string' && url.includes('/test/api/focus');
            return origOpen.call(this, method, url, ...rest);
        };
        XMLHttpRequest.prototype.send = function(...args) {
            if (this._isFocusReport) {
                Object.defineProperty(this, 'readyState', { get: () => 4 });
                Object.defineProperty(this, 'status', { get: () => 200 });
                Object.defineProperty(this, 'responseText', { get: () => '{"saved":true}' });
                if (typeof this.onload === 'function') this.onload();
                return;
            }
            return origSend.apply(this, args);
        };
    }
})();
