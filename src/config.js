/**
 * Bot Configuration
 */

module.exports = {
    // Admin Telegram User ID (can approve payments)
    ADMIN_USER_ID: 5242019977,

    // Payment amount in USD
    PAYMENT_AMOUNT: 200,

    // Crypto wallet addresses
    WALLETS: {
        BTC: '35Hkg3HwXFhFpQL7HRaCZpwjUPWZXntd3B',
        USDT_BNB: '0x728e36e4d0208bd71791e6e36577e08bb249bf34',
        USDT_TRC20: 'TCErgbtg1wProaboQu2VVnbnXx772LCXny'
    },

    // Access code validity duration (12 hours)
    ACCESS_DURATION_HOURS: 12,

    // Company name for TTS
    COMPANY_NAME: process.env.COMPANY_NAME || 'SecureVerify'
};
