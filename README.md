# SparkChat 18+ — Telegram Bot & Mini App (AI Personas)

An 18+ age-gated Telegram Bot and mobile-first Mini App featuring multiple Girl & Boy AI personas, conversation memory, referral growth (`+10` bonus messages per invite), and content safety guardrails.

## Setup with Your Telegram Bot

1. **Create a Bot on Telegram:**
   - Open `@BotFather` in Telegram and send `/newbot`.
   - Copy your bot token.

2. **Configure `.env`:**
   Copy `.env.example` to `.env` and fill in your values:
   ```env
   TELEGRAM_BOT_TOKEN=123456789:your_botfather_token
   GEMINI_API_KEY=your_gemini_api_key
   WEBAPP_URL=https://your-public-https-url.com
   PORT=3000
   ```
   *(If `GEMINI_API_KEY` is omitted, the bot runs in demo-reply mode so you can test the flow immediately.)*

3. **Run the App:**
   ```bash
   npm run build
   npm start
   ```
   Or for development:
   ```bash
   npm run dev
   ```

4. **Connect the Mini App (Optional for HTTPS):**
   - Telegram requires an `https://` URL for Mini Apps (e.g. via `ngrok http 3000`, Cloudflare Tunnel, or your production host).
   - Set `WEBAPP_URL` in `.env` to that `https://` URL, or register it via `@BotFather` -> `/setmenubutton`.

## Bot Commands
- `/start` — Welcome, referral tracking (`?start=ref_<id>`), and persona quick-picker
- `/personas` — Switch between Girl & Boy AI personas
- `/verify YYYY-MM-DD` — Complete 18+ age verification directly in chat
- `/invite` — Get your personal referral link (`+10` bonus messages per friend)
- `/reset` — Clear chat history with the current persona
