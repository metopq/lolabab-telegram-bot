import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'node:path';
import { webhookCallback, type Bot } from 'grammy';
import { AppDatabase, FREE_MONTHLY_TOKENS, type UserRecord } from '../db/database.js';
import { PERSONAS, getPersonaById } from '../personas/catalog.js';
import { TOKEN_PLANS, getPlanById } from '../billing/plans.js';
import { AiPersonaService, SUPPORTED_LANGUAGES } from '../services/aiService.js';
import { NeuralTtsService, type VoiceStyle } from '../services/ttsService.js';
import { VideoDanceService } from '../services/videoService.js';
import { checkMessageSafety, isAtLeast18 } from '../utils/safety.js';
import { extractLearnableUserPhrase } from '../services/redditTrainer.js';
import { verifyTelegramInitData } from '../utils/telegramAuth.js';

export interface ApiConfig {
  botToken: string;
  botUsername?: string;
  freeDailyMessages: number;
  allowDevBypass: boolean;
  bot?: Bot;
}

interface AuthedRequest extends Request {
  tgUser?: UserRecord;
}

export function createApiServer(
  config: ApiConfig,
  db: AppDatabase,
  ai: AiPersonaService
): express.Express {
  const app = express();
  const tts = new NeuralTtsService();
  const videoService = new VideoDanceService();
  app.use(express.json({ limit: '5mb' }));

  const publicDir = path.resolve(process.cwd(), 'public');
  app.use(express.static(publicDir));

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      liveAi: ai.isLiveAiEnabled,
      totalUsers: db.getTotalUsers(),
    });
  });

  if (config.bot) {
    app.post(
      '/telegram/webhook',
      webhookCallback(config.bot, 'express', {
        timeoutMilliseconds: 25_000,
        onTimeout: 'return',
      })
    );
  }

  app.get('/api/personas', (_req, res) => {
    const publicPersonas = PERSONAS.map(({ systemPrompt: _ignored, ...rest }) => rest);
    res.json({ personas: publicPersonas });
  });

  app.get('/api/plans', (_req, res) => {
    res.json({ plans: TOKEN_PLANS });
  });

  function requireTelegramAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
    const rawInitData =
      (req.headers['x-telegram-init-data'] as string | undefined) ??
      (req.body?.initData as string | undefined) ??
      '';

    if (rawInitData && config.botToken) {
      const verified = verifyTelegramInitData(rawInitData, config.botToken);
      if (!verified) {
        res.status(401).json({ error: 'Invalid Telegram initData signature.' });
        return;
      }

      const user = db.upsertUser(
        verified.user.id,
        verified.user.first_name,
        verified.user.username
      );

      if (verified.startParam?.startsWith('ref_')) {
        const referrerId = Number(verified.startParam.slice(4));
        if (Number.isInteger(referrerId) && referrerId > 0) {
          db.applyReferral(referrerId, verified.user.id);
        }
      }

      req.tgUser = db.getUser(user.telegram_id)!;
      next();
      return;
    }

    if (config.allowDevBypass) {
      req.tgUser = db.upsertUser(999999999, 'DemoUser', 'demo_user');
      next();
      return;
    }

    res.status(401).json({ error: 'Telegram authentication required.' });
  }

  app.get('/api/me', requireTelegramAuth, (req: AuthedRequest, res: Response) => {
    const user = req.tgUser!;
    const referralCount = db.getReferralCount(user.telegram_id);
    const botUsername = config.botUsername || 'YourBot';

    res.json({
      user: {
        telegramId: user.telegram_id,
        firstName: user.first_name,
        username: user.username,
        ageVerified: Boolean(user.age_verified),
        activePersonaId: user.active_persona_id,
        tokenBalance: user.token_balance,
        totalTokensUsed: user.total_tokens_used,
        monthlyResetAt: user.monthly_reset_at,
        freeMonthlyTokens: FREE_MONTHLY_TOKENS,
        language: user.language || 'en',
        dailyStreak: user.daily_streak,
        lastDailyClaim: user.last_daily_claim,
        nextDailyClaimAt: db.getNextDailyClaimAt(user),
        personaMood: user.persona_mood || 'playful',
        proactiveEnabled: Boolean(user.proactive_enabled),
        isVip: db.isUserVip(user.telegram_id),
        vipUntil: user.vip_until,
        referralCount,
        referralLink: `https://t.me/${botUsername}?start=ref_${user.telegram_id}`,
      },
      liveAi: ai.isLiveAiEnabled,
    });
  });

  app.post('/api/daily-claim', requireTelegramAuth, (req: AuthedRequest, res: Response) => {
    const user = req.tgUser!;
    const result = db.claimDailyReward(user.telegram_id);
    res.json(result);
  });

  app.post('/api/mood', requireTelegramAuth, (req: AuthedRequest, res: Response) => {
    const user = req.tgUser!;
    const mood = String(req.body?.mood ?? 'playful');
    db.setMood(user.telegram_id, mood);
    res.json({ mood });
  });

  app.post('/api/language', requireTelegramAuth, (req: AuthedRequest, res: Response) => {
    const user = req.tgUser!;
    const language = String(req.body?.language ?? 'en');
    if (!SUPPORTED_LANGUAGES[language]) {
      res.status(400).json({ error: 'Unsupported language.' });
      return;
    }
    db.setUserLanguage(user.telegram_id, language);
    res.json({ language });
  });

  app.post('/api/plans/invoice', requireTelegramAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.tgUser!;
    const planId = String(req.body?.planId ?? '');
    const plan = getPlanById(planId);
    if (!plan) {
      res.status(404).json({ error: 'Plan not found.' });
      return;
    }
    if (!config.bot) {
      res.status(503).json({ error: 'Bot billing not connected.' });
      return;
    }

    try {
      const invoiceUrl = await config.bot.api.createInvoiceLink(
        plan.name,
        plan.description,
        `plan:${plan.id}:${user.telegram_id}`,
        '',
        'XTR',
        [{ label: `${plan.tokens.toLocaleString()} AI Tokens`, amount: plan.stars }]
      );
      res.json({ invoiceUrl });
    } catch (err) {
      console.error('[Billing] Failed to create Stars invoice link:', err);
      res.status(500).json({ error: 'Could not create Telegram Stars invoice.' });
    }
  });

  app.post('/api/age-verify', requireTelegramAuth, (req: AuthedRequest, res: Response) => {
    const user = req.tgUser!;
    const dob = String(req.body?.dob ?? '');
    const acceptedTerms = Boolean(req.body?.acceptedTerms);

    if (!acceptedTerms) {
      res.status(400).json({ error: 'You must accept the 18+ Terms & Safety Policy.' });
      return;
    }
    if (!isAtLeast18(dob)) {
      res.status(400).json({ error: 'You must be 18 or older (format: YYYY-MM-DD).' });
      return;
    }

    const updated = db.verifyUserAge(user.telegram_id, dob);
    res.json({ ageVerified: Boolean(updated.age_verified) });
  });

  app.post('/api/personas/select', requireTelegramAuth, (req: AuthedRequest, res: Response) => {
    const user = req.tgUser!;
    const personaId = String(req.body?.personaId ?? '');
    const persona = getPersonaById(personaId);
    if (!persona) {
      res.status(404).json({ error: 'Persona not found.' });
      return;
    }
    if (persona.isVip && !db.isUserVip(user.telegram_id)) {
      res.status(402).json({
        error: `${persona.name} is a VIP persona. Unlock VIP ($5/mo — 50% OFF) for 10,000 tokens & all models!`,
        vipRequired: true,
      });
      return;
    }

    db.setActivePersona(user.telegram_id, persona.id);
    const history = db.getRecentMessages(user.telegram_id, persona.id, 30);
    res.json({ activePersonaId: persona.id, history });
  });

  app.get('/api/chat/history', requireTelegramAuth, (req: AuthedRequest, res: Response) => {
    const user = req.tgUser!;
    const personaId = String(req.query.personaId ?? user.active_persona_id);
    const history = db.getRecentMessages(user.telegram_id, personaId, 30);
    res.json({ personaId, history });
  });

  app.post('/api/chat/clear', requireTelegramAuth, (req: AuthedRequest, res: Response) => {
    const user = req.tgUser!;
    const personaId = String(req.body?.personaId ?? user.active_persona_id);
    db.clearMessages(user.telegram_id, personaId);
    res.json({ cleared: true });
  });

  app.get('/api/memories', requireTelegramAuth, (req: AuthedRequest, res: Response) => {
    const user = req.tgUser!;
    const personaId = String(req.query.personaId ?? user.active_persona_id);
    const memories = db.getMemories(user.telegram_id, personaId);
    const bondPoints = db.getBondPoints(user.telegram_id, personaId);
    res.json({ memories, bondPoints });
  });

  app.post('/api/memories', requireTelegramAuth, (req: AuthedRequest, res: Response) => {
    const user = req.tgUser!;
    const personaId = String(req.body?.personaId ?? user.active_persona_id);
    const fact = String(req.body?.fact ?? '').trim();
    if (!fact) {
      res.status(400).json({ error: 'Memory text cannot be empty.' });
      return;
    }
    const id = db.addMemory(user.telegram_id, personaId, fact);
    res.json({ id, memories: db.getMemories(user.telegram_id, personaId) });
  });

  app.delete('/api/memories/:id', requireTelegramAuth, (req: AuthedRequest, res: Response) => {
    const user = req.tgUser!;
    const id = Number(req.params.id);
    db.deleteMemory(user.telegram_id, id);
    res.json({ deleted: true });
  });

  app.post('/api/dance', requireTelegramAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.tgUser!;
    if (!db.isUserVip(user.telegram_id)) {
      res.status(402).json({
        error: 'Dance Stage is Pro/VIP-only! Unlock in Plans.',
        vipRequired: true,
      });
      return;
    }
    if (!db.hasTokenBalance(user.telegram_id)) {
      res.status(402).json({ error: 'Out of tokens! Top up in Plans.' });
      return;
    }

    const personaId = String(req.body?.personaId ?? user.active_persona_id);
    const style = String(req.body?.style ?? 'salsa');
    const persona = getPersonaById(personaId) ?? PERSONAS[0];
    const tokenBalance = db.deductTokens(user.telegram_id, 50);

    const reactions: Record<string, string> = {
      salsa: `Watch this ${persona.city} salsa rhythm, ${user.first_name} 😉🔥`,
      groove: `Slowing it down just for you tonight, ${user.first_name} 🌙✨`,
      hiphop: `Turning up the heat on the floor—keep up with me! 🔥👀`,
      kpop: `Synchronized and unstoppable—rate my moves 1 to 10! 💫😉`,
    };

    res.json({
      line: reactions[style] || reactions.salsa,
      tokenBalance,
    });
  });

  app.post('/api/elena/dance', requireTelegramAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.tgUser!;
    if (!db.isUserVip(user.telegram_id)) {
      res.status(402).json({
        error: 'Elena Dance Video is VIP-only ($5/mo — 50% OFF).',
        vipRequired: true,
      });
      return;
    }
    if (!db.hasTokenBalance(user.telegram_id)) {
      res.status(402).json({ error: 'Out of tokens! Top up in Plans.' });
      return;
    }

    const style = String(req.body?.style ?? 'salsa');
    const baseUrl = (
      process.env.WEBAPP_URL ||
      process.env.RENDER_EXTERNAL_URL ||
      'https://lolabab-telegram-bot.onrender.com'
    ).replace(/\/$/, '');

    try {
      const videoUrl = await videoService.generateElenaDanceVideo(`${baseUrl}/avatars/elena.jpg`, style);
      const tokenBalance = db.deductTokens(user.telegram_id, 250);
      res.json({ videoUrl, tokenBalance });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Dance video generation failed.';
      res.status(502).json({ error: msg });
    }
  });

  app.post('/api/elena/sing', requireTelegramAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.tgUser!;
    if (!db.isUserVip(user.telegram_id)) {
      res.status(402).json({
        error: 'Elena Singing Mode is VIP-only ($5/mo — 50% OFF).',
        vipRequired: true,
      });
      return;
    }
    if (!db.hasTokenBalance(user.telegram_id)) {
      res.status(402).json({ error: 'Out of tokens! Top up in Plans.' });
      return;
    }

    const topic = String(req.body?.topic ?? '').trim();
    const elena = getPersonaById('elena')!;
    const lyrics = await ai.generateElenaSongLyrics(
      user.first_name,
      user.language || 'en',
      topic
    );
    const tokenBalance = db.deductTokens(user.telegram_id, 150);

    let audioBase64 = '';
    try {
      const mp3 = await tts.synthesizeMp3(
        lyrics,
        elena.gender,
        user.language || 'en',
        'sultry'
      );
      audioBase64 = mp3.toString('base64');
    } catch (err) {
      console.error('[Sing] TTS error:', err);
    }

    res.json({ lyrics, audioBase64, tokenBalance });
  });

  app.post('/api/tts', requireTelegramAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.tgUser!;
    if (!db.isUserVip(user.telegram_id)) {
      res.status(402).json({ error: 'Voice chat is VIP-only ($5/mo — 50% OFF, 10,000 tokens).', vipRequired: true });
      return;
    }
    const text = String(req.body?.text ?? '').trim();
    const personaId = String(req.body?.personaId ?? user.active_persona_id);
    const style = (String(req.body?.style ?? 'sultry') as VoiceStyle) || 'sultry';
    const persona = getPersonaById(personaId) ?? PERSONAS[0];

    if (!text) {
      res.status(400).json({ error: 'Text required for TTS.' });
      return;
    }

    if (!db.hasTokenBalance(user.telegram_id)) {
      res.status(402).json({ error: 'Out of AI tokens! Visit Plans to top up.' });
      return;
    }

    try {
      const mp3 = await tts.synthesizeMp3(
        text,
        persona.gender,
        user.language || 'en',
        style,
        persona.id
      );
      const tokenBalance = db.deductTokens(user.telegram_id, 20);
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('x-token-balance', String(tokenBalance));
      res.send(mp3);
    } catch (err) {
      console.error('[TTS] Error generating neural voice:', err);
      res.status(500).json({ error: 'Neural TTS failed.' });
    }
  });

  app.post('/api/chat', requireTelegramAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.tgUser!;
    const message = String(req.body?.message ?? '');
    const personaId = String(req.body?.personaId ?? user.active_persona_id);
    const persona = getPersonaById(personaId);
    if (!persona) {
      res.status(404).json({ error: 'Persona not found.' });
      return;
    }
    if (persona.isVip && !db.isUserVip(user.telegram_id)) {
      res.status(402).json({
        error: `${persona.name} is VIP-only. Upgrade to VIP ($5/mo, was $10) in Plans!`,
        vipRequired: true,
      });
      return;
    }

    const safety = checkMessageSafety(message);
    if (!safety.allowed) {
      if (safety.inCharacterReply) {
        const tokenBalance = db.deductTokens(user.telegram_id, 40);
        db.recordMessage(user.telegram_id, persona.id, 'user', message);
        db.recordMessage(user.telegram_id, persona.id, 'assistant', safety.inCharacterReply);
        res.json({
          reply: safety.inCharacterReply,
          tokensUsed: 40,
          tokenBalance,
          bondPoints: db.getBondPoints(user.telegram_id, persona.id),
        });
        return;
      }
      res.status(400).json({ error: safety.reason });
      return;
    }

    if (!db.hasTokenBalance(user.telegram_id)) {
      res.status(402).json({
        error: 'Out of AI tokens! Visit the Plans tab to top up with Telegram Stars.',
      });
      return;
    }

    db.setActivePersona(user.telegram_id, persona.id);
    const autoFact = ai.extractMemoryFact(message);
    if (autoFact) {
      db.addMemory(user.telegram_id, persona.id, autoFact);
    }
    const memories = db.getAllUserMemories(user.telegram_id, 50).map((m) => m.fact);
    const bondPoints = db.incrementBond(user.telegram_id, persona.id, 5);
    const history = db.getRecentMessages(user.telegram_id, persona.id, 30);

    if (message.trim().length >= 30 && history.length % 4 === 0) {
      void ai.extractFactsWithAi(message, memories).then((facts) => {
        for (const fact of facts) {
          db.addMemory(user.telegram_id, persona.id, fact);
        }
      });
    }
    const learnedPhrase = extractLearnableUserPhrase(message);
    if (learnedPhrase) {
      db.addLearnedPhrase(learnedPhrase, 'user');
    }
    const learnedPhrases = db.getRandomLearnedPhrases(4, persona.gender);

    const isVoice = Boolean(req.body?.isVoice);
    const { reply, bubbles, tokensUsed } = await ai.generateReply(
      persona,
      history,
      message,
      user.first_name,
      user.language || 'en',
      memories,
      bondPoints,
      user.persona_mood || 'playful',
      isVoice,
      learnedPhrases
    );

    const actualTokensUsed = isVoice ? 50 : tokensUsed;
    const tokenBalance = db.deductTokens(user.telegram_id, actualTokensUsed);
    db.recordMessage(user.telegram_id, persona.id, 'user', message);
    db.recordMessage(user.telegram_id, persona.id, 'assistant', reply);

    let audioBase64: string | undefined;
    if (isVoice && db.isUserVip(user.telegram_id)) {
      const voiceStyle = (String(req.body?.style ?? 'sultry') as VoiceStyle) || 'sultry';
      try {
        const mp3 = await tts.synthesizeMp3(
          reply,
          persona.gender,
          user.language || 'en',
          voiceStyle,
          persona.id,
          true
        );
        audioBase64 = mp3.toString('base64');
      } catch (ttsErr) {
        console.warn('[Chat Voice] Inline TTS failed:', ttsErr);
      }
    }

    res.json({
      reply,
      bubbles,
      tokensUsed: actualTokensUsed,
      tokenBalance,
      bondPoints,
      audioBase64,
    });
  });

  app.post('/api/voice-chat', requireTelegramAuth, async (req: AuthedRequest, res: Response) => {
    const user = req.tgUser!;
    if (!db.isUserVip(user.telegram_id)) {
      res.status(402).json({
        error: 'Live Voice is VIP-only ($5/mo — 50% OFF, 10,000 tokens).',
        vipRequired: true,
      });
      return;
    }
    const audioBase64 = String(req.body?.audioBase64 ?? '');
    const mimeType = String(req.body?.mimeType ?? 'audio/webm');
    const personaId = String(req.body?.personaId ?? user.active_persona_id);
    const persona = getPersonaById(personaId);

    if (!persona) {
      res.status(404).json({ error: 'Persona not found.' });
      return;
    }
    if (!audioBase64) {
      res.status(400).json({ error: 'No audio data received.' });
      return;
    }

    if (!db.hasTokenBalance(user.telegram_id)) {
      res.status(402).json({
        error: 'Out of AI tokens! Visit the Plans tab to top up with Telegram Stars.',
      });
      return;
    }

    db.setActivePersona(user.telegram_id, persona.id);
    const history = db.getRecentMessages(user.telegram_id, persona.id, 14);
    const result = await ai.generateReplyFromAudio(
      persona,
      history,
      audioBase64,
      mimeType,
      user.first_name,
      user.language || 'en'
    );

    const tokenBalance = db.deductTokens(user.telegram_id, result.tokensUsed);
    db.recordMessage(user.telegram_id, persona.id, 'user', result.transcript);
    db.recordMessage(user.telegram_id, persona.id, 'assistant', result.reply);

    const voiceStyle = (String(req.body?.style ?? 'sultry') as VoiceStyle) || 'sultry';
    let replyAudioBase64: string | undefined;
    try {
      const mp3 = await tts.synthesizeMp3(
        result.reply,
        persona.gender,
        user.language || 'en',
        voiceStyle,
        persona.id,
        true
      );
      replyAudioBase64 = mp3.toString('base64');
    } catch (ttsErr) {
      console.warn('[Voice Chat] Inline TTS failed:', ttsErr);
    }

    res.json({
      transcript: result.transcript,
      reply: result.reply,
      tokenBalance,
      audioBase64: replyAudioBase64,
    });
  });

  return app;
}
