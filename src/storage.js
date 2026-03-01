/**
 * In-memory storage for call sessions, opt-outs, and rate limits.
 * No sensitive codes are stored long-term.
 */

// Active call sessions: callSid -> { chatId, phoneNumber, userId, timestamp }
const activeCalls = new Map();

// Opt-out list: phoneNumber -> { blockedBy: userId, timestamp }
const optOutList = new Map();

// Rate limits
const phoneCallTimes = new Map();  // phoneNumber -> lastCallTimestamp
const userDailyCalls = new Map();  // `${userId}-${dateString}` -> count

module.exports = {
    activeCalls,
    optOutList,
    phoneCallTimes,
    userDailyCalls,

    // Call session management
    addCall(callSid, data) {
        activeCalls.set(callSid, { ...data, timestamp: Date.now() });
    },

    getCall(callSid) {
        return activeCalls.get(callSid);
    },

    removeCall(callSid) {
        activeCalls.delete(callSid);
    },

    // Opt-out management
    addOptOut(phoneNumber, userId) {
        optOutList.set(phoneNumber, { blockedBy: userId, timestamp: Date.now() });
    },

    isOptedOut(phoneNumber) {
        return optOutList.has(phoneNumber);
    },

    removeOptOut(phoneNumber) {
        optOutList.delete(phoneNumber);
    },

    // Cleanup old entries (run periodically)
    cleanup() {
        const now = Date.now();
        const fiveMinutes = 5 * 60 * 1000;
        const oneDay = 24 * 60 * 60 * 1000;

        // Clean up old phone rate limits
        for (const [phone, timestamp] of phoneCallTimes) {
            if (now - timestamp > fiveMinutes) {
                phoneCallTimes.delete(phone);
            }
        }

        // Clean up old daily counters
        const today = new Date().toISOString().split('T')[0];
        for (const key of userDailyCalls.keys()) {
            if (!key.includes(today)) {
                userDailyCalls.delete(key);
            }
        }

        // Clean up stale call sessions (older than 10 minutes)
        for (const [callSid, data] of activeCalls) {
            if (now - data.timestamp > 10 * 60 * 1000) {
                activeCalls.delete(callSid);
            }
        }
    }
};
