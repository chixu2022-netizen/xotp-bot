# SecureVerify OTP Call Bot

A Telegram bot that initiates Twilio outbound verification calls to collect DTMF codes.

## Features

- 📞 **Outbound calls** via `/call +number` command
- 🔢 **DTMF collection** (4-8 digits + #)
- 🔁 **Auto-retry** if no input received
- ⏱️ **Rate limiting** (1 call/number/5min, 5 calls/user/day)
- 🚫 **Opt-out** via `/stop` command
- 📝 **Logging** with phone number masking

## Prerequisites

- Node.js 18+
- [Twilio account](https://www.twilio.com/) with verified phone number
- [Telegram bot](https://t.me/BotFather) token
- [ngrok](https://ngrok.com/) (for local development)

## Quick Start

### 1. Install dependencies

```bash
cd xotp-bot
npm install
```

### 2. Configure environment

```bash
cp .env.example .env
```

Edit `.env` with your credentials:

```env
TELEGRAM_BOT_TOKEN=your_telegram_bot_token
TWILIO_ACCOUNT_SID=your_twilio_account_sid
TWILIO_AUTH_TOKEN=your_twilio_auth_token
TWILIO_PHONE_NUMBER=+1XXXXXXXXXX
COMPANY_NAME=SecureVerify
WEBHOOK_BASE_URL=https://your-ngrok-url.ngrok.io
PORT=3000
```

### 3. Start ngrok (for local development)

```bash
ngrok http 3000
```

Copy the `https://` URL and set it as `WEBHOOK_BASE_URL` in `.env`.

### 4. Run the bot

```bash
npm start
```

## Commands

| Command | Description |
|---------|-------------|
| `/call +number [note]` | Initiate verification call |
| `/stop +number` | Block future calls to number |
| `/unblock +number` | Unblock a number |
| `/status` | View your daily usage |

## How It Works

1. User sends `/call +1234567890` in Telegram
2. Bot checks rate limits and opt-out status
3. Bot initiates Twilio outbound call
4. Call plays branded TTS prompt asking for digits
5. Caller enters verification code + #
6. Twilio webhook sends digits to bot
7. Bot sends digits back to Telegram user

## Security Notes

- Never generates or sends codes during the call
- All TTS prompts include company branding
- Phone numbers are masked in logs
- No persistent storage of verification codes
- Twilio signature validation for webhooks (production)

## Rate Limits

- **Per phone number**: 1 call every 5 minutes
- **Per user**: 5 calls per day

## Project Structure

```
xotp-bot/
├── src/
│   ├── index.js          # Entry point
│   ├── bot.js            # Telegram bot logic
│   ├── twilio-service.js # Twilio integration
│   ├── webhook-server.js # Express webhooks
│   ├── rate-limiter.js   # Rate limiting
│   ├── storage.js        # In-memory storage
│   └── logger.js         # Winston logging
├── .env.example
├── .gitignore
├── package.json
└── README.md
```

## License

MIT
