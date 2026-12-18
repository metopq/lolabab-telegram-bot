import 'dotenv/config';
import { AppDatabase } from './db/database.js';
import { AiPersonaService } from './services/aiService.js';
import { createTelegramBot } from './bot/telegramBot.js';
import { createApiServer } from './server/api.js';
import { ProactiveCheckInService } from './services/proactiveService.js';
import { RedditStyleTrainer } from './services/redditTrainer.js';

async function main(): Promise<void> {
  const port = Number(process.env.PORT ?? 3000);
  const botToken = (process.env.TELEGRAM_BOT_TOKEN ?? '').trim();
  const webhookUrl = (process.env.WEBHOOK_URL ?? process.env.RENDER_EXTERNAL_URL ?? '').trim();
  const webAppUrl = (process.env.WEBAPP_URL ?? webhookUrl ?? '').trim();
  const freeDailyMessages = Number(process.env.FREE_DAILY_MESSAGES ?? 25);
  const allowDevBypass = process.env.ALLOW_DEV_BYPASS === 'true';

  const db = new AppDatabase();
  await db.init();
  const ai = new AiPersonaService(
    process.env.GEMINI_API_KEY,
    process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
  );

  let botUsername: string | undefined;
  let botInstance: ReturnType<typeof createTelegramBot> | undefined;
  const hasRealToken = Boolean(botToken && botToken !== 'your_telegram_bot_token_here' && botToken.includes(':'));

  if (hasRealToken) {
    botInstance = createTelegramBot({ token: botToken, webAppUrl, freeDailyMessages }, db, ai);
    try {
      const me = await botInstance.api.getMe();
      botUsername = me.username;
      console.log(`[Bot] Connected as @${me.username}`);
      if (webhookUrl && webhookUrl.startsWith('https://')) {
        const fullWebhook = `${webhookUrl.replace(/\/$/, '')}/telegram/webhook`;
        await botInstance.api.setWebhook(fullWebhook);
        console.log(`[Bot] Webhook set to ${fullWebhook}`);
      } else {
        await botInstance.api.deleteWebhook({ drop_pending_updates: false }).catch(() => {});
        botInstance.start({
          onStart: () => console.log('[Bot] Long polling started.'),
        });
      }
      const proactive = new ProactiveCheckInService(botInstance, db, ai);
      proactive.start();
      const trainer = new RedditStyleTrainer(db, ai);
      trainer.start();
    } catch (err) {
      console.error('[Bot] Failed to connect with TELEGRAM_BOT_TOKEN:', err);
    }
  } else {
    console.log('[Bot] TELEGRAM_BOT_TOKEN not configured. Running Mini App server only.');
  }

  const app = createApiServer(
    {
      botToken,
      botUsername,
      freeDailyMessages,
      allowDevBypass,
      bot: botInstance,
    },
    db,
    ai
  );

  app.listen(port, () => {
    console.log(`[Server] Mini App & API listening on http://localhost:${port}`);
    console.log(`[AI] Active provider: ${ai.activeProviderName} | Live: ${ai.isLiveAiEnabled ? 'ON' : 'DEMO FALLBACK'}`);
  });
}

process.on('unhandledRejection', (err) => {
  console.error('[Process] Unhandled rejection (kept alive):', err);
});

process.on('uncaughtException', (err) => {
  console.error('[Process] Uncaught exception (kept alive):', err);
});

main().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
