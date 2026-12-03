const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const cryptoUtils = require('./crypto_utils');
const db = require('./db');

const app = express();
app.set('trust proxy', 1); // Trust Render's reverse proxy for accurate per-user rate limiting
const PORT = process.env.PORT || 3000;
const MASTER_SECRET = process.env.MASTER_SECRET || 'ai-stealth-master-vault-secret-2026';
const REGISTRATION_LOCKED = process.env.ALLOW_REGISTRATION === 'false';

// ── Middleware ───────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json({ limit: '20mb' })); // support base64 screenshot payloads

// ── Rate Limiter ─────────────────────────────────────────────────────────────
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    message: { error: 'Too many auth requests, please try again later.' }
});

const aiLimiter = rateLimit({
    windowMs: 1 * 60 * 1000,
    max: 60,
    message: { error: 'AI query rate limit exceeded.' }
});

// ── Auth Middleware ──────────────────────────────────────────────────────────
function authenticate(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Unauthorized: Missing or invalid token' });
    }
    const token = authHeader.split(' ')[1];

    // 1. Try stateless cryptographic token verification (survives any server redeploy!)
    const verified = cryptoUtils.verifySignedToken(token, MASTER_SECRET);
    if (verified) {
        req.user = {
            username: verified.username,
            encryptedApiKey: verified.encryptedApiKey || db.getUser(verified.username)?.encryptedApiKey || ''
        };
        req.token = token;
        return next();
    }

    // 2. Fallback to database session store
    const user = db.getUserByToken(token);
    if (user) {
        req.user = user;
        req.token = token;
        return next();
    }

    return res.status(401).json({ error: 'Unauthorized: Session expired or invalid' });
}

// ── Headless root (No web page for bots/crawlers) ────────────────────────────
app.get('/', (req, res) => {
    res.json({ status: 'ok', service: 'stealth-proxy' });
});

// ── Auth: Register ───────────────────────────────────────────────────────────
app.post('/api/auth/register', authLimiter, (req, res) => {
    const { username, password } = req.body;

    if (!username || !password || username.length < 3 || password.length < 6) {
        return res.status(400).json({ error: 'Username must be >= 3 chars, password >= 6 chars.' });
    }

    // Owner protection: If REGISTRATION_LOCKED and at least 1 user exists, block new accounts
    if (REGISTRATION_LOCKED || (db.userCount() >= 1 && process.env.ALLOW_PUBLIC_REGISTRATION !== 'true')) {
        return res.status(403).json({ error: 'Registration is closed on this private server.' });
    }

    if (db.getUser(username)) {
        return res.status(409).json({ error: 'Username already taken.' });
    }

    const passwordHash = cryptoUtils.hashPassword(password);
    db.createUser(username, passwordHash);

    const token = cryptoUtils.createSignedToken(username, '', MASTER_SECRET);
    db.createSession(username, token);

    res.json({ success: true, token, username, hasKey: false });
});

// ── Auth: Login ──────────────────────────────────────────────────────────────
app.post('/api/auth/login', authLimiter, (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
        return res.status(400).json({ error: 'Username and password required.' });
    }

    // 1. Check env-var admin account first (survives all Render redeploys!)
    const envAdminUser = (process.env.ADMIN_USERNAME || '').toLowerCase();
    const envAdminPass = process.env.ADMIN_PASSWORD || '';
    if (envAdminUser && envAdminPass && username.toLowerCase() === envAdminUser && password === envAdminPass) {
        // Load encrypted key from db if stored, otherwise empty
        const dbUser = db.getUser(username);
        const encryptedApiKey = dbUser?.encryptedApiKey || '';
        const token = cryptoUtils.createSignedToken(envAdminUser, encryptedApiKey, MASTER_SECRET);
        return res.json({
            success: true,
            token,
            username: envAdminUser,
            hasKey: Boolean(encryptedApiKey)
        });
    }

    // 2. Normal DB user login
    const user = db.getUser(username);
    if (!user || !cryptoUtils.verifyPassword(password, user.passwordHash)) {
        return res.status(401).json({ error: 'Invalid username or password.' });
    }

    const token = cryptoUtils.createSignedToken(username, user.encryptedApiKey || '', MASTER_SECRET);
    db.createSession(username, token);

    res.json({
        success: true,
        token,
        username,
        hasKey: Boolean(user.encryptedApiKey)
    });
});

// ── Auth: Logout / Revoke Session ────────────────────────────────────────────
app.post('/api/auth/logout', authenticate, (req, res) => {
    db.revokeSession(req.token);
    res.json({ success: true, message: 'Logged out successfully.' });
});

// ── User: Check Status ───────────────────────────────────────────────────────
app.get('/api/user/status', authenticate, (req, res) => {
    res.json({
        username: req.user.username,
        hasKey: Boolean(req.user.encryptedApiKey)
    });
});

// ── User: Store / Update OpenRouter Key (Encrypted at rest) ──────────────────
app.post('/api/user/key', authenticate, (req, res) => {
    const { apiKey } = req.body;
    if (!apiKey || !apiKey.startsWith('sk-or-')) {
        return res.status(400).json({ error: 'Invalid OpenRouter API key format (expected sk-or-...).' });
    }

    const encrypted = cryptoUtils.encryptKey(apiKey.trim(), MASTER_SECRET);

    // Always try to save to db (works for normal users; env-admin may not exist in db — that's OK)
    db.setApiKey(req.user.username, encrypted);

    // Also ensure env-admin exists in db so their key persists across restarts (best effort)
    const envAdminUser = (process.env.ADMIN_USERNAME || '').toLowerCase();
    if (req.user.username.toLowerCase() === envAdminUser && !db.getUser(envAdminUser)) {
        db.createUser(envAdminUser, 'env-admin-no-password');
        db.setApiKey(envAdminUser, encrypted);
    }

    // Issue updated signed token containing encrypted key
    const newToken = cryptoUtils.createSignedToken(req.user.username, encrypted, MASTER_SECRET);

    res.json({ success: true, token: newToken, message: 'OpenRouter key encrypted and saved successfully.' });
});

// ── User: Fetch OpenRouter Credits ($ left / used for THIS specific key) ─────
app.get('/api/user/credits', authenticate, async (req, res) => {
    const openRouterKey = cryptoUtils.decryptKey(req.user.encryptedApiKey, MASTER_SECRET);
    if (!openRouterKey) {
        return res.status(400).json({ error: 'No OpenRouter key saved.' });
    }

    try {
        const headers = { 'Authorization': `Bearer ${openRouterKey}` };
        const [keyResp, creditsResp] = await Promise.all([
            fetch('https://openrouter.ai/api/v1/auth/key', { headers }),
            fetch('https://openrouter.ai/api/v1/credits', { headers })
        ]);

        const keyJson = keyResp.ok ? await keyResp.json().catch(() => ({})) : {};
        const creditsJson = creditsResp.ok ? await creditsResp.json().catch(() => ({})) : {};

        const keyData = keyJson.data || {};
        const credData = creditsJson.data || {};

        // Per-key usage (specific to this API key!)
        const keyUsage = keyData.usage !== undefined ? keyData.usage : (credData.total_usage || 0);
        // Key limit if set, otherwise account total credits
        const hasKeyLimit = keyData.limit !== null && keyData.limit !== undefined;
        const total = hasKeyLimit ? keyData.limit : (credData.total_credits || 0);
        const remaining = (keyData.limit_remaining !== null && keyData.limit_remaining !== undefined)
            ? keyData.limit_remaining
            : Math.max(0, (credData.total_credits || 0) - (credData.total_usage || 0));

        res.json({
            totalCredits: total,
            totalUsage: keyUsage,
            remaining: Math.max(0, remaining),
            isKeyScoped: true
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ── Prompts ──────────────────────────────────────────────────────────────────
const PROMPTS = {
    kahoot: "You are a Kahoot player. Look at this screenshot of a Kahoot game. Read the question and the four answers provided in the colored boxes (Red Triangle, Blue Diamond, Yellow Circle, Green Square). Determine the correct answer. Output ONLY the color of the correct answer box. Your response must be exactly one word: RED, BLUE, YELLOW, or GREEN.",
    naurok: "You are taking a quiz on the Naurok platform. Look at the screenshot of the quiz question. 1. If it is a multiple-choice or single-choice question with options (labeled A, B, C, D or listed from top to bottom), identify the correct option(s). Output ONLY the 1-based index number(s) of the correct option(s) counting from first to last (e.g. '1' for the first option A, '2' for B, etc.). If multiple answers are correct, list them separated by commas (e.g. '1,3'). 2. If it is a matching question (matching pairs), output pairs like '1:2; 2:1'. 3. If it is a text-entry question, output ONLY the plain text answer.",
    classtime: "Look at this screenshot of a quiz on Classtime. 1. If it's a multiple-choice question (radio buttons or checkboxes), identify the correct option(s). Output ONLY the index number(s) of the correct option(s), counting from top down (1 for first, 2 for second, etc.). If multiple answers are correct, list them separated by commas (e.g., '1,3'). 2. If it's a grid/matrix question (rows of statements with columns of options), output the correct column index for each row in the format 'RowIndex:ColumnIndex' separated by semicolons (e.g., '1:2; 2:1; 3:2'). Row 1 is the first statement row. Column 1 is the first choice column. 3. If it's a text-based question, provide the correct text answer in plain text. NO LaTeX, no markdown, no formatting.",
    checkpoint: "You are a student taking a quiz on the IT Step Checkpoint platform. Look at the screenshot and any extracted text context below. 1. If it is a multiple-choice or single-choice question with options listed from top to bottom, output ONLY the 1-based index number(s) of the correct option(s) (e.g. '1' for first, '2' for second; or '1,3' if multiple). 2. If it is a matching question with numbered statements (1, 2, 3...) and lettered choices (A, B, C, D, E), output pairs like '1:A; 2:C; 3:B; 4:D'. 3. If it is a fill-in-the-blank question (either text input boxes OR inline dropdown menus inside a paragraph): output the exact text/choice for each blank in order from first to last, separated by semicolons (e.g. 'GPS; топографічні; координатної сітки' or '17:55'). Choose exact option text when dropdown options are provided in context."
};

const STEPS_SUFFIX = "\n\nAlso, on the very last line of your response, show the minimal working step(s) that lead to the answer (e.g. '2^2 = 2x2 = 4'). Use ONLY plain ASCII characters. Prefix that line exactly with: STEPS: ";

function parseSteps(rawText) {
    const idx = rawText.lastIndexOf('\nSTEPS:');
    if (idx === -1) {
        if (rawText.startsWith('STEPS:')) {
            return { answer: '', steps: rawText.slice(6).trim() };
        }
        return { answer: rawText.trim(), steps: '' };
    }
    return {
        answer: rawText.slice(0, idx).trim(),
        steps: rawText.slice(idx + 7).trim()
    };
}

const FALLBACK_MODEL = 'google/gemini-2.5-flash';

async function callOpenRouter(modelId, openRouterKey, promptText, base64Image, useReasoning, reasoningEffort, timeoutMs) {
    const payload = {
        model: modelId,
        messages: [{
            role: 'user',
            content: [
                { type: 'text', text: promptText },
                { type: 'image_url', image_url: { url: base64Image } }
            ]
        }],
        temperature: 0.0
    };

    if (useReasoning) {
        payload.reasoning = {
            effort: reasoningEffort || 'medium',
            exclude: true
        };
    }

    // Manual AbortController — AbortSignal.timeout() may not be available in all Node versions on Render
    const controller = new AbortController();
    const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

    let aiResponse;
    try {
        aiResponse = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${openRouterKey}`,
                'Content-Type': 'application/json',
                'HTTP-Referer': 'https://stealth-proxy.internal'
            },
            body: JSON.stringify(payload),
            signal: controller.signal
        });
    } finally {
        clearTimeout(timeoutHandle);
    }

    if (!aiResponse.ok) {
        const errData = await aiResponse.json().catch(() => ({}));
        const err = new Error(errData.error?.message || `OpenRouter HTTP ${aiResponse.status}`);
        err.status = aiResponse.status;
        throw err;
    }

    return await aiResponse.json();
}

// ── AI Vision Solve Proxy ────────────────────────────────────────────────────
app.post('/api/ai/solve', authenticate, aiLimiter, async (req, res) => {
    const { platform, base64Image, pageContext, useReasoning, reasoningEffort, model } = req.body;

    if (!base64Image) {
        return res.status(400).json({ error: 'Missing base64Image payload.' });
    }

    const openRouterKey = cryptoUtils.decryptKey(req.user.encryptedApiKey, MASTER_SECRET);
    if (!openRouterKey) {
        return res.status(400).json({ error: 'No OpenRouter API key found. Please save your key in the extension.' });
    }

    const selectedPlatform = (platform || 'kahoot').toLowerCase();
    let promptText = (PROMPTS[selectedPlatform] || PROMPTS.kahoot) + STEPS_SUFFIX;

    if (pageContext && typeof pageContext === 'string' && pageContext.trim()) {
        promptText += `\n\n--- EXTRACTED PAGE TEXT & DROPDOWN OPTIONS (Use this if anything is cut off or hidden inside closed dropdowns) ---\n${pageContext.trim()}`;
    }

    const primaryModel = (model || FALLBACK_MODEL).trim();
    const startTime = Date.now();
    let activeModel = primaryModel;
    let usedFallback = false;
    let json;

    try {
        try {
            // 9-second timeout on primary model so stalled models fall back quickly
            json = await callOpenRouter(primaryModel, openRouterKey, promptText, base64Image, useReasoning, reasoningEffort, 9000);
        } catch (primaryErr) {
            if (primaryModel === FALLBACK_MODEL) {
                throw primaryErr; // Already using fallback model
            }
            console.warn(`[Proxy] Primary model (${primaryModel}) failed/timed out: ${primaryErr.message}. Falling back to ${FALLBACK_MODEL}...`);
            activeModel = FALLBACK_MODEL;
            usedFallback = true;
            json = await callOpenRouter(FALLBACK_MODEL, openRouterKey, promptText, base64Image, useReasoning, reasoningEffort, 20000);
        }

        const latencyMs = Date.now() - startTime;
        const rawContent = json.choices?.[0]?.message?.content?.trim() || '';
        const { answer: answerPart, steps } = parseSteps(rawContent);
        const result = answerPart || rawContent;

        // Record usage
        if (json.usage) {
            db.recordUsage(json.usage.total_tokens);
        }

        // Platform-specific formatting
        let formattedAnswer = result;
        if (selectedPlatform === 'kahoot') {
            const upper = result.toUpperCase();
            if (upper.includes('RED')) formattedAnswer = 'RED';
            else if (upper.includes('BLUE')) formattedAnswer = 'BLUE';
            else if (upper.includes('YELLOW')) formattedAnswer = 'YELLOW';
            else if (upper.includes('GREEN')) formattedAnswer = 'GREEN';
        }

        res.json({
            winningColor: formattedAnswer,
            steps: steps || '',
            rawResponse: usedFallback ? `[Fallback → ${activeModel}]\n${rawContent}` : rawContent,
            latencyMs,
            model: activeModel,
            usedFallback
        });

    } catch (err) {
        res.status(err.status || 500).json({
            error: `AI Proxy failed: ${err.message}`,
            latencyMs: Date.now() - startTime
        });
    }
});

// ── Start Server ─────────────────────────────────────────────────────────────
app.listen(PORT, () => {
    console.log(`[Stealth AI Proxy] Listening on port ${PORT}`);
});
