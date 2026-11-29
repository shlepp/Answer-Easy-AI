// ── Shared Utilities ──────────────────────────────────────────────────────────
// Loaded before every platform-specific content script via manifest.json.

/**
 * Creates a prefixed logger that forwards messages to the background service worker.
 */
function createSysLog(prefix) {
    return function sysLog(msg) {
        try {
            if (chrome.runtime?.id) {
                chrome.runtime.sendMessage({ type: 'LOG', message: `[${prefix}] ${msg}` });
            }
        } catch (e) {
            // Extension context invalidated
        }
    };
}

/**
 * Removes all AI-injected stealth classes and inline styles from the page.
 */
function scrubAllEvidence() {
    document.querySelectorAll('.ai-stealth, .ai-stealth-ghost, .ai-stealth-bold, .ai-stealth-italic').forEach(el => {
        el.classList.remove(
            'ai-stealth',
            'ai-stealth-bold',
            'ai-stealth-italic',
            'ai-stealth-ghost'
        );
        el.style.removeProperty('cursor');
        el.removeAttribute('title');

        if (el._aiStepsOver) {
            el.removeEventListener('mouseenter', el._aiStepsOver);
            el.removeEventListener('mouseleave', el._aiStepsOut);
            delete el._aiStepsOver;
            delete el._aiStepsOut;
        }
    });

    // Remove any ghost steps spans
    document.querySelectorAll('.ai-steps-ghost').forEach(s => s.remove());
}

/**
 * In-Page Direct Panic Listener
 * Captures Ctrl+Shift+X across English, Ukrainian, and Cyrillic keyboard layouts,
 * plus emergency 3x Escape keypress.
 */
let _escPressCount = 0;
let _escResetTimer = null;

window.addEventListener('keydown', (e) => {
    // 1. Triple-tap Escape emergency trigger
    if (e.key === 'Escape') {
        _escPressCount++;
        if (_escResetTimer) clearTimeout(_escResetTimer);
        _escResetTimer = setTimeout(() => { _escPressCount = 0; }, 800);
        if (_escPressCount >= 3) {
            _triggerPanicDirectly();
            _escPressCount = 0;
            return;
        }
    }

    // 2. Ctrl+Shift+X or Cmd+Shift+X (handles both key 'x', 'X', and Ukrainian 'ч', 'Ч')
    const isModifier = e.ctrlKey || e.metaKey;
    const isShift = e.shiftKey;
    const isX = e.code === 'KeyX' || e.key === 'x' || e.key === 'X' || e.key === 'ч' || e.key === 'Ч';

    if (isModifier && isShift && isX) {
        e.preventDefault();
        e.stopPropagation();
        _triggerPanicDirectly();
    }
}, true); // useCapture = true ensures it runs before any website listeners

function _triggerPanicDirectly() {
    // Synchronously scrub DOM immediately
    scrubAllEvidence();

    if (chrome.runtime?.id) {
        chrome.storage.local.get(['panicMode'], (data) => {
            const nextMode = !data.panicMode;
            chrome.storage.local.set({ panicMode: nextMode });
        });
        chrome.runtime.sendMessage({ type: 'TOGGLE_PANIC_FROM_PAGE' });
    }
}

/**
 * Applies the stealth formatting to a target DOM element.
 * Zero layout shifts: strictly no padding, margin, or dimension changes.
 */
function applyStealthStyles(targetEl, steps) {
    if (!targetEl) return;

    chrome.storage.local.get(
        ['styleBold', 'styleItalic', 'styleGhost', 'showSteps', 'cursorStyle', 'panicMode'],
        (data) => {
            if (chrome.runtime.lastError || data.panicMode) return;

            // Apply selected stealth styles
            if (data.styleBold !== false) {
                targetEl.classList.add('ai-stealth-bold');
            }
            if (data.styleItalic) {
                targetEl.classList.add('ai-stealth-italic');
            }
            if (data.styleGhost) {
                targetEl.classList.add('ai-stealth-ghost');
                targetEl.style.setProperty('cursor', data.cursorStyle || 'default', 'important');
            }

            targetEl.classList.add('ai-stealth');

            // Steps display: toggleable, 5-second hover requirement
            const stepsEnabled = data.showSteps !== false;
            if (steps && stepsEnabled) {
                _injectStepsWithHoverDelay(targetEl, steps);
            }
        }
    );
}

/**
 * Displays AI steps ONLY if the cursor hovers continuously for >= 5 seconds.
 */
function _injectStepsWithHoverDelay(el, steps) {
    if (!steps || !el) return;

    let hoverTimer = null;

    el._aiStepsOver = () => {
        if (hoverTimer) clearTimeout(hoverTimer);
        hoverTimer = setTimeout(() => {
            el.setAttribute('title', `[Steps] ${steps}`);
            if (!el.querySelector('.ai-steps-ghost')) {
                const span = document.createElement('span');
                span.className = 'ai-steps-ghost';
                span.textContent = ` (${steps})`;
                el.appendChild(span);
            }
        }, 5000); // exactly 5 seconds
    };

    el._aiStepsOut = () => {
        if (hoverTimer) {
            clearTimeout(hoverTimer);
            hoverTimer = null;
        }
        el.removeAttribute('title');
        el.querySelectorAll('.ai-steps-ghost').forEach(s => s.remove());
    };

    el.addEventListener('mouseenter', el._aiStepsOver);
    el.addEventListener('mouseleave', el._aiStepsOut);
}
