const { Telegraf } = require('telegraf');
const twilioService = require('./twilio-service');
let telnyxService = null;
try {
    telnyxService = require('./telnyx-service');
} catch (e) {
    // Telnyx not configured
}
const rateLimiter = require('./rate-limiter');
const storage = require('./storage');
const userManager = require('./user-manager');
const config = require('./config');
const { logger, maskPhone } = require('./logger');

const bot = new Telegraf(process.env.TELEGRAM_BOT_TOKEN);

// Admin user ID (set from env or config)
const ADMIN_ID = process.env.ADMIN_USER_ID ? parseInt(process.env.ADMIN_USER_ID) : config.ADMIN_USER_ID;

// Voice provider selection (twilio or telnyx)
const VOICE_PROVIDER = process.env.VOICE_PROVIDER || 'twilio';

/**
 * Get the active voice service
 */
function getVoiceService() {
    if (VOICE_PROVIDER === 'telnyx' && telnyxService) {
        return { service: telnyxService, name: 'telnyx' };
    }
    return { service: twilioService, name: 'twilio' };
}

// Validate E.164 phone number format
function parsePhoneNumber(text) {
    const match = text.match(/^\+?([1-9]\d{6,14})$/);
    if (match) {
        return '+' + match[1];
    }
    return null;
}

// Generate unique call ID
function generateCallId() {
    return `call_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

// Check if user is admin
function isAdmin(userId) {
    return ADMIN_ID && userId === ADMIN_ID;
}

// Payment instructions message
function getPaymentMessage() {
    return `💳 **Payment Required**

To access SecureVerify OTP Bot, please send **$${config.PAYMENT_AMOUNT} USD** to one of the following wallets:

**Bitcoin (BTC):**
\`${config.WALLETS.BTC}\`

**USDT (BNB/BEP20):**
\`${config.WALLETS.USDT_BNB}\`

**USDT (TRC20):**
\`${config.WALLETS.USDT_TRC20}\`

After payment, click /paid to notify us.
Your access code will be sent within minutes after verification.

⏰ Access is valid for **${config.ACCESS_DURATION_HOURS} hours** after activation.`;
}

// Welcome message for first-time users
function getWelcomeMessage() {
    return `🔐 *Welcome to xOTP Bot*

━━━━━━━━━━━━━━━━━━━━

📖 *How It Works:*
1️⃣ Subscribe by making a payment
2️⃣ Receive your activation code
3️⃣ Use \`/call +number\` to initiate a verification call
4️⃣ The recipient enters their OTP code on the keypad
5️⃣ The code is delivered back to you instantly

━━━━━━━━━━━━━━━━━━━━

📜 *Terms & Conditions:*
• This service is provided *as-is* with no guarantees of uptime or call completion
• All sales are *final* — no refunds once access is activated
• Access is valid for *${config.ACCESS_DURATION_HOURS} hours* per subscription
• We are not responsible for how you use this service
• We reserve the right to terminate access at any time without notice

━━━━━━━━━━━━━━━━━━━━

⚠️ *Rules & Usage Policy:*
• Do *not* use this service for illegal activities
• Do *not* spam or harass phone numbers
• Rate limits apply: *1 call per number every 5 minutes*, max *5 calls per day*
• Abusing the service will result in a permanent ban
• Numbers that opt out via /stop cannot be called again
• You are solely responsible for your use of this bot

━━━━━━━━━━━━━━━━━━━━

By continuing, you confirm that you have read, understood, and agree to the above terms, conditions, and usage policy.`;
}

// /start command
bot.start((ctx) => {
    const userId = ctx.from.id;
    const username = ctx.from.username || ctx.from.first_name;

    // Check if user has valid access
    if (userManager.hasValidAccess(userId)) {
        const remaining = userManager.getRemainingTime(userId);
        return ctx.reply(
            `✅ *Welcome back!*\n\n` +
            `Your access is active. Time remaining: *${remaining}*\n\n` +
            `Use /call +number to make a verification call.\n` +
            `Use /status to check your usage.`,
            { parse_mode: 'Markdown' }
        );
    }

    const user = userManager.getUser(userId);

    // If user has a pending activation code
    if (user.state === 'pending_activation') {
        return ctx.reply(
            `🔐 **Enter Your Access Code**\n\n` +
            `You have a pending access code. Please enter it to activate your ${config.ACCESS_DURATION_HOURS}-hour access.\n\n` +
            `Example: \`ABC12345\``,
            { parse_mode: 'Markdown' }
        );
    }

    // First-time user or hasn't accepted terms yet — show welcome message
    if (!userManager.hasAcceptedTerms(userId)) {
        user.username = username;
        return ctx.reply(getWelcomeMessage(), {
            parse_mode: 'Markdown',
            reply_markup: {
                inline_keyboard: [[
                    { text: '✅ I Agree & Continue', callback_data: 'accept_terms' }
                ]]
            }
        });
    }

    // Returning user who already accepted terms — show payment
    user.username = username;
    ctx.reply(getPaymentMessage(), { parse_mode: 'Markdown' });
});

// Callback handler for terms acceptance button
bot.action('accept_terms', (ctx) => {
    const userId = ctx.from.id;

    // Mark terms as accepted
    userManager.markTermsAccepted(userId);

    // Remove the inline button
    ctx.editMessageReplyMarkup({ inline_keyboard: [] }).catch(() => { });

    // Send payment instructions
    ctx.reply(getPaymentMessage(), { parse_mode: 'Markdown' });

    logger.info('User accepted terms', { userId, username: ctx.from.username || ctx.from.first_name });
});

// /paid command - user claims they paid
bot.command('paid', (ctx) => {
    const userId = ctx.from.id;
    const username = ctx.from.username || ctx.from.first_name;

    if (userManager.hasValidAccess(userId)) {
        return ctx.reply('✅ You already have active access!');
    }

    userManager.setPendingPayment(userId, username);

    ctx.reply(
        `✅ **Payment Notification Received**\n\n` +
        `Thank you! Your payment is being verified.\n` +
        `You will receive your access code shortly.\n\n` +
        `⏳ Please wait for confirmation...`,
        { parse_mode: 'Markdown' }
    );

    // Notify admin
    if (ADMIN_ID) {
        bot.telegram.sendMessage(
            ADMIN_ID,
            `💰 **New Payment Claim**\n\n` +
            `User: @${username} (ID: \`${userId}\`)\n` +
            `Time: ${new Date().toISOString()}\n\n` +
            `To approve: \`/approve ${userId}\``,
            { parse_mode: 'Markdown' }
        ).catch(err => logger.error('Failed to notify admin', { error: err.message }));
    }

    logger.info('Payment claimed', { userId, username });
});

// /approve command (admin only) - approve payment and generate code
bot.command('approve', (ctx) => {
    const adminId = ctx.from.id;

    if (!isAdmin(adminId)) {
        return ctx.reply('❌ Unauthorized');
    }

    const args = ctx.message.text.split(' ').slice(1);
    if (args.length === 0) {
        return ctx.reply('Usage: /approve <user_id> or /approve @username');
    }

    let targetUserId = args[0];

    // If it's a username, find the user ID
    if (targetUserId.startsWith('@')) {
        const foundId = userManager.findUserByUsername(targetUserId);
        if (!foundId) {
            return ctx.reply(`❌ User ${targetUserId} not found`);
        }
        targetUserId = foundId;
    } else {
        targetUserId = parseInt(targetUserId);
    }

    const result = userManager.approvePayment(targetUserId);

    if (!result.success) {
        return ctx.reply(`❌ ${result.reason}`);
    }

    // Send access code to user
    bot.telegram.sendMessage(
        targetUserId,
        `🎉 **Payment Verified!**\n\n` +
        `Your access code is:\n\n` +
        `🔑 \`${result.code}\`\n\n` +
        `Enter this code to activate your **${config.ACCESS_DURATION_HOURS}-hour** access.\n` +
        `Simply type the code and send it.`,
        { parse_mode: 'Markdown' }
    ).catch(err => logger.error('Failed to send code to user', { error: err.message }));

    ctx.reply(`✅ Approved! Access code \`${result.code}\` sent to user ${targetUserId}`, { parse_mode: 'Markdown' });
    logger.info('Payment approved', { adminId, targetUserId, code: result.code });
});

// /pending command (admin only) - list pending payments
bot.command('pending', (ctx) => {
    if (!isAdmin(ctx.from.id)) {
        return ctx.reply('❌ Unauthorized');
    }

    const pending = userManager.getPendingPayments();

    if (pending.length === 0) {
        return ctx.reply('📭 No pending payments');
    }

    let message = '💰 **Pending Payments:**\n\n';
    pending.forEach((p, i) => {
        message += `${i + 1}. @${p.username} (ID: \`${p.oduserId}\`)\n   Since: ${p.since}\n   Approve: \`/approve ${p.oduserId}\`\n\n`;
    });

    ctx.reply(message, { parse_mode: 'Markdown' });
});

// /call command
bot.command('call', async (ctx) => {
    const userId = ctx.from.id;
    const chatId = ctx.chat.id;

    // Check access
    if (!isAdmin(userId) && !userManager.hasValidAccess(userId)) {
        const user = userManager.getUser(userId);
        if (user.state === 'pending_activation') {
            return ctx.reply('🔐 Please enter your access code first to activate your subscription.');
        }
        return ctx.reply('❌ You need an active subscription to use this feature.\n\nUse /start to see payment options.');
    }

    const args = ctx.message.text.split(' ').slice(1);

    if (args.length === 0) {
        return ctx.reply(
            '❌ Please provide a phone number.\n\n' +
            '**Usage:**\n' +
            '`/call +1234567890`\n' +
            '`/call +1234567890 from:+0987654321`\n' +
            '`/call +1234567890 from:+0987654321 [note]`',
            { parse_mode: 'Markdown' }
        );
    }

    const phoneNumber = parsePhoneNumber(args[0]);
    if (!phoneNumber) {
        return ctx.reply('❌ Invalid phone number format.\n\nPlease use E.164 format: `+1234567890`', { parse_mode: 'Markdown' });
    }

    // Parse optional from: parameter for custom caller ID
    let fromNumber = null;
    let noteArgs = [];

    for (let i = 1; i < args.length; i++) {
        if (args[i].toLowerCase().startsWith('from:')) {
            const fromValue = args[i].substring(5);
            fromNumber = parsePhoneNumber(fromValue);
            if (!fromNumber) {
                return ctx.reply('❌ Invalid caller ID format.\n\nUse: `from:+1234567890`', { parse_mode: 'Markdown' });
            }
        } else {
            noteArgs.push(args[i]);
        }
    }

    const note = noteArgs.length > 0 ? noteArgs.join(' ') : null;

    // Check opt-out
    if (storage.isOptedOut(phoneNumber)) {
        logger.warn('Call blocked - opted out', { phone: maskPhone(phoneNumber), userId });
        return ctx.reply('🚫 This number has opted out of verification calls.');
    }

    // Check rate limits (skip for admin)
    if (!isAdmin(userId)) {
        const rateCheck = rateLimiter.checkRateLimit(phoneNumber, userId);
        if (!rateCheck.allowed) {
            return ctx.reply(rateCheck.reason);
        }
    }

    // Initiate the call
    const callId = generateCallId();

    try {
        const remaining = userManager.getRemainingTime(userId);
        const { service, name: providerName } = getVoiceService();

        ctx.reply(
            `📞 Initiating call to ${maskPhone(phoneNumber)}...` +
            `${fromNumber ? `\n📱 Caller ID: ${maskPhone(fromNumber)}` : ''}` +
            `${note ? `\n📝 Note: ${note}` : ''}` +
            `${remaining ? `\n⏰ Access: ${remaining} remaining` : ''}` +
            `\n🔌 Provider: ${providerName}`
        );

        // Store call session
        storage.addCall(callId, {
            phoneNumber,
            fromNumber,
            userId,
            chatId,
            note,
            provider: providerName
        });

        await service.initiateCall(phoneNumber, callId, fromNumber);

        // Record for rate limiting
        if (!isAdmin(userId)) {
            rateLimiter.recordCall(phoneNumber, userId);
        }

        logger.info('Call initiated via Telegram', {
            phone: maskPhone(phoneNumber),
            from: fromNumber ? maskPhone(fromNumber) : 'default',
            userId,
            callId,
            note: note ? 'yes' : 'no'
        });

    } catch (err) {
        logger.error('Failed to initiate call', { error: err.message, callId });
        storage.removeCall(callId);
        ctx.reply(`❌ Failed to initiate call: ${err.message}`);
    }
});

// /stop command - opt out a number
bot.command('stop', (ctx) => {
    const userId = ctx.from.id;

    if (!isAdmin(userId) && !userManager.hasValidAccess(userId)) {
        return ctx.reply('❌ You need an active subscription to use this feature.');
    }

    const args = ctx.message.text.split(' ').slice(1);

    if (args.length === 0) {
        return ctx.reply('❌ Please provide a phone number.\n\nUsage: `/stop +1234567890`', { parse_mode: 'Markdown' });
    }

    const phoneNumber = parsePhoneNumber(args[0]);
    if (!phoneNumber) {
        return ctx.reply('❌ Invalid phone number format.');
    }

    storage.addOptOut(phoneNumber, userId);
    logger.info('Number opted out', { phone: maskPhone(phoneNumber), userId });

    ctx.reply(`✅ Number ${maskPhone(phoneNumber)} has been blocked from future calls.`);
});

// /unblock command - remove opt out
bot.command('unblock', (ctx) => {
    const userId = ctx.from.id;

    if (!isAdmin(userId) && !userManager.hasValidAccess(userId)) {
        return ctx.reply('❌ You need an active subscription to use this feature.');
    }

    const args = ctx.message.text.split(' ').slice(1);

    if (args.length === 0) {
        return ctx.reply('❌ Please provide a phone number.\n\nUsage: `/unblock +1234567890`', { parse_mode: 'Markdown' });
    }

    const phoneNumber = parsePhoneNumber(args[0]);
    if (!phoneNumber) {
        return ctx.reply('❌ Invalid phone number format.');
    }

    if (!storage.isOptedOut(phoneNumber)) {
        return ctx.reply('ℹ️ This number is not blocked.');
    }

    storage.removeOptOut(phoneNumber);
    logger.info('Number unblocked', { phone: maskPhone(phoneNumber), userId });

    ctx.reply(`✅ Number ${maskPhone(phoneNumber)} has been unblocked.`);
});

// /status command
bot.command('status', (ctx) => {
    const userId = ctx.from.id;
    const stats = rateLimiter.getUserStats(userId);
    const hasAccess = userManager.hasValidAccess(userId);
    const remaining = userManager.getRemainingTime(userId);

    let message = `📊 **Your Status**\n\n`;

    if (isAdmin(userId)) {
        message += `👑 **Admin Access**\n\n`;
    } else if (hasAccess) {
        message += `✅ **Subscription Active**\n⏰ Time remaining: ${remaining}\n\n`;
    } else {
        message += `❌ **No Active Subscription**\nUse /start to subscribe.\n\n`;
    }

    message += `📞 Calls today: ${stats.callsToday}/${stats.maxDaily}`;

    ctx.reply(message, { parse_mode: 'Markdown' });
});

// /help command
bot.command('help', (ctx) => {
    const userId = ctx.from.id;

    let message = `📖 **SecureVerify OTP Bot Help**\n\n`;

    message += `**User Commands:**\n`;
    message += `• /start - Start or check subscription\n`;
    message += `• /paid - Notify after payment\n`;
    message += `• /call +number - Make verification call\n`;
    message += `• /call +number from:+callerID - Call with custom caller ID\n`;
    message += `• /stop +number - Block a number\n`;
    message += `• /unblock +number - Unblock a number\n`;
    message += `• /status - Check your status\n`;

    if (isAdmin(userId)) {
        message += `\n**Admin Commands:**\n`;
        message += `• /approve <user_id> - Approve payment\n`;
        message += `• /pending - List pending payments\n`;
    }

    ctx.reply(message, { parse_mode: 'Markdown' });
});

// Handle text messages (access code validation)
bot.on('text', (ctx) => {
    const userId = ctx.from.id;
    const text = ctx.message.text.trim();

    // Skip if it's a command
    if (text.startsWith('/')) return;

    const user = userManager.getUser(userId);

    // Check if user is pending activation (waiting to enter code)
    if (user.state === 'pending_activation') {
        const result = userManager.validateAccessCode(userId, text);

        if (result.valid) {
            const remaining = userManager.getRemainingTime(userId);
            ctx.reply(
                `🎉 **Access Activated!**\n\n` +
                `Your ${config.ACCESS_DURATION_HOURS}-hour access is now active.\n` +
                `⏰ Expires in: ${remaining}\n\n` +
                `Use /call +number to make verification calls.\n` +
                `Use /status to check your remaining time.`,
                { parse_mode: 'Markdown' }
            );
            logger.info('Access activated', { userId, expiresAt: result.expiresAt });
        } else {
            ctx.reply(`❌ ${result.reason}\n\nPlease try again or contact support.`);
        }
        return;
    }

    // Handle "stop" or "no" text
    if (text.toLowerCase() === 'stop' || text.toLowerCase() === 'no') {
        ctx.reply(
            '⚠️ To block a specific number from receiving calls, use:\n\n' +
            '`/stop +1234567890`',
            { parse_mode: 'Markdown' }
        );
    }
});

// Error handling
bot.catch((err, ctx) => {
    logger.error('Bot error', { error: err.message, updateType: ctx.updateType });
});

module.exports = bot;
