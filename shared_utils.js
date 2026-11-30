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
    document.querySelectorAll('.ai-stealth, .ai-stealth-ghost, .ai-stealth-bold, .ai-stealth-italic, .ai-stealth[title]').forEach(el => {
        el.classList.remove(
            'ai-stealth',
            'ai-stealth-bold',
            'ai-stealth-italic',
            'ai-stealth-ghost'
        );
        el.style.removeProperty('cursor');

        // Remove steps title if injected
        const titleVal = el.getAttribute('title') || '';
        if (titleVal.startsWith('[Steps]')) {
            el.removeAttribute('title');
        }

        // Cancel any pending hover timer
        if (el._hoverTimer) {
            clearTimeout(el._hoverTimer);
            el._hoverTimer = null;
        }

        if (el._aiStepsOver) {
            el.removeEventListener('mouseenter', el._aiStepsOver);
            el.removeEventListener('mouseleave', el._aiStepsOut);
            delete el._aiStepsOver;
            delete el._aiStepsOut;
        }
    });

    // Remove any ghost steps and hints across the document
    document.querySelectorAll('.ai-steps-ghost, .ai-match-hint, .ai-fill-hint').forEach(s => s.remove());

    // Restore any modified select <option> labels and input placeholders
    document.querySelectorAll('option[data-ai-orig]').forEach(opt => {
        opt.textContent = opt.getAttribute('data-ai-orig');
        opt.removeAttribute('data-ai-orig');
    });
    document.querySelectorAll('input[data-ai-orig-placeholder]').forEach(inp => {
        inp.setAttribute('placeholder', inp.getAttribute('data-ai-orig-placeholder'));
        inp.removeAttribute('data-ai-orig-placeholder');
    });
}

// ── Reliable Clipboard Helper ─────────────────────────────────────────────────
let _pendingClipboardText = null;
let _pendingCopyAttached = false;

function _fallbackExecCopy(text) {
    try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;left:-9999px;top:-9999px;opacity:0;';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
    } catch (e) {
        return false;
    }
}

function _attachGestureCopy() {
    if (_pendingCopyAttached) return;
    _pendingCopyAttached = true;

    const handler = () => {
        if (_pendingClipboardText !== null) {
            const txt = _pendingClipboardText;
            _pendingClipboardText = null;
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(txt).catch(() => _fallbackExecCopy(txt));
            } else {
                _fallbackExecCopy(txt);
            }
        }
        document.removeEventListener('pointerdown', handler, true);
        document.removeEventListener('keydown', handler, true);
        _pendingCopyAttached = false;
    };

    document.addEventListener('pointerdown', handler, true);
    document.addEventListener('keydown', handler, true);
}

/**
 * Copies text to clipboard reliably, falling back to execCommand and next-gesture copy
 * if the document is currently unfocused.
 */
function copyToClipboardStealth(text) {
    if (!text) return;

    const tryFallbackOrQueue = () => {
        if (!_fallbackExecCopy(text)) {
            _pendingClipboardText = text;
            _attachGestureCopy();
        }
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).catch(() => {
            tryFallbackOrQueue();
        });
    } else {
        tryFallbackOrQueue();
    }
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
    if (!chrome.runtime?.id) return;

    chrome.storage.local.get(['panicMode'], (data) => {
        const nextMode = !data.panicMode;
        chrome.storage.local.set({ panicMode: nextMode }, () => {
            if (nextMode) {
                // Instantly scrub DOM
                scrubAllEvidence();
            } else {
                // Un-panic: reapply highlights if answer is cached
                if (typeof reapplyCurrentAnswer === 'function') {
                    reapplyCurrentAnswer();
                }
            }
        });
    });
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
 * Strictly verifies panicMode before revealing steps.
 */
function _injectStepsWithHoverDelay(el, steps) {
    if (!steps || !el) return;

    el._aiStepsOver = () => {
        if (el._hoverTimer) clearTimeout(el._hoverTimer);

        el._hoverTimer = setTimeout(() => {
            chrome.storage.local.get(['panicMode', 'showSteps'], (data) => {
                // NEVER reveal steps if panic mode is active or steps disabled
                if (data.panicMode || data.showSteps === false) return;

                el.setAttribute('title', `[Steps] ${steps}`);
                if (!el.querySelector('.ai-steps-ghost')) {
                    const span = document.createElement('span');
                    span.className = 'ai-steps-ghost';
                    span.textContent = ` (${steps})`;
                    el.appendChild(span);
                }
            });
        }, 5000); // exactly 5 seconds
    };

    el._aiStepsOut = () => {
        if (el._hoverTimer) {
            clearTimeout(el._hoverTimer);
            el._hoverTimer = null;
        }
        const curTitle = el.getAttribute('title') || '';
        if (curTitle.startsWith('[Steps]')) {
            el.removeAttribute('title');
        }
        el.querySelectorAll('.ai-steps-ghost').forEach(s => s.remove());
    };

    el.addEventListener('mouseenter', el._aiStepsOver);
    el.addEventListener('mouseleave', el._aiStepsOut);
}
