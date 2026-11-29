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
 * Applies the stealth formatting to a target DOM element.
 * Only keeps: subtle bold, italic, and ghost cursor.
 * Steps are toggleable and only appear after hovering for at least 5 seconds.
 */
function applyStealthStyles(targetEl, steps) {
    if (!targetEl) return;

    chrome.storage.local.get(
        ['styleBold', 'styleItalic', 'styleGhost', 'showSteps', 'cursorStyle'],
        (data) => {
            if (chrome.runtime.lastError) return;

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
