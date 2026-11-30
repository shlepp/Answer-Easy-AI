document.addEventListener('DOMContentLoaded', () => {
    // ── DOM Elements ────────────────────────────────────────────────────────
    const serverUrlInput   = document.getElementById('serverUrl');
    const authUsername     = document.getElementById('authUsername');
    const authPassword     = document.getElementById('authPassword');
    const loginBtn         = document.getElementById('loginBtn');
    const registerBtn      = document.getElementById('registerBtn');
    const logoutBtn        = document.getElementById('logoutBtn');
    const authMsg          = document.getElementById('authMsg');
    const loginForm        = document.getElementById('loginForm');
    const vaultView        = document.getElementById('vaultView');
    const loggedInUserEl   = document.getElementById('loggedInUser');
    const connStatus       = document.getElementById('connStatus');
    const openRouterKey    = document.getElementById('openRouterKey');
    const saveKeyBtn       = document.getElementById('saveKeyBtn');
    const vaultMsg         = document.getElementById('vaultMsg');
    const solveBtn         = document.getElementById('solveBtn');
    const panicBtn         = document.getElementById('panicBtn');
    const masterPowerSwitch= document.getElementById('masterPowerSwitch');
    const masterStatusBadge= document.getElementById('masterStatusBadge');

    const modelInput       = document.getElementById('modelInput');
    const useReasoning     = document.getElementById('useReasoning');
    const reasoningEffort  = document.getElementById('reasoningEffort');

    const platKahoot       = document.getElementById('platKahoot');
    const platNaurok       = document.getElementById('platNaurok');
    const platClasstime    = document.getElementById('platClasstime');
    const platCheckpoint   = document.getElementById('platCheckpoint');

    const styleBold        = document.getElementById('styleBold');
    const styleItalic      = document.getElementById('styleItalic');
    const styleGhost       = document.getElementById('styleGhost');
    const showSteps        = document.getElementById('showSteps');
    const autoCopyClipboard= document.getElementById('autoCopyClipboard');
    const autoFillInputs   = document.getElementById('autoFillInputs');
    const logArea          = document.getElementById('logArea');

    // Tabs & Debug View Elements
    const tabControl       = document.getElementById('tabControl');
    const tabDebug         = document.getElementById('tabDebug');
    const controlView      = document.getElementById('controlView');
    const debugView        = document.getElementById('debugView');
    const refreshCreditsBtn= document.getElementById('refreshCreditsBtn');
    const creditsLeft      = document.getElementById('creditsLeft');
    const creditsUsed      = document.getElementById('creditsUsed');
    const creditsTotal     = document.getElementById('creditsTotal');
    const creditsError     = document.getElementById('creditsError');
    const debugMeta        = document.getElementById('debugMeta');
    const debugAnswer      = document.getElementById('debugAnswer');
    const debugRaw         = document.getElementById('debugRaw');
    const clearLogsBtn     = document.getElementById('clearLogsBtn');

    // ── Tab Navigation ──────────────────────────────────────────────────────
    tabControl.addEventListener('click', () => {
        tabControl.classList.add('active');
        tabDebug.classList.remove('active');
        controlView.style.display = 'flex';
        debugView.style.display = 'none';
    });

    tabDebug.addEventListener('click', () => {
        tabDebug.classList.add('active');
        tabControl.classList.remove('active');
        controlView.style.display = 'none';
        debugView.style.display = 'flex';
        fetchOpenRouterCredits();
    });

    // ── Load saved state ────────────────────────────────────────────────────
    chrome.storage.local.get([
        'masterEnabled', 'extensionEnabled', 'serverUrl', 'sessionToken', 'username', 'model', 'useReasoning', 'reasoningEffort',
        'platformKahoot', 'platformNaurok', 'platformClasstime', 'platformCheckpoint',
        'styleBold', 'styleItalic', 'styleGhost', 'showSteps', 'autoCopyClipboard', 'autoFillInputs', 'panicMode', 'sysLogs', 'lastAiDebug'
    ], (data) => {
        const sUrl = data.serverUrl || 'https://answer-easy-ai.onrender.com';
        serverUrlInput.value = sUrl;

        const isMasterOn = data.masterEnabled !== false && data.extensionEnabled !== false;
        masterPowerSwitch.checked = isMasterOn;
        updateMasterUI(isMasterOn);

        modelInput.value = data.model || 'google/gemini-2.5-flash';
        useReasoning.checked = data.useReasoning !== false;
        reasoningEffort.value = data.reasoningEffort || 'medium';

        platKahoot.checked = data.platformKahoot !== false;
        platNaurok.checked = data.platformNaurok !== false;
        platClasstime.checked = data.platformClasstime !== false;
        platCheckpoint.checked = data.platformCheckpoint !== false;

        styleBold.checked = data.styleBold !== false;
        styleItalic.checked = Boolean(data.styleItalic);
        styleGhost.checked = Boolean(data.styleGhost);
        showSteps.checked = data.showSteps !== false;
        autoCopyClipboard.checked = data.autoCopyClipboard !== false;
        autoFillInputs.checked = Boolean(data.autoFillInputs);

        updatePanicUI(Boolean(data.panicMode));

        if (data.sysLogs && logArea) {
            logArea.value = data.sysLogs.join('\n');
        }
        if (data.lastAiDebug) {
            renderDebugOutput(data.lastAiDebug);
        }

        // Check active session
        if (data.sessionToken) {
            verifySession(sUrl, data.sessionToken, data.username);
        } else {
            setLoggedOutUI();
        }
    });

    // ── Session Verification ────────────────────────────────────────────────
    async function verifySession(url, token, username) {
        try {
            const resp = await fetch(`${url.replace(/\/+$/, '')}/api/user/status`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (resp.ok) {
                const json = await resp.json();
                setLoggedInUI(json.username || username, json.hasKey);
            } else {
                setLoggedOutUI();
            }
        } catch (e) {
            connStatus.textContent = 'Server Offline';
            connStatus.className = 'status-pill status-offline';
        }
    }

    function setLoggedInUI(username, hasKey) {
        loginForm.style.display = 'none';
        vaultView.style.display = 'block';
        logoutBtn.style.display = 'inline-block';
        loggedInUserEl.textContent = username;
        connStatus.textContent = hasKey ? 'Connected (Key Saved ✓)' : 'Connected (No Key ⚠️)';
        connStatus.className = 'status-pill status-online';
    }

    function setLoggedOutUI() {
        loginForm.style.display = 'block';
        vaultView.style.display = 'none';
        logoutBtn.style.display = 'none';
        connStatus.textContent = 'Not Logged In';
        connStatus.className = 'status-pill status-offline';
    }

    // ── Auth: Log In ────────────────────────────────────────────────────────
    loginBtn.addEventListener('click', async () => {
        authMsg.style.display = 'none';
        const url = serverUrlInput.value.trim().replace(/\/+$/, '');
        const username = authUsername.value.trim();
        const password = authPassword.value;

        if (!url || !username || !password) {
            showMsg(authMsg, 'Please fill in server URL, username, and password.', 'error');
            return;
        }

        try {
            const resp = await fetch(`${url}/api/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password })
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || 'Login failed');

            chrome.storage.local.set({
                serverUrl: url,
                sessionToken: data.token,
                username: data.username
            }, () => {
                setLoggedInUI(data.username, data.hasKey);
                showMsg(vaultMsg, 'Logged in successfully!', 'success');
            });
        } catch (err) {
            showMsg(authMsg, err.message, 'error');
        }
    });

    // ── Auth: Register ──────────────────────────────────────────────────────
    registerBtn.addEventListener('click', async () => {
        authMsg.style.display = 'none';
        const url = serverUrlInput.value.trim().replace(/\/+$/, '');
        const username = authUsername.value.trim();
        const password = authPassword.value;

        if (!url || !username || !password) {
            showMsg(authMsg, 'Please fill in server URL, username, and password.', 'error');
            return;
        }

        try {
            const resp = await fetch(`${url}/api/auth/register`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password })
            });
            const data = await resp.json();
            if (!resp.ok) throw new Error(data.error || 'Registration failed');

            chrome.storage.local.set({
                serverUrl: url,
                sessionToken: data.token,
                username: data.username
            }, () => {
                setLoggedInUI(data.username, false);
                showMsg(vaultMsg, 'Account created! Now paste your OpenRouter key.', 'success');
            });
        } catch (err) {
            showMsg(authMsg, err.message, 'error');
        }
    });

    // ── Auth: Quick Log Out ─────────────────────────────────────────────────
    logoutBtn.addEventListener('click', async () => {
        chrome.storage.local.get(['serverUrl', 'sessionToken'], async (d) => {
            if (d.serverUrl && d.sessionToken) {
                try {
                    await fetch(`${d.serverUrl.replace(/\/+$/, '')}/api/auth/logout`, {
                        method: 'POST',
                        headers: { 'Authorization': `Bearer ${d.sessionToken}` }
                    });
                } catch (e) {}
            }
            chrome.storage.local.remove(['sessionToken', 'username'], () => {
                setLoggedOutUI();
            });
        });
    });

    // ── Vault: Save OpenRouter Key ──────────────────────────────────────────
    saveKeyBtn.addEventListener('click', async () => {
        vaultMsg.style.display = 'none';
        const apiKey = openRouterKey.value.trim();
        if (!apiKey.startsWith('sk-or-')) {
            showMsg(vaultMsg, 'Key must start with sk-or-...', 'error');
            return;
        }

        chrome.storage.local.get(['serverUrl', 'sessionToken', 'username'], async (d) => {
            if (!d.sessionToken) return;

            try {
                const resp = await fetch(`${d.serverUrl.replace(/\/+$/, '')}/api/user/key`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${d.sessionToken}`,
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ apiKey })
                });
                const res = await resp.json();
                if (!resp.ok) throw new Error(res.error || 'Failed to save key');

                if (res.token) {
                    chrome.storage.local.set({ sessionToken: res.token });
                }
                openRouterKey.value = '';
                connStatus.textContent = 'Connected (Key Saved ✓)';
                showMsg(vaultMsg, 'Key encrypted & saved to your server vault ✓', 'success');
            } catch (err) {
                showMsg(vaultMsg, err.message, 'error');
            }
        });
    });

    // ── Quick Solve / Re-Highlight Button ───────────────────────────────────
    solveBtn.addEventListener('click', () => {
        // If panic was active, turn it off so highlight can be seen
        chrome.storage.local.set({ panicMode: false }, () => {
            updatePanicUI(false);
            chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                if (tabs[0]?.id) {
                    chrome.tabs.sendMessage(tabs[0].id, { type: 'TRIGGER_SOLVE' }, () => {
                        if (chrome.runtime.lastError) {
                            chrome.runtime.sendMessage({
                                type: 'LOG',
                                message: '⚠️ Page not connected — please REFRESH the quiz tab (F5) after reloading the extension!'
                            });
                            solveBtn.textContent = '⚠️ Refresh Quiz Tab (F5)!';
                            setTimeout(() => {
                                solveBtn.textContent = '⚡ Solve Now (Shift+A)';
                            }, 3000);
                        }
                    });
                }
            });
        });
    });

    // ── Settings Auto-Save ──────────────────────────────────────────────────
    function saveSettings() {
        chrome.storage.local.set({
            serverUrl: serverUrlInput.value.trim(),
            model: modelInput.value.trim(),
            useReasoning: useReasoning.checked,
            reasoningEffort: reasoningEffort.value,
            platformKahoot: platKahoot.checked,
            platformNaurok: platNaurok.checked,
            platformClasstime: platClasstime.checked,
            platformCheckpoint: platCheckpoint.checked,
            styleBold: styleBold.checked,
            styleItalic: styleItalic.checked,
            styleGhost: styleGhost.checked,
            showSteps: showSteps.checked,
            autoCopyClipboard: autoCopyClipboard.checked,
            autoFillInputs: autoFillInputs.checked
        });
    }

    [serverUrlInput, modelInput, useReasoning, reasoningEffort, platKahoot, platNaurok, platClasstime, platCheckpoint, styleBold, styleItalic, styleGhost, showSteps, autoCopyClipboard, autoFillInputs].forEach(el => {
        el.addEventListener('change', saveSettings);
        el.addEventListener('input', saveSettings);
    });

    // ── Panic Button ────────────────────────────────────────────────────────
    panicBtn.addEventListener('click', () => {
        chrome.storage.local.get(['panicMode'], (data) => {
            const nextMode = !data.panicMode;
            chrome.storage.local.set({ panicMode: nextMode }, () => {
                updatePanicUI(nextMode);
                chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                    if (tabs[0]?.id) {
                        if (nextMode) {
                            chrome.tabs.sendMessage(tabs[0].id, { type: 'SCRUB_EVIDENCE' });
                        } else {
                            chrome.tabs.sendMessage(tabs[0].id, { type: 'RESTORE_HIGHLIGHTS' });
                        }
                    }
                });
            });
        });
    });

    function updatePanicUI(isPanic) {
        if (isPanic) {
            panicBtn.classList.add('active');
            panicBtn.textContent = '🚨 PANIC ACTIVE (CLICK OR ESC×3 TO RESTORE)';
        } else {
            panicBtn.classList.remove('active');
            panicBtn.textContent = '🚨 Panic Mode (Ctrl+Shift+X or 3x Esc)';
        }
    }

    // ── Master Power Switch (Full Extension Turn OFF / ON) ───────────────────
    masterPowerSwitch.addEventListener('change', () => {
        const isEnabled = masterPowerSwitch.checked;
        chrome.storage.local.set({ masterEnabled: isEnabled, extensionEnabled: isEnabled }, () => {
            updateMasterUI(isEnabled);
            if (!isEnabled) {
                chrome.action.setBadgeText({ text: 'OFF' });
                chrome.action.setBadgeBackgroundColor({ color: '#ff3344' });
                chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
                    if (tabs[0]?.id) {
                        chrome.tabs.sendMessage(tabs[0].id, { type: 'SCRUB_EVIDENCE' });
                    }
                });
            } else {
                chrome.action.setBadgeText({ text: '' });
            }
        });
    });

    function updateMasterUI(isEnabled) {
        if (isEnabled) {
            masterStatusBadge.textContent = 'ON';
            masterStatusBadge.className = 'status-pill status-online';
        } else {
            masterStatusBadge.textContent = 'OFF';
            masterStatusBadge.className = 'status-pill status-offline';
        }
    }

    function showMsg(el, text, type) {
        el.textContent = text;
        el.className = `status-msg ${type}`;
        el.style.display = 'block';
    }

    // ── Debug Output Renderer ───────────────────────────────────────────────
    function renderDebugOutput(d) {
        if (!d) return;
        const speed = d.latencyMs ? `${(d.latencyMs / 1000).toFixed(2)}s` : '--';
        debugMeta.textContent = `${d.platform || '?'} • ${speed} • ${d.time || ''}`;
        debugAnswer.textContent = d.status === 'error' ? `ERROR: ${d.raw}` : (d.answer || '(empty)');
        debugAnswer.style.color = d.status === 'error' ? '#ff6677' : 'var(--accent)';
        debugRaw.textContent = d.raw || '--';
    }

    // ── OpenRouter Credits Fetcher ($ Left & Used) ──────────────────────────
    async function fetchOpenRouterCredits() {
        creditsError.style.display = 'none';
        chrome.storage.local.get(['serverUrl', 'sessionToken'], async (d) => {
            if (!d.sessionToken) {
                creditsLeft.textContent = '--';
                creditsUsed.textContent = '--';
                creditsTotal.textContent = '--';
                return;
            }
            const url = (d.serverUrl || 'https://answer-easy-ai.onrender.com').replace(/\/+$/, '');
            try {
                const resp = await fetch(`${url}/api/user/credits`, {
                    headers: { 'Authorization': `Bearer ${d.sessionToken}` }
                });
                const json = await resp.json();
                if (!resp.ok) throw new Error(json.error || `HTTP ${resp.status}`);

                creditsLeft.textContent = `$${Number(json.remaining || 0).toFixed(3)}`;
                creditsUsed.textContent = `$${Number(json.totalUsage || 0).toFixed(3)}`;
                creditsTotal.textContent = `$${Number(json.totalCredits || 0).toFixed(2)}`;
            } catch (err) {
                creditsError.textContent = `Balance error: ${err.message}`;
                creditsError.style.display = 'block';
            }
        });
    }

    refreshCreditsBtn.addEventListener('click', fetchOpenRouterCredits);

    clearLogsBtn.addEventListener('click', () => {
        chrome.storage.local.set({ sysLogs: [] }, () => {
            logArea.value = '';
        });
    });

    // ── Real-Time Live Updates (Fixes frozen logs!) ─────────────────────────
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        if (changes.sysLogs && logArea) {
            logArea.value = (changes.sysLogs.newValue || []).join('\n');
        }
        if (changes.lastAiDebug) {
            renderDebugOutput(changes.lastAiDebug.newValue);
        }
    });
});
