// ── Multi-Platform AI Stealth Background Service Worker ────────────────────

// Safe buffered logging
let logQueue = [];
let logFlushTimer = null;

function writeLog(msg) {
    const entry = `[${new Date().toLocaleTimeString()}] ${msg}`;
    logQueue.unshift(entry);
    if (logQueue.length > 50) logQueue.length = 50;

    if (!logFlushTimer) {
        logFlushTimer = setTimeout(() => {
            logFlushTimer = null;
            chrome.storage.local.get(['sysLogs'], (data) => {
                const logs = [...logQueue, ...(data.sysLogs || [])].slice(0, 100);
                logQueue = [];
                chrome.storage.local.set({ sysLogs: logs });
            });
        }, 500);
    }
}

writeLog("V5.0 STEALTH ENGINE START.");

// ── Commands (Hotkeys) ────────────────────────────────────────────────────────
chrome.commands.onCommand.addListener((command) => {
    if (command === 'toggle-panic') {
        chrome.storage.local.get(['panicMode'], (data) => {
            const newMode = !data.panicMode;
            writeLog(`Hotkey: Panic Mode → ${newMode}`);
            chrome.storage.local.set({ panicMode: newMode }, () => {
                if (newMode) broadcastToActiveTab({ type: 'SCRUB_EVIDENCE' });
            });
        });
    }
});

// ── Broadcast to active tab ──────────────────────────────────────────────────
function broadcastToActiveTab(msg) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]) chrome.tabs.sendMessage(tabs[0].id, msg);
    });
}

// ── Message Listener ──────────────────────────────────────────────────────────
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.type === 'LOG') {
        writeLog(request.message);
        return false;
    }

    if (request.type === 'REQUEST_SCREENSHOT_ANALYSIS') {
        const platform = request.platform || 'kahoot';

        chrome.storage.local.get(['masterEnabled', 'extensionEnabled'], (d) => {
            if (d.masterEnabled === false || d.extensionEnabled === false) {
                sendResponse({ error: 'Extension is disabled (Master switch is OFF).' });
                return;
            }

            writeLog(`Screenshot requested for platform: ${platform}`);

            chrome.tabs.captureVisibleTab(null, { format: 'jpeg', quality: 65 }, async (dataUrl) => {
                if (chrome.runtime.lastError || !dataUrl) {
                    const msg = chrome.runtime.lastError?.message || 'Screenshot failed';
                    writeLog('Capture error: ' + msg);
                    sendResponse({ error: msg });
                    return;
                }

                try {
                    writeLog('Screenshot acquired. Querying backend proxy...');
                    const result = await solveWithBackendProxy(dataUrl, platform);
                    writeLog(`AI answer: ${result.winningColor} | Steps: ${result.steps ? 'yes' : 'none'}`);
                    sendResponse(result);
                } catch (err) {
                    writeLog(`Proxy error: ${err.message}`);
                    sendResponse({ error: err.message });
                }
            });
        });

        return true; // async sendResponse
    }

    if (request.type === 'TOGGLE_PANIC_FROM_PAGE') {
        chrome.storage.local.get(['panicMode'], (data) => {
            const newMode = !data.panicMode;
            writeLog(`Panic Mode toggled → ${newMode}`);
            chrome.storage.local.set({ panicMode: newMode }, () => {
                if (newMode) broadcastToActiveTab({ type: 'SCRUB_EVIDENCE' });
            });
        });
        return false;
    }
});

// ── Call Backend Proxy with 1x Retry ──────────────────────────────────────────
async function solveWithBackendProxy(base64Image, platform, retries = 1) {
    const config = await chrome.storage.local.get([
        'serverUrl', 'sessionToken', 'model', 'useReasoning', 'reasoningEffort'
    ]);

    const serverUrl = (config.serverUrl || 'https://answer-easy-ai.onrender.com').replace(/\/+$/, '');
    const sessionToken = config.sessionToken;

    if (!sessionToken) {
        throw new Error('Not logged in. Open the extension popup to log in or configure your server.');
    }

    const payload = {
        platform,
        base64Image,
        model: config.model || 'google/gemini-2.5-flash',
        useReasoning: config.useReasoning !== false,
        reasoningEffort: config.reasoningEffort || 'medium'
    };

    try {
        const response = await fetch(`${serverUrl}/api/ai/solve`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${sessionToken}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            const errJson = await response.json().catch(() => ({}));
            throw new Error(errJson.error || `Server HTTP ${response.status}`);
        }

        const data = await response.json();
        return {
            winningColor: data.winningColor || '',
            steps: data.steps || ''
        };
    } catch (err) {
        if (retries > 0) {
            writeLog(`Request failed (${err.message}). Retrying in 1.5s...`);
            await new Promise(r => setTimeout(r, 1500));
            return solveWithBackendProxy(base64Image, platform, retries - 1);
        }
        throw err;
    }
}
