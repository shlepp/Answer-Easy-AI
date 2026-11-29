// ── Naurok Modern Content Script ──────────────────────────────────────────
// Depends on: shared_utils.js (loaded first via manifest)

const sysLog = createSysLog('Naurok');

let isAnalyzing = false;
let hasAnsweredCurrentQuestion = false;
let lastQuestionText = "";
let lastLogState = "";
let scanInterval = null;
let currentAnswerData = null;

sysLog("Naurok modern content script loaded at: " + window.location.href);

// ── Message listener from popup and background ──────────────────────────────
try {
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.type === "SCRUB_EVIDENCE") {
            sysLog("Scrubbing UI evidence.");
            scrubAllEvidence();
        } else if (request.type === "RESTORE_HIGHLIGHTS") {
            sysLog("Restoring cached answer highlights.");
            reapplyCurrentAnswer();
        } else if (request.type === "TRIGGER_SOLVE") {
            sysLog("Manual solve triggered from popup.");
            if (currentAnswerData && currentAnswerData.questionText === getCurrentQuestionText()) {
                reapplyCurrentAnswer();
            } else {
                hasAnsweredCurrentQuestion = false;
                triggerNaurokAnalysis();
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

        chrome.storage.local.get(['panicMode', 'extensionEnabled', 'platformNaurok'], (data) => {
            if (data.extensionEnabled === false) return;
            if (data.panicMode) {
                // If in panic mode, Shift+A turns off panic and re-shows
                chrome.storage.local.set({ panicMode: false }, () => {
                    if (currentAnswerData && currentAnswerData.questionText === getCurrentQuestionText()) {
                        reapplyCurrentAnswer();
                    } else {
                        hasAnsweredCurrentQuestion = false;
                        triggerNaurokAnalysis();
                    }
                });
                return;
            }

            if (data.platformNaurok === false) return;

            sysLog("Manual trigger (Shift+A) activated.");
            if (currentAnswerData && currentAnswerData.questionText === getCurrentQuestionText()) {
                reapplyCurrentAnswer();
            } else {
                hasAnsweredCurrentQuestion = false;
                triggerNaurokAnalysis();
            }
        });
    }
});

function getCurrentQuestionText() {
    const qElem = document.querySelector(
        '.tb-question-text, .tb-question, section.tb-question, .question-view-item, .test-play--question, .question-text'
    );
    return qElem ? (qElem.innerText || qElem.textContent || '').trim() : '';
}

function reapplyCurrentAnswer() {
    if (currentAnswerData && currentAnswerData.answer) {
        applyNaurokFormatting(currentAnswerData.answer, currentAnswerData.steps);
    }
}

// ── Main Scanner ─────────────────────────────────────────────────────────────
function scanForNaurokBoard() {
    try {
        if (!chrome.runtime?.id) {
            if (scanInterval) clearInterval(scanInterval);
            return;
        }

        chrome.storage.local.get(['panicMode', 'extensionEnabled', 'platformNaurok'], (data) => {
            if (data.extensionEnabled === false) return;
            if (chrome.runtime.lastError) return;

            if (data.panicMode || data.platformNaurok === false) {
                if (lastLogState !== "paused") {
                    sysLog("Scanning paused (panic mode or platform disabled).");
                    lastLogState = "paused";
                }
                return;
            }

            const url = window.location.href;

            // Result or completion screen
            if (url.includes("/complete") || url.includes("/result") || document.querySelector('.tb-results, .test-result')) {
                if (lastLogState !== "complete_screen") {
                    sysLog("Test completed screen detected.");
                    lastLogState = "complete_screen";
                }
                return;
            }

            const currentQuestionText = getCurrentQuestionText();
            const answerButtons = getAnswerElements();

            // Detect question change
            if (currentQuestionText && currentQuestionText !== lastQuestionText && currentQuestionText.length > 2) {
                sysLog(`New question detected: "${currentQuestionText.substring(0, 35)}..."`);
                lastQuestionText = currentQuestionText;
                hasAnsweredCurrentQuestion = false;
                currentAnswerData = null;
                scrubAllEvidence();
            }

            const isQuizVisible = currentQuestionText !== '' && answerButtons.length >= 2;

            if (isQuizVisible && !isAnalyzing && !hasAnsweredCurrentQuestion) {
                setTimeout(() => {
                    if (!isAnalyzing && !hasAnsweredCurrentQuestion) {
                        triggerNaurokAnalysis();
                    }
                }, 800);
            }
        });
    } catch (err) {
        // Safe fail
    }
}

// ── Find modern and legacy Naurok answer elements ────────────────────────────
function getAnswerElements() {
    let buttons = Array.from(document.querySelectorAll('button.tb-answer, .tb-answers button[type="button"]'));

    if (buttons.length >= 2) {
        return buttons.filter(el => el.offsetParent !== null);
    }

    const legacySelectors = [
        '.test-option',
        '.text-only-option',
        '[data-option-id]',
        '.options-list > div',
        '.options-list > li',
        '.options > div'
    ];

    let legacy = Array.from(document.querySelectorAll(legacySelectors.join(', ')));
    let filtered = legacy.filter(el => el.clientHeight > 25 && el.offsetParent !== null);
    return filtered.filter(block => !filtered.some(other => other !== block && block.contains(other)));
}

// ── Request AI Analysis ──────────────────────────────────────────────────────
function triggerNaurokAnalysis() {
    if (isAnalyzing) return;
    isAnalyzing = true;
    sysLog("Capturing screen for modern Naurok analysis...");

    chrome.runtime.sendMessage({ type: "REQUEST_SCREENSHOT_ANALYSIS", platform: "naurok" }, (response) => {
        isAnalyzing = false;

        if (chrome.runtime.lastError) {
            sysLog("Connection error: " + chrome.runtime.lastError.message);
            return;
        }

        chrome.storage.local.get(['panicMode'], (data) => {
            if (response && response.winningColor) {
                sysLog(`AI response: ${response.winningColor}`);
                currentAnswerData = {
                    answer: response.winningColor,
                    steps: response.steps || '',
                    questionText: getCurrentQuestionText()
                };

                if (!data.panicMode) {
                    applyNaurokFormatting(response.winningColor, response.steps);
                    hasAnsweredCurrentQuestion = true;
                }
            } else if (response && response.error) {
                sysLog("AI Error: " + response.error);
            }
        });
    });
}

// ── Apply Stealth Styles to Answer Elements ──────────────────────────────────
function applyNaurokFormatting(resultStr, steps) {
    if (!resultStr) return;

    const answerElements = getAnswerElements();
    if (answerElements.length === 0) {
        sysLog("No visible answer elements found in DOM.");
        return;
    }

    // 1. Handle comma-separated option indices (e.g. "1" or "1,3" or "2, 4")
    if (/^[\d,\s]+$/.test(resultStr)) {
        const indices = resultStr.split(',')
            .map(s => parseInt(s.trim(), 10))
            .filter(n => !isNaN(n) && n >= 1 && n <= answerElements.length);

        if (indices.length > 0) {
            sysLog(`Highlighting Naurok option(s): ${indices.join(', ')}`);
            indices.forEach(idx => {
                const targetEl = answerElements[idx - 1];
                if (targetEl) {
                    applyStealthStyles(targetEl, steps);
                }
            });
            return;
        }
    }

    // 2. Handle matching questions (e.g. "1:2; 2:4")
    if (/^(\s*\d+:\d+\s*;?)+$/.test(resultStr)) {
        sysLog(`Detected matching format: ${resultStr}`);
        const pairs = resultStr.split(';').map(s => s.trim()).filter(s => s.includes(':'));
        pairs.forEach(pair => {
            const [leftIdx, rightIdx] = pair.split(':').map(Number);
            if (leftIdx && answerElements[leftIdx - 1]) {
                applyStealthStyles(answerElements[leftIdx - 1], `-> Pair ${rightIdx}`);
            }
        });
        return;
    }

    // 3. Fallback: Letter matching (A, B, C, D -> 1, 2, 3, 4)
    const letterMap = { 'A': 1, 'B': 2, 'C': 3, 'D': 4, 'E': 5, 'А': 1, 'Б': 2, 'В': 3, 'Г': 4, 'Д': 5 };
    const trimmed = resultStr.trim().toUpperCase();
    if (letterMap[trimmed] && answerElements[letterMap[trimmed] - 1]) {
        applyStealthStyles(answerElements[letterMap[trimmed] - 1], steps);
        return;
    }

    // 4. Free text / fill-in-the-blank answer
    sysLog("Handling as open text answer: " + resultStr);
    try {
        navigator.clipboard.writeText(resultStr);
        sysLog("Copied text answer to clipboard.");
    } catch (e) {}

    const textInput = document.querySelector('input[type="text"], textarea, .tb-input');
    if (textInput) {
        textInput.value = resultStr;
        textInput.dispatchEvent(new Event('input', { bubbles: true }));
        textInput.dispatchEvent(new Event('change', { bubbles: true }));
        applyStealthStyles(textInput, steps);
    }
}

// ── Polling Loop ─────────────────────────────────────────────────────────────
scanInterval = setInterval(scanForNaurokBoard, 1000);
