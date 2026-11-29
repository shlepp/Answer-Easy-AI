const fs = require('fs');
const path = require('path');

const DB_FILE = path.join(__dirname, 'data.json');

function loadData() {
    try {
        if (!fs.existsSync(DB_FILE)) {
            const initial = { users: {}, stats: { totalQueries: 0, tokensUsed: 0 } };
            fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2), 'utf8');
            return initial;
        }
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        return JSON.parse(raw);
    } catch (e) {
        return { users: {}, stats: { totalQueries: 0, tokensUsed: 0 } };
    }
}

function saveData(data) {
    try {
        const tmpFile = DB_FILE + '.tmp';
        fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), 'utf8');
        fs.renameSync(tmpFile, DB_FILE);
    } catch (e) {
        console.error('Failed to save DB:', e.message);
    }
}

const db = {
    getUser(username) {
        const data = loadData();
        return data.users[username.toLowerCase()] || null;
    },

    getUserByToken(token) {
        if (!token) return null;
        const data = loadData();
        for (const [username, user] of Object.entries(data.users)) {
            if (user.activeSessions && user.activeSessions.includes(token)) {
                return { username, ...user };
            }
        }
        return null;
    },

    createUser(username, passwordHash) {
        const data = loadData();
        const uname = username.toLowerCase();
        if (data.users[uname]) return false;

        data.users[uname] = {
            passwordHash,
            encryptedApiKey: '',
            activeSessions: [],
            createdAt: new Date().toISOString()
        };
        saveData(data);
        return true;
    },

    setApiKey(username, encryptedKey) {
        const data = loadData();
        const uname = username.toLowerCase();
        if (!data.users[uname]) return false;

        data.users[uname].encryptedApiKey = encryptedKey;
        saveData(data);
        return true;
    },

    createSession(username, token) {
        const data = loadData();
        const uname = username.toLowerCase();
        if (!data.users[uname]) return false;

        if (!data.users[uname].activeSessions) data.users[uname].activeSessions = [];
        data.users[uname].activeSessions.push(token);
        if (data.users[uname].activeSessions.length > 10) {
            data.users[uname].activeSessions.shift();
        }
        saveData(data);
        return true;
    },

    revokeSession(token) {
        const data = loadData();
        let found = false;
        for (const user of Object.values(data.users)) {
            if (user.activeSessions && user.activeSessions.includes(token)) {
                user.activeSessions = user.activeSessions.filter(t => t !== token);
                found = true;
            }
        }
        if (found) saveData(data);
        return found;
    },

    revokeAllSessions(username) {
        const data = loadData();
        const uname = username.toLowerCase();
        if (!data.users[uname]) return false;

        data.users[uname].activeSessions = [];
        saveData(data);
        return true;
    },

    userCount() {
        const data = loadData();
        return Object.keys(data.users).length;
    },

    recordUsage(tokens) {
        const data = loadData();
        data.stats.totalQueries = (data.stats.totalQueries || 0) + 1;
        data.stats.tokensUsed = (data.stats.tokensUsed || 0) + (tokens || 0);
        saveData(data);
    }
};

module.exports = db;
