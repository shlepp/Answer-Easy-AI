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

// ── Session Token Generator ──────────────────────────────────────────────────
function generateToken() {
    return crypto.randomBytes(32).toString('hex');
}

module.exports = {
    hashPassword,
    verifyPassword,
    encryptKey,
    decryptKey,
    generateToken
};
