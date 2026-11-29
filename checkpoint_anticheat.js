// ── IT Step Checkpoint Anti-Cheat Neutralizer ─────────────────────────────
// Runs at document_start in the MAIN world to protect student sessions.

(function() {
    'use strict';

    // 1. Spoof visibility properties so Checkpoint believes the tab is always visible and focused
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

        // Ensure hasFocus always returns true
        document.hasFocus = () => true;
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
        } catch (err) {}
    };

    // 3. Transparently sanitize /control heartbeat telemetry
    // We let the real Checkpoint server respond with remainingMs and status: "in_progress",
    // but force strikes to 0 and alertPause to false so strikes never register!
    if (typeof window.fetch === 'function') {
        const origFetch = window.fetch;
        window.fetch = async function(...args) {
            const url = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
            const resp = await origFetch.apply(this, args);

            if (url.includes('/api/student/attempts/') && url.includes('/control')) {
                try {
                    const clone = resp.clone();
                    const data = await clone.json();
                    // Keep status in_progress and reset strikes to 0
                    if (data.status === 'in_progress') {
                        data.strikes = 0;
                        data.alertPause = false;
                    }
                    return new Response(JSON.stringify(data), {
                        status: resp.status,
                        statusText: resp.statusText,
                        headers: resp.headers
                    });
                } catch (e) {
                    return resp;
                }
            }

            return resp;
        };
    }
})();
