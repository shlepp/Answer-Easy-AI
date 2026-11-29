// ── Kahoot Upgraded Content Script ──────────────────────────────────────────
// Depends on: shared_utils.js (loaded first via manifest)

const sysLog = createSysLog('Kahoot');

let isAnalyzing = false;
let hasAnsweredCurrentQuestion = false;
let lastLogState = "";
let scanInterval = null;
let currentKahootAnswer = null;

sysLog("Kahoot content script injected at: " + window.location.href);

try {
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.type === "SCRUB_EVIDENCE") {
            sysLog("Scrubbing UI evidence.");
            scrubAllEvidence();
        } else if (request.type === "RESTORE_HIGHLIGHTS") {
            if (currentKahootAnswer) {
                highlightByColor(currentKahootAnswer.color, currentKahootAnswer.steps);
            }
        } else if (request.type === "TRIGGER_SOLVE") {
            if (currentKahootAnswer) {
                highlightByColor(currentKahootAnswer.color, currentKahootAnswer.steps);
            } else {
                hasAnsweredCurrentQuestion = false;
                triggerKahootAnalysis();
            }
        }
    });
} catch (e) {}

function reapplyCurrentAnswer() {
    if (currentKahootAnswer) {
        highlightByColor(currentKahootAnswer.color, currentKahootAnswer.steps);
    }
}

function scanForGameBoard() {
    try {
        if (!chrome.runtime?.id) {
            if (scanInterval) clearInterval(scanInterval);
            return;
        }

        chrome.storage.local.get(['panicMode', 'extensionEnabled', 'platformKahoot'], (data) => {
            if (chrome.runtime.lastError) return;

            if (data.extensionEnabled === false || data.panicMode || data.platformKahoot === false) {
                if (lastLogState !== "paused") {
                    sysLog("Scanning paused (panic mode or platform disabled).");
                    lastLogState = "paused";
                }
                return;
            }

            const url = window.location.href;

            if (url.includes("/answer/")) {
                if (lastLogState !== "result_screen") {
                    sysLog("Result screen detected. Waiting for next round.");
                    lastLogState = "result_screen";
                }
                return;
            }

            const selectors = '[data-functional-selector^="answer-"], [data-functional-selector="block-title"], [data-functional-selector*="question-choice"], button[aria-label]';
            const answerBlocks = document.querySelectorAll(selectors);
            const isGameBlock = url.includes("gameblock");

            if (!isGameBlock && answerBlocks.length < 2 && hasAnsweredCurrentQuestion) {
                sysLog("Board cleared. Resetting question lock.");
                hasAnsweredCurrentQuestion = false;
                currentKahootAnswer = null;
                scrubAllEvidence();
            }

            let currentState = `Blocks: ${answerBlocks.length} | Solved: ${hasAnsweredCurrentQuestion}`;
            if (currentState !== lastLogState) {
                sysLog(`[SCAN] ${currentState}`);
                lastLogState = currentState;
            }

            if ((answerBlocks.length >= 2 || isGameBlock) && !isAnalyzing && !hasAnsweredCurrentQuestion) {
                const bodyText = (document.body.textContent || '').toLowerCase();
                if (bodyText.includes("time's up") || bodyText.includes("correct") || bodyText.includes("incorrect")) {
                    return;
                }

                triggerKahootAnalysis();
            }
        });
    } catch (error) {
        if (scanInterval) clearInterval(scanInterval);
    }
}

function triggerKahootAnalysis() {
    if (isAnalyzing) return;
    sysLog("🎯 Live Kahoot board detected! Capturing screenshot...");
    isAnalyzing = true;

    chrome.runtime.sendMessage({ type: "REQUEST_SCREENSHOT_ANALYSIS", platform: "kahoot" }, (response) => {
        isAnalyzing = false;
        if (chrome.runtime.lastError) {
            sysLog("Connection error: " + chrome.runtime.lastError.message);
            return;
        }

        chrome.storage.local.get(['panicMode'], (lateData) => {
            if (response && response.winningColor) {
                currentKahootAnswer = { color: response.winningColor, steps: response.steps || '' };
                if (!lateData.panicMode) {
                    highlightByColor(response.winningColor, response.steps);
                    hasAnsweredCurrentQuestion = true;
                }
            } else if (response && response.error) {
                sysLog("AI Error: " + response.error);
            }
        });
    });
}

function highlightByColor(colorStr, steps) {
    let targetIndex = -1;
    if (colorStr === "RED") targetIndex = 0;
    if (colorStr === "BLUE") targetIndex = 1;
    if (colorStr === "YELLOW") targetIndex = 2;
    if (colorStr === "GREEN") targetIndex = 3;

    if (targetIndex === -1) {
        sysLog("Failed to map color: " + colorStr);
        return;
    }

    let targetEl = document.querySelector(`[data-functional-selector="answer-${targetIndex}"]`);

    if (!targetEl) {
        sysLog("Standard tags missing. Using fallback selection.");
        const blocks = Array.from(document.querySelectorAll('button[aria-label], [data-functional-selector*="question-choice"]'))
            .filter(el => el.clientHeight > 30 && el.offsetParent !== null);
        if (blocks.length > targetIndex) {
            targetEl = blocks[targetIndex];
        }
    }

    if (targetEl) {
        applyStealthStyles(targetEl, steps);
        sysLog(`Formatted ${colorStr} block.`);
    } else {
        sysLog(`Could not find ${colorStr} element in DOM.`);
    }
}

scanInterval = setInterval(scanForGameBoard, 1000);
