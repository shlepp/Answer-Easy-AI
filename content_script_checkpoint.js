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
    if (e.shiftKey && e.code === 'KeyA') {
        if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'TEXTAREA') {
            return;
        }
        if (isAnalyzing) {
            sysLog("⏳ Already analyzing current question, please wait...");
            return;
        }

        chrome.storage.local.get(['panicMode', 'masterEnabled', 'extensionEnabled', 'platformCheckpoint'], (data) => {
            if (data.masterEnabled === false || data.extensionEnabled === false) {
                sysLog("⏸️ Shift+A ignored: Extension Master Switch is OFF.");
                return;
            }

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

            if (data.platformCheckpoint === false) {
                sysLog("⏸️ Shift+A ignored: IT Step platform is disabled in popup.");
                return;
            }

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

    let text = '';
    if (qElem) {
        // Clone and strip interactive/injected elements so adding "·" to <option> or typing in <input>
        // NEVER changes the question text and triggers an infinite re-solve loop!
        const clone = qElem.cloneNode(true);
        clone.querySelectorAll('select, input, textarea, .ai-steps-ghost, .ai-match-hint, .ai-fill-hint').forEach(el => el.remove());
        text = (clone.textContent || '').replace(/\s+/g, ' ').trim();
    }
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
            const fillInputs = getFillInputs();

            const hasInteractiveElements = optionLabels.length >= 2 || selects.length > 0 || fillInputs.length > 0;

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

function getFillInputs() {
    const inputs = Array.from(document.querySelectorAll(
        'main.attempt-guard section input:not([type="radio"]):not([type="checkbox"]), p.whitespace-pre-line input, main input[inputmode="decimal"]'
    ));
    return [...new Set(inputs)].filter(el => el.offsetParent !== null);
}

// ── DOM Context Extractor (Handles tall tasks & closed <select> dropdowns) ──
function extractCheckpointContext() {
    try {
        const card = document.querySelector('main.attempt-guard section div.rounded-2xl, main section');
        if (!card) return '';

        let parts = [];
        // Get full question & options text
        const text = (card.innerText || card.textContent || '').trim();
        if (text) parts.push(text.slice(0, 2500));

        // Extract all <select> dropdown options so AI can see inside closed dropdowns!
        const selects = getMatchingSelects();
        if (selects.length > 0) {
            selects.forEach((sel, idx) => {
                const opts = Array.from(sel.options)
                    .map(o => o.textContent.replace(/\s*·$/, '').trim())
                    .filter(t => t && t !== '—' && t !== '...');
                if (opts.length > 0) {
                    parts.push(`Dropdown ${idx + 1} options: [${opts.join(' | ')}]`);
                }
            });
        }

        return parts.join('\n');
    } catch (e) {
        return '';
    }
}

// ── Request AI Analysis ──────────────────────────────────────────────────────
function triggerCheckpointAnalysis() {
    if (isAnalyzing) return;
    isAnalyzing = true;
    sysLog("🤔 AI thinking... (Capturing screen + DOM context)");

    // Safety guard (45s > background's 35s timeout) so it never fires mid-request
    const safetyTimer = setTimeout(() => {
        if (isAnalyzing) {
            isAnalyzing = false;
            sysLog("⚠️ Analysis timed out waiting for background worker.");
        }
    }, 45000);

    const startedForQuestion = getCurrentQuestionText();
    const pageContext = extractCheckpointContext();

    chrome.runtime.sendMessage({
        type: "REQUEST_SCREENSHOT_ANALYSIS",
        platform: "checkpoint",
        pageContext
    }, (response) => {
        clearTimeout(safetyTimer);
        isAnalyzing = false;

        if (chrome.runtime.lastError) {
            sysLog("Connection error: " + chrome.runtime.lastError.message);
            errorCooldownUntil = Date.now() + 5000;
            return;
        }

        // If user switched to a different question while AI was thinking, discard stale response
        if (getCurrentQuestionText() !== startedForQuestion) {
            sysLog("⏭️ Discarded stale AI response (question changed while thinking).");
            return;
        }

        chrome.storage.local.get(['panicMode', 'extensionEnabled'], (data) => {
            if (data.extensionEnabled === false) return;

            if (response && response.winningColor) {
                sysLog(`AI response: ${response.winningColor}`);
                currentAnswerData = {
                    answer: response.winningColor,
                    steps: response.steps || '',
                    questionText: startedForQuestion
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

    chrome.storage.local.get(['autoFillInputs', 'autoCopyClipboard'], (cfg) => {
        const shouldAutoFill = Boolean(cfg.autoFillInputs);
        const shouldAutoCopy = cfg.autoCopyClipboard !== false;

        const optionLabels = getOptionElements();
        const selects = getMatchingSelects();
        const fillInputs = getFillInputs();

        // Clean previous hints & restored attributes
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

        // 2. Matching questions (e.g., "1:B; 2:A; 3:D; 4:C") — strictly rowIdx:Letter
        const isMatchingFormat = selects.length > 0 && /^(\s*\d+\s*:\s*[A-Za-zА-Яа-я]\s*;?)+$/.test(resultStr.trim());
        if (isMatchingFormat) {
            sysLog(`Applying stealth matching guidance: ${resultStr}`);
            const pairs = resultStr.split(';').map(s => s.trim()).filter(s => s.includes(':'));
            pairs.forEach(pair => {
                const [rowRaw, valRaw] = pair.split(':').map(s => s.trim().toUpperCase());
                const rowIdx = parseInt(rowRaw, 10);
                if (!isNaN(rowIdx) && rowIdx >= 1 && rowIdx <= selects.length) {
                    const sel = selects[rowIdx - 1];
                    if (sel) {
                        const rowLi = sel.closest('li') || sel.parentElement;

                        const opt = Array.from(sel.options).find(o => o.value.toUpperCase() === valRaw || o.text.replace(/\s*·$/, '').trim().toUpperCase() === valRaw);
                        if (opt) {
                            if (!opt.hasAttribute('data-ai-orig')) {
                                opt.setAttribute('data-ai-orig', opt.textContent);
                            }
                            opt.textContent = `${opt.getAttribute('data-ai-orig')} ·`;

                            if (shouldAutoFill) {
                                setReactSelectValue(sel, opt.value);
                            }
                        }

                        applyStealthStyles(rowLi, steps);
                    }
                }
            });
            return;
        }

        // 2b. Inline fill-in-the-blank dropdowns (e.g., "17:55" or "GPS; топографічні; ...")
        if (selects.length > 0) {
            let answers = resultStr.split(/[;\n]+/).map(s => s.trim()).filter(Boolean);
            answers = answers.map(a => a.replace(/^\d+\s*[:.)\-]\s*/, '').trim());
            sysLog(`Applying inline dropdown guidance (${selects.length} selects): ${answers.join(' | ')}`);

            selects.forEach((sel, i) => {
                const targetText = (answers[i] || answers[0] || resultStr).toLowerCase();
                const opts = Array.from(sel.options);

                // Match exact first, then partial substring
                let opt = opts.find(o => o.textContent.replace(/\s*·$/, '').trim().toLowerCase() === targetText);
                if (!opt) {
                    opt = opts.find(o => {
                        const t = o.textContent.replace(/\s*·$/, '').trim().toLowerCase();
                        return t && (t.includes(targetText) || targetText.includes(t));
                    });
                }

                if (opt) {
                    if (!opt.hasAttribute('data-ai-orig')) {
                        opt.setAttribute('data-ai-orig', opt.textContent);
                    }
                    opt.textContent = `${opt.getAttribute('data-ai-orig')} ·`;

                    if (shouldAutoFill) {
                        setReactSelectValue(sel, opt.value);
                    }
                }

                applyStealthStyles(sel, steps);
            });
            return;
        }

        // 3. Fill-in-the-blank inputs (supports 1 or multiple boxes!)
        if (fillInputs.length > 0) {
            // Parse answers separated by semicolon or newline
            let answers = resultStr.split(/[;\n]+/).map(s => s.trim()).filter(Boolean);
            // Strip any "1:" or "1)" prefixes if AI added numbering
            answers = answers.map(a => a.replace(/^\d+\s*[:.)\-]\s*/, '').trim());

            sysLog(`Guidance for ${fillInputs.length} input(s): ${answers.join(' | ')}`);

            // Copy first answer immediately using reliable clipboard helper
            if (shouldAutoCopy && answers[0]) {
                copyToClipboardStealth(answers[0]);
            }

            fillInputs.forEach((inp, i) => {
                const val = answers[i] || answers[0] || resultStr;

                // Subtle placeholder inside the box (disappears when typing, invisible to passersby)
                if (!inp.hasAttribute('data-ai-orig-placeholder')) {
                    inp.setAttribute('data-ai-orig-placeholder', inp.getAttribute('placeholder') || '');
                }
                inp.setAttribute('placeholder', val);

                // Clicking or focusing this specific box copies ITS exact answer to clipboard
                if (shouldAutoCopy && !inp._aiCopyBound) {
                    inp._aiCopyBound = true;
                    inp.addEventListener('pointerdown', () => copyToClipboardStealth(val));
                    inp.addEventListener('focus', () => copyToClipboardStealth(val));
                }

                if (shouldAutoFill) {
                    setReactInputValue(inp, val);
                }

                applyStealthStyles(inp, steps);
            });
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
