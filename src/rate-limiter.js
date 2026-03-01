const storage = require('./storage');
const { logger, maskPhone } = require('./logger');

const PHONE_COOLDOWN_MS = 5 * 60 * 1000;  // 5 minutes
const MAX_DAILY_CALLS = 5;

/**
 * Check if a call is allowed based on rate limits
 * @param {string} phoneNumber - Phone number to call
 * @param {number} userId - Telegram user ID
 * @returns {{ allowed: boolean, reason?: string }}
 */
function checkRateLimit(phoneNumber, userId) {
    const now = Date.now();
    const today = new Date().toISOString().split('T')[0];
    const userDailyKey = `${userId}-${today}`;

    // Check phone number cooldown (1 call per 5 minutes)
    const lastPhoneCall = storage.phoneCallTimes.get(phoneNumber);
    if (lastPhoneCall && now - lastPhoneCall < PHONE_COOLDOWN_MS) {
        const remainingSec = Math.ceil((PHONE_COOLDOWN_MS - (now - lastPhoneCall)) / 1000);
        logger.warn(`Rate limit: phone cooldown`, { phone: maskPhone(phoneNumber), remainingSec });
        return {
            allowed: false,
            reason: `⏳ This number was called recently. Please wait ${remainingSec} seconds.`
        };
    }

    // Check user daily limit (5 calls per day)
    const dailyCount = storage.userDailyCalls.get(userDailyKey) || 0;
    if (dailyCount >= MAX_DAILY_CALLS) {
        logger.warn(`Rate limit: daily cap`, { userId, dailyCount });
        return {
            allowed: false,
            reason: `🚫 You've reached your daily limit of ${MAX_DAILY_CALLS} calls. Try again tomorrow.`
        };
    }

    return { allowed: true };
}

/**
 * Record that a call was made (call AFTER successful initiation)
 * @param {string} phoneNumber 
 * @param {number} userId 
 */
function recordCall(phoneNumber, userId) {
    const now = Date.now();
    const today = new Date().toISOString().split('T')[0];
    const userDailyKey = `${userId}-${today}`;

    storage.phoneCallTimes.set(phoneNumber, now);
    storage.userDailyCalls.set(userDailyKey, (storage.userDailyCalls.get(userDailyKey) || 0) + 1);

    logger.info(`Call recorded`, { phone: maskPhone(phoneNumber), userId });
}

/**
 * Get usage stats for a user
 * @param {number} userId 
 * @returns {{ callsToday: number, maxDaily: number }}
 */
function getUserStats(userId) {
    const today = new Date().toISOString().split('T')[0];
    const userDailyKey = `${userId}-${today}`;
    const callsToday = storage.userDailyCalls.get(userDailyKey) || 0;

    return { callsToday, maxDaily: MAX_DAILY_CALLS };
}

module.exports = { checkRateLimit, recordCall, getUserStats };
