// ── IT Step Checkpoint Content Script ───────────────────────────────────────
// Depends on: shared_utils.js (loaded first via manifest)

const sysLog = createSysLog('Checkpoint');

let isAnalyzing = false;
let hasAnsweredCurrentQuestion = false;
let lastQuestionText = "";
let lastLogState = "";
let scanInterval = null;
let currentAnswerData = null;
let errorCooldownUntil = 0;

sysLog("IT Step Checkpoint content script loaded at: " + window.location.href);

// ── Message listener from popup and background ──────────────────────────────
try {
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.type === "SCRUB_EVIDENCE") {
            sysLog("Scrubbing UI evidence.");
            scrubAllEvidence();
            document.querySelectorAll('.ai-match-hint, .ai-fill-hint').forEach(el => el.remove());
        } else if (request.type === "RESTORE_HIGHLIGHTS") {
            sysLog("Restoring cached answer highlights.");
            reapplyCurrentAnswer();
        } else if (request.type === "TRIGGER_SOLVE") {
            sysLog("Manual solve triggered from popup.");
            if (currentAnswerData && currentAnswerData.questionText === getCurrentQuestionText()) {
                reapplyCurrentAnswer();
            } else {
                hasAnsweredCurrentQuestion = false;
                triggerCheckpointAnalysis();
            }
        }
    });
} catch (e) {}

// ── Manual trigger via Shift+A ───────────────────────────────────────────────
document.addEventListener('keydown', (e) => {
    if (e.shiftKey && e.code === 'KeyA' && !isAnalyzing) {
        if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') {
            return;
        }

        chrome.storage.local.get(['panicMode', 'masterEnabled', 'extensionEnabled', 'platformCheckpoint'], (data) => {
            if (data.masterEnabled === false || data.extensionEnabled === false) return;

            if (data.panicMode) {
                chrome.storage.local.set({ panicMode: false }, () => {
                    if (currentAnswerData && currentAnswerData.questionText === getCurrentQuestionText()) {
                        reapplyCurrentAnswer();
                    } else {
                        hasAnsweredCurrentQuestion = false;
                        triggerCheckpointAnalysis();
                    }
                });
                return;
            }

            if (data.platformCheckpoint === false) return;

            sysLog("Manual trigger (Shift+A) activated.");
            if (currentAnswerData && currentAnswerData.questionText === getCurrentQuestionText()) {
                reapplyCurrentAnswer();
            } else {
                hasAnsweredCurrentQuestion = false;
                triggerCheckpointAnalysis();
            }
        });
    }
});

function getCurrentQuestionText() {
    const qElem = document.querySelector(
        'main.attempt-guard section p.whitespace-pre-line, main section div.rounded-2xl p.whitespace-pre-line, p.whitespace-pre-line.text-justify'
    );
    const numElem = document.querySelector('div.flex.justify-between.text-sm.text-slate-400 > span');
    const num = numElem ? numElem.textContent.trim() : '';
    const text = qElem ? (qElem.innerText || qElem.textContent || '').trim() : '';
    return num ? `${num}: ${text}` : text;
}

function reapplyCurrentAnswer() {
    if (currentAnswerData && currentAnswerData.answer) {
        applyCheckpointFormatting(currentAnswerData.answer, currentAnswerData.steps);
    }
}

// ── Main Scanner ─────────────────────────────────────────────────────────────
function scanForCheckpointTest() {
    try {
        if (!chrome.runtime?.id) {
            if (scanInterval) clearInterval(scanInterval);
            return;
        }

        chrome.storage.local.get(['panicMode', 'extensionEnabled', 'platformCheckpoint'], (data) => {
            if (chrome.runtime.lastError) return;

            // Master extension switch OFF or panic mode active
            if (data.extensionEnabled === false || data.panicMode || data.platformCheckpoint === false) {
                if (lastLogState !== "paused") {
                    sysLog("Scanning paused (extension disabled, panic mode, or platform off).");
                    lastLogState = "paused";
                }
                return;
            }

            const url = window.location.href;
            if (!url.includes('/student/attempt/')) return;
            if (Date.now() < errorCooldownUntil) return;

            const currentQuestionText = getCurrentQuestionText();
            const optionLabels = getOptionElements();
            const selects = getMatchingSelects();
            const fillInput = getFillInput();

            const hasInteractiveElements = optionLabels.length >= 2 || selects.length > 0 || fillInput !== null;

            // Detect question change
            if (currentQuestionText && currentQuestionText !== lastQuestionText && currentQuestionText.length > 2) {
                sysLog(`New question detected: "${currentQuestionText.substring(0, 35)}..."`);
                lastQuestionText = currentQuestionText;
                hasAnsweredCurrentQuestion = false;
                currentAnswerData = null;
                scrubAllEvidence();
                document.querySelectorAll('.ai-match-hint, .ai-fill-hint').forEach(el => el.remove());
            }

            if (currentQuestionText !== '' && hasInteractiveElements && !isAnalyzing && !hasAnsweredCurrentQuestion) {
                setTimeout(() => {
                    if (!isAnalyzing && !hasAnsweredCurrentQuestion) {
                        triggerCheckpointAnalysis();
                    }
                }, 800);
            }
        });
    } catch (err) {}
}

// ── DOM Element Finders ──────────────────────────────────────────────────────
function getOptionElements() {
    const labels = Array.from(document.querySelectorAll('main section ul.space-y-2 > li label, main.attempt-guard label.cursor-pointer'));
    return labels.filter(el => el.offsetParent !== null);
}

function getMatchingSelects() {
    return Array.from(document.querySelectorAll('main section ul.space-y-2 select, main.attempt-guard select'));
}

function getFillInput() {
    return document.querySelector('p.whitespace-pre-line input, main.attempt-guard section input.w-32, main input[inputmode="decimal"]');
}

// ── Request AI Analysis ──────────────────────────────────────────────────────
function triggerCheckpointAnalysis() {
    if (isAnalyzing) return;
    isAnalyzing = true;
    sysLog("Capturing screen for IT Step Checkpoint analysis...");

    chrome.runtime.sendMessage({ type: "REQUEST_SCREENSHOT_ANALYSIS", platform: "checkpoint" }, (response) => {
        isAnalyzing = false;

        if (chrome.runtime.lastError) {
            sysLog("Connection error: " + chrome.runtime.lastError.message);
            errorCooldownUntil = Date.now() + 5000;
            return;
        }

        chrome.storage.local.get(['panicMode', 'extensionEnabled'], (data) => {
            if (data.extensionEnabled === false) return;

            if (response && response.winningColor) {
                sysLog(`AI response: ${response.winningColor}`);
                currentAnswerData = {
                    answer: response.winningColor,
                    steps: response.steps || '',
                    questionText: getCurrentQuestionText()
                };

                if (!data.panicMode) {
                    applyCheckpointFormatting(response.winningColor, response.steps);
                    hasAnsweredCurrentQuestion = true;
                }
            } else if (response && response.error) {
                sysLog("AI Error: " + response.error);
                errorCooldownUntil = Date.now() + 6000;
            }
        });
    });
}

// ── React Native Input Setters (Prevents Next.js state loss) ─────────────────
function setReactInputValue(inputEl, val) {
    try {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        if (setter) setter.call(inputEl, val);
        else inputEl.value = val;
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
        inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (e) {
        inputEl.value = val;
    }
}

function setReactSelectValue(selectEl, val) {
    try {
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
        if (setter) setter.call(selectEl, val);
        else selectEl.value = val;
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
    } catch (e) {
        selectEl.value = val;
    }
}

// ── Apply Stealth Styles to Checkpoint Elements ──────────────────────────────
function applyCheckpointFormatting(resultStr, steps) {
    if (!resultStr) return;

    chrome.storage.local.get(['autoFillInputs'], (cfg) => {
        const shouldAutoFill = Boolean(cfg.autoFillInputs);

        const optionLabels = getOptionElements();
        const selects = getMatchingSelects();
        const fillInput = getFillInput();

        // Clean previous hints
        document.querySelectorAll('.ai-match-hint, .ai-fill-hint').forEach(el => el.remove());

        // 1. Single / Multiple choice by index (e.g., "1" or "1,3")
        if (optionLabels.length > 0 && /^[\d,\s]+$/.test(resultStr)) {
            const indices = resultStr.split(',')
                .map(s => parseInt(s.trim(), 10))
                .filter(n => !isNaN(n) && n >= 1 && n <= optionLabels.length);

            if (indices.length > 0) {
                sysLog(`Highlighting Checkpoint option(s): ${indices.join(', ')}`);
                indices.forEach(idx => {
                    const targetEl = optionLabels[idx - 1];
                    if (targetEl) {
                        applyStealthStyles(targetEl, steps);
                    }
                });
                return;
            }
        }

        // 2. Matching questions (e.g., "1:B; 2:A; 3:D; 4:C" or "1:2; 2:1")
        if (selects.length > 0 && resultStr.includes(':')) {
            sysLog(`Applying matching guidance: ${resultStr}`);
            const pairs = resultStr.split(';').map(s => s.trim()).filter(s => s.includes(':'));
            pairs.forEach(pair => {
                const [rowRaw, valRaw] = pair.split(':').map(s => s.trim().toUpperCase());
                const rowIdx = parseInt(rowRaw, 10);
                if (!isNaN(rowIdx) && rowIdx >= 1 && rowIdx <= selects.length) {
                    const sel = selects[rowIdx - 1];
                    if (sel) {
                        const rowLi = sel.closest('li') || sel.parentElement;

                        // Add subtle ghost hint badge next to the select
                        const hint = document.createElement('span');
                        hint.className = 'ai-match-hint';
                        hint.style.cssText = 'font-weight: 700; opacity: 0.6; margin-left: 8px; font-size: 12px; pointer-events: none;';
                        hint.textContent = `[→ ${valRaw}]`;
                        sel.parentElement.appendChild(hint);

                        // If user enabled auto-fill in popup, use React native setter
                        if (shouldAutoFill) {
                            const opt = Array.from(sel.options).find(o => o.value.toUpperCase() === valRaw || o.text.toUpperCase() === valRaw);
                            if (opt) {
                                setReactSelectValue(sel, opt.value);
                            }
                        }

                        applyStealthStyles(rowLi, steps);
                    }
                }
            });
            return;
        }

        // 3. Fill-in-the-blank input
        if (fillInput) {
            sysLog("Guidance for fill-in-the-blank: " + resultStr);

            // Always copy to clipboard for safe manual pasting (Ctrl+V)
            try {
                navigator.clipboard.writeText(resultStr);
                sysLog("Copied answer to clipboard: " + resultStr);
            } catch (e) {}

            // Add subtle ghost hint badge next to input
            const hint = document.createElement('span');
            hint.className = 'ai-fill-hint';
            hint.style.cssText = 'font-size: 11px; opacity: 0.55; margin-left: 6px; font-weight: 600; pointer-events: none;';
            hint.textContent = `(${resultStr})`;
            if (fillInput.parentElement) {
                fillInput.parentElement.appendChild(hint);
            }

            // If user explicitly enabled auto-fill, use React native setter
            if (shouldAutoFill) {
                setReactInputValue(fillInput, resultStr);
            }

            applyStealthStyles(fillInput, steps);
            return;
        }

        // 4. Fallback letter match for option labels (A -> 1, B -> 2, etc.)
        if (optionLabels.length > 0) {
            const letterMap = { 'A': 1, 'B': 2, 'C': 3, 'D': 4, 'E': 5, 'А': 1, 'Б': 2, 'В': 3, 'Г': 4, 'Д': 5 };
            const trimmed = resultStr.trim().toUpperCase();
            if (letterMap[trimmed] && optionLabels[letterMap[trimmed] - 1]) {
                applyStealthStyles(optionLabels[letterMap[trimmed] - 1], steps);
            }
        }
    });
}

// ── Polling Loop ─────────────────────────────────────────────────────────────
scanInterval = setInterval(scanForCheckpointTest, 1000);
