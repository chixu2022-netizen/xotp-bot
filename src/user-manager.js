/**
 * User and Access Code Management with Persistent Storage
 * - Access codes valid for 12 hours
 * - One code per user, single-use
 * - Payment tracking
 * - Persists to file for restart survival
 */

const fs = require('fs');
const path = require('path');
const { logger } = require('./logger');

// Storage file path
const DATA_FILE = path.join(__dirname, '..', 'data', 'users.json');

// In-memory storage (loaded from file on startup)
let users = new Map();  // userId -> { state, accessCode, expiresAt, username }
let accessCodes = new Map();  // code -> userId (for validation)
let pendingPayments = new Map();  // userId -> { createdAt, username }

const ACCESS_DURATION_MS = 12 * 60 * 60 * 1000;  // 12 hours

/**
 * Save data to file
 */
function saveData() {
    try {
        const dir = path.dirname(DATA_FILE);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }

        const data = {
            users: Object.fromEntries(users),
            accessCodes: Object.fromEntries(accessCodes),
            pendingPayments: Object.fromEntries(pendingPayments),
            savedAt: Date.now()
        };

        fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
        logger.info('User data saved to file');
    } catch (err) {
        logger.error('Failed to save user data', { error: err.message });
    }
}

/**
 * Load data from file
 */
function loadData() {
    try {
        if (fs.existsSync(DATA_FILE)) {
            const raw = fs.readFileSync(DATA_FILE, 'utf8');
            const data = JSON.parse(raw);

            users = new Map(Object.entries(data.users || {}));
            accessCodes = new Map(Object.entries(data.accessCodes || {}));
            pendingPayments = new Map(Object.entries(data.pendingPayments || {}));

            // Convert string keys back to numbers for user IDs
            const newUsers = new Map();
            for (const [key, value] of users) {
                newUsers.set(parseInt(key) || key, value);
            }
            users = newUsers;

            const newPending = new Map();
            for (const [key, value] of pendingPayments) {
                newPending.set(parseInt(key) || key, value);
            }
            pendingPayments = newPending;

            const newCodes = new Map();
            for (const [key, value] of accessCodes) {
                newCodes.set(key, parseInt(value) || value);
            }
            accessCodes = newCodes;

            logger.info('User data loaded from file', {
                users: users.size,
                pendingPayments: pendingPayments.size
            });
        }
    } catch (err) {
        logger.error('Failed to load user data', { error: err.message });
    }
}

// Load data on startup
loadData();

// Auto-save every 30 seconds
setInterval(saveData, 30000);

/**
 * Generate a random alphanumeric access code (mix of letters and numbers)
 */
function generateAccessCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';  // Exclude confusing chars like O/0, I/1
    let code = '';
    for (let i = 0; i < 8; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
}

/**
 * Get or create user record
 */
function getUser(userId) {
    if (!users.has(userId)) {
        users.set(userId, {
            state: 'new',
            accessCode: null,
            expiresAt: null,
            username: null,
            createdAt: Date.now()
        });
        saveData();
    }
    return users.get(userId);
}

/**
 * Check if user has valid access
 */
function hasValidAccess(userId) {
    const user = getUser(userId);
    if (user.state !== 'active') return false;
    if (!user.expiresAt || Date.now() > user.expiresAt) {
        user.state = 'expired';
        if (user.accessCode) {
            accessCodes.delete(user.accessCode);
            user.accessCode = null;
        }
        saveData();
        return false;
    }
    return true;
}

/**
 * Get remaining access time in human readable format
 */
function getRemainingTime(userId) {
    const user = getUser(userId);
    if (!user.expiresAt) return null;
    const remaining = user.expiresAt - Date.now();
    if (remaining <= 0) return null;

    const hours = Math.floor(remaining / (60 * 60 * 1000));
    const minutes = Math.floor((remaining % (60 * 60 * 1000)) / (60 * 1000));
    return `${hours}h ${minutes}m`;
}

/**
 * Validate an access code for a user
 */
function validateAccessCode(userId, code) {
    const normalizedCode = code.toUpperCase().trim();

    // Check if code exists and belongs to this user
    const codeOwner = accessCodes.get(normalizedCode);
    if (!codeOwner || codeOwner !== userId) {
        return { valid: false, reason: 'Invalid access code' };
    }

    const user = getUser(userId);
    if (user.state !== 'pending_activation') {
        return { valid: false, reason: 'Code already used or expired' };
    }

    // Activate the user
    user.state = 'active';
    user.expiresAt = Date.now() + ACCESS_DURATION_MS;
    saveData();

    return { valid: true, expiresAt: user.expiresAt };
}

/**
 * Mark user as pending payment
 */
function setPendingPayment(userId, username) {
    const user = getUser(userId);
    user.state = 'pending_payment';
    user.username = username;
    pendingPayments.set(userId, {
        createdAt: Date.now(),
        username
    });
    saveData();
}

/**
 * Approve payment and generate access code (admin only)
 */
function approvePayment(userId) {
    const user = getUser(userId);
    if (!user) return { success: false, reason: 'User not found' };

    // Generate new access code
    const code = generateAccessCode();

    // Clear old code if exists
    if (user.accessCode) {
        accessCodes.delete(user.accessCode);
    }

    // Set new code
    user.accessCode = code;
    user.state = 'pending_activation';
    accessCodes.set(code, userId);

    // Remove from pending
    pendingPayments.delete(userId);
    saveData();

    return { success: true, code };
}

/**
 * Get all pending payments
 */
function getPendingPayments() {
    const pending = [];
    for (const [oduserId, data] of pendingPayments) {
        pending.push({
            oduserId,
            username: data.username,
            since: new Date(data.createdAt).toISOString()
        });
    }
    return pending;
}

/**
 * Get user by username (for admin commands)
 */
function findUserByUsername(username) {
    const normalizedUsername = username.replace('@', '').toLowerCase();
    for (const [userId, data] of users) {
        if (data.username && data.username.toLowerCase() === normalizedUsername) {
            return userId;
        }
    }
    return null;
}

/**
 * Check if user has accepted terms
 */
function hasAcceptedTerms(userId) {
    const user = getUser(userId);
    return user.termsAccepted === true;
}

/**
 * Mark user as having accepted terms
 */
function markTermsAccepted(userId) {
    const user = getUser(userId);
    user.termsAccepted = true;
    user.termsAcceptedAt = Date.now();
    saveData();
}

/**
 * Reset user (for testing or re-subscription)
 */
function resetUser(userId) {
    const user = getUser(userId);
    if (user.accessCode) {
        accessCodes.delete(user.accessCode);
    }
    user.state = 'new';
    user.accessCode = null;
    user.expiresAt = null;
    pendingPayments.delete(userId);
    saveData();
}

module.exports = {
    getUser,
    hasValidAccess,
    hasAcceptedTerms,
    markTermsAccepted,
    getRemainingTime,
    validateAccessCode,
    setPendingPayment,
    approvePayment,
    getPendingPayments,
    findUserByUsername,
    resetUser,
    generateAccessCode,
    saveData,
    loadData
};
