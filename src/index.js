require('dotenv').config();

const bot = require('./bot');
const { startServer, setBotInstance } = require('./webhook-server');
const storage = require('./storage');
const { logger } = require('./logger');

const PORT = process.env.PORT || 3000;

async function main() {
    // Validate required environment variables
    const required = ['TELEGRAM_BOT_TOKEN', 'TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_PHONE_NUMBER', 'WEBHOOK_BASE_URL'];
    const missing = required.filter(key => !process.env[key]);

    if (missing.length > 0) {
        logger.error('Missing required environment variables', { missing });
        console.error(`\n❌ Missing environment variables: ${missing.join(', ')}`);
        console.error('Please copy .env.example to .env and fill in your credentials.\n');
        process.exit(1);
    }

    // Connect bot instance to webhook server
    setBotInstance(bot);

    // Start webhook server
    await startServer(PORT);

    // Start Telegram bot (don't await - launch() runs indefinitely)
    bot.launch({ dropPendingUpdates: true }).catch(err => {
        logger.error('Telegram bot error', { error: err.message });
    });
    logger.info('Telegram bot started');

    // Cleanup old data periodically (every 5 minutes)
    setInterval(() => {
        storage.cleanup();
    }, 5 * 60 * 1000);

    console.log(`
╔════════════════════════════════════════════════════════════╗
║                                                            ║
║   🤖 SecureVerify OTP Call Bot is running!                ║
║                                                            ║
║   Telegram: Bot is active                                  ║
║   Webhook:  http://localhost:${PORT}                         ║
║                                                            ║
║   Make sure WEBHOOK_BASE_URL is set to your public URL    ║
║   (e.g., your ngrok URL for local development)            ║
║                                                            ║
╚════════════════════════════════════════════════════════════╝
  `);
}

// Graceful shutdown
process.once('SIGINT', () => {
    logger.info('Received SIGINT, shutting down...');
    bot.stop('SIGINT');
    process.exit(0);
});

process.once('SIGTERM', () => {
    logger.info('Received SIGTERM, shutting down...');
    bot.stop('SIGTERM');
    process.exit(0);
});

main().catch((err) => {
    logger.error('Failed to start', { error: err.message });
    console.error('Failed to start:', err);
    process.exit(1);
});
