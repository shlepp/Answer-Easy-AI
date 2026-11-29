const crypto = require('crypto');

// ── Password Hashing (scrypt + timingSafeEqual) ──────────────────────────────
function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derivedKey = crypto.scryptSync(password, salt, 64);
    return `${salt}:${derivedKey.toString('hex')}`;
}

function verifyPassword(password, storedHash) {
    if (!storedHash || !storedHash.includes(':')) return false;
    const [salt, key] = storedHash.split(':');
    const keyBuffer = Buffer.from(key, 'hex');
    const derivedKey = crypto.scryptSync(password, salt, 64);
    return crypto.timingSafeEqual(keyBuffer, derivedKey);
}

// ── Key Encryption (AES-256-GCM) ─────────────────────────────────────────────
function getSecretKey(masterSecret) {
    return crypto.createHash('sha256').update(masterSecret || 'ai-stealth-default-salt-key-2026').digest();
}

function encryptKey(text, masterSecret) {
    if (!text) return '';
    const key = getSecretKey(masterSecret);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    
    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const authTag = cipher.getAuthTag().toString('hex');

    return `${iv.toString('hex')}:${authTag}:${encrypted}`;
}

function decryptKey(cipherText, masterSecret) {
    if (!cipherText || !cipherText.includes(':')) return '';
    try {
        const [ivHex, authTagHex, encrypted] = cipherText.split(':');
        const key = getSecretKey(masterSecret);
        const iv = Buffer.from(ivHex, 'hex');
        const authTag = Buffer.from(authTagHex, 'hex');

        const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
        decipher.setAuthTag(authTag);

        let decrypted = decipher.update(encrypted, 'hex', 'utf8');
        decrypted += decipher.final('utf8');
        return decrypted;
    } catch (err) {
        return '';
    }
}

// ── Stateless Signed Token (Resilient across container restarts) ─────────────
function createSignedToken(username, encryptedApiKey, masterSecret) {
    const payload = Buffer.from(JSON.stringify({
        u: username,
        k: encryptedApiKey || '',
        t: Date.now()
    })).toString('base64url');

    const hmac = crypto.createHmac('sha256', getSecretKey(masterSecret));
    const sig = hmac.update(payload).digest('base64url');
    return `${payload}.${sig}`;
}

function verifySignedToken(token, masterSecret) {
    if (!token || !token.includes('.')) return null;
    try {
        const [payload, sig] = token.split('.');
        const hmac = crypto.createHmac('sha256', getSecretKey(masterSecret));
        const expectedSig = hmac.update(payload).digest('base64url');

        if (sig.length !== expectedSig.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
            return null;
        }

        const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
        return {
            username: data.u,
            encryptedApiKey: data.k
        };
    } catch (e) {
        return null;
    }
}

module.exports = {
    hashPassword,
    verifyPassword,
    encryptKey,
    decryptKey,
    createSignedToken,
    verifySignedToken
};
