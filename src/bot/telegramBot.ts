import { Bot, InlineKeyboard, InputFile } from 'grammy';
import fs from 'node:fs';
import path from 'node:path';
import { AppDatabase } from '../db/database.js';
import { PERSONAS, getPersonaById } from '../personas/catalog.js';
import { TOKEN_PLANS, getPlanById } from '../billing/plans.js';
import { AiPersonaService, SUPPORTED_LANGUAGES } from '../services/aiService.js';
import { NeuralTtsService } from '../services/ttsService.js';
import { VideoDanceService } from '../services/videoService.js';
import { checkMessageSafety, isAtLeast18 } from '../utils/safety.js';

export interface BotConfig {
  token: string;
  webAppUrl?: string;
  freeDailyMessages: number;
}

const BOT_STRINGS: Record<string, { welcome: string; pickPersona: string; verifiedChat: string; needVerify: string }> = {
  en: {
    welcome: '✨ Hey *{name}*! Ready for real talk, laughs & late-night vibes? 🔥',
    pickPersona: 'Pick your favorite Girl or Boy AI match below 👇😉',
    verifiedChat: '✅ *18+ Verified* — Currently vibing with *{persona}* ({vibe}) 💋',
    needVerify: '🔞 *18+ Gate:* Tap the Mini App below or send `/verify YYYY-MM-DD` to unlock! 🔓',
  },
  ru: {
    welcome: '✨ Привет, *{name}*! Готов к живому общению, шуткам и ночному вайбу? 🔥',
    pickPersona: 'Выбирай девушку или парня ниже 👇😉',
    verifiedChat: '✅ *18+ Подтверждено* — Сейчас с тобой *{persona}* ({vibe}) 💋',
    needVerify: '🔞 *18+ Проверка:* Открой Mini App ниже или отправь `/verify YYYY-MM-DD`! 🔓',
  },
  es: {
    welcome: '✨ ¡Hola *{name}*! ¿Listo para charlas reales, risas y buena vibra? 🔥',
    pickPersona: 'Elige tu chica o chico IA favorito abajo 👇😉',
    verifiedChat: '✅ *18+ Verificado* — Hablando con *{persona}* ({vibe}) 💋',
    needVerify: '🔞 *Verificación 18+:* Abre la Mini App o envía `/verify YYYY-MM-DD`! 🔓',
  },
  hi: {
    welcome: '✨ हाय *{name}*! मज़ेदार बातों, हंसी और देर रात की वाइब्स के लिए तैयार? 🔥',
    pickPersona: 'नीचे अपनी पसंदीदा Girl या Boy AI चुनें 👇😉',
    verifiedChat: '✅ *18+ सत्यापित* — अभी आप *{persona}* ({vibe}) से बात कर रहे हैं 💋',
    needVerify: '🔞 *18+ सत्यापन:* नीचे Mini App खोलें या `/verify YYYY-MM-DD` भेजें! 🔓',
  },
  de: {
    welcome: '✨ Hey *{name}*! Bereit für echte Chats, Humor & Late-Night-Vibes? 🔥',
    pickPersona: 'Wähle unten dein Lieblings-Match 👇😉',
    verifiedChat: '✅ *18+ Verifiziert* — Du schreibst gerade mit *{persona}* ({vibe}) 💋',
    needVerify: '🔞 *18+ Prüfung:* Öffne die Mini App oder sende `/verify YYYY-MM-DD`! 🔓',
  },
  ch: {
    welcome: '✨ Hoi *{name}*! Parat für ächti Chats, Humor & Late-Night-Vibes? 🔥',
    pickPersona: 'Wähl une dis Lieblings-Match 👇😉',
    verifiedChat: '✅ *18+ Verifiziert* — Du schribsch grad mit *{persona}* ({vibe}) 💋',
    needVerify: '🔞 *18+ Prüefig:* Mach d Mini App uf oder schick `/verify YYYY-MM-DD`! 🔓',
  },
  ar: {
    welcome: '✨ أهلاً *{name}*! جاهز لدردشة حقيقية وضحك وأجواء ليلية حلوة؟ 🔥',
    pickPersona: 'اختر شخصيتك المفضلة بالأسفل 👇😉',
    verifiedChat: '✅ *تم التحقق 18+* — تدردش الآن مع *{persona}* ({vibe}) 💋',
    needVerify: '🔞 *تحقق 18+:* افتح التطبيق المصغر أو أرسل `/verify YYYY-MM-DD`! 🔓',
  },
};

function escapeMd(text: string): string {
  return text.replace(/[_*`\[]/g, '\\$&');
}

export function createTelegramBot(
  config: BotConfig,
  db: AppDatabase,
  ai: AiPersonaService
): Bot {
  const bot = new Bot(config.token);
  const tts = new NeuralTtsService();
  const videoService = new VideoDanceService();
  const seenUpdateIds = new Set<number>();

  bot.use(async (ctx, next) => {
    const uid = ctx.update?.update_id;
    if (typeof uid === 'number') {
      if (seenUpdateIds.has(uid)) {
        return;
      }
      seenUpdateIds.add(uid);
      if (seenUpdateIds.size > 1000) {
        const oldest = seenUpdateIds.values().next().value;
        if (oldest !== undefined) seenUpdateIds.delete(oldest);
      }
    }
    await next();
  });
  const hasHttpsWebApp = Boolean(
    config.webAppUrl &&
      config.webAppUrl.startsWith('https://') &&
      !config.webAppUrl.includes('your-domain.com')
  );

  bot.catch((err) => {
    console.error('[Bot] Unhandled grammY error:', err.error);
  });

  if (hasHttpsWebApp && config.webAppUrl) {
    bot.api
      .setChatMenuButton({
        menu_button: {
          type: 'web_app',
          text: 'Open Lolabab',
          web_app: { url: config.webAppUrl },
        },
      })
      .catch((err) => console.error('[Bot] Failed to set menu button:', err));
  }

  bot.api
    .setMyShortDescription(
      '18+ AI Companions & Live Voice Chat. Pick your match, flirt, and talk anytime.'
    )
    .catch((err) => console.error('[Bot] Failed to set short description:', err));

  bot.api
    .setMyDescription(
      'Meet Lolabab (18+) — chat & talk live with Girl & Boy AI personas.\n\n• 6 distinct personalities with real-time memory\n• Live Voice Call & Mini App discovery\n• 1,000 free tokens every month\n• +250 tokens per invite + 20% bonus when friends buy\n\nTap Start to pick your persona.'
    )
    .catch((err) => console.error('[Bot] Failed to set description:', err));

  bot.api
    .setMyCommands([
      { command: 'start', description: 'Start & open Mini App' },
      { command: 'personas', description: 'Browse Girl & Boy AI personas' },
      { command: 'lang', description: 'Switch language (EN/RU/ES/HI/DE/CH/AR)' },
      { command: 'plans', description: 'Get AI token packs (Telegram Stars)' },
      { command: 'invite', description: 'Invite friends (+250 tokens & 20% bonus)' },
      { command: 'status', description: 'View balance, persona & language' },
      { command: 'daily', description: 'Claim daily tokens (+50)' },
      { command: 'dare', description: 'Play Truth or Dare (150 tokens)' },
      { command: 'compliment', description: 'Get a flirty compliment (120 tokens)' },
      { command: 'sing', description: 'Elena sings for you (VIP, 150 tokens)' },
      { command: 'dance', description: 'Elena dances for you (VIP, 250 tokens)' },
      { command: 'photo', description: 'Ask persona for a selfie (2 free)' },
      { command: 'mood', description: 'Set persona mood (Playful/Caring/Flirty/Deep)' },
      { command: 'proactive', description: 'Toggle 1-hour auto check-in texts' },
      { command: 'memory', description: 'View or add saved AI memories' },
      { command: 'verify', description: 'Verify 18+ age (/verify YYYY-MM-DD)' },
      { command: 'reset', description: 'Clear current chat history' },
      { command: 'help', description: 'Show all commands' },
    ])
    .catch((err) => console.error('[Bot] Failed to set commands:', err));

  function buildPersonaKeyboard(): InlineKeyboard {
    const kb = new InlineKeyboard();
    PERSONAS.forEach((p, idx) => {
      const icon = p.gender === 'girl' ? '👩' : '👨';
      const lock = p.isVip ? ' 🔒' : '';
      kb.text(`${icon} ${p.name}${lock}`, `select_persona:${p.id}`);
      if (idx % 2 === 1) kb.row();
    });
    if (hasHttpsWebApp && config.webAppUrl) {
      kb.row().webApp('✨ Open Mini App Discovery', config.webAppUrl);
    }
    return kb;
  }

  function buildLanguageKeyboard(): InlineKeyboard {
    return new InlineKeyboard()
      .text('🇬🇧 English', 'set_lang:en')
      .text('🇷🇺 Русский', 'set_lang:ru')
      .row()
      .text('🇪🇸 Español', 'set_lang:es')
      .text('🇮🇳 हिन्दी', 'set_lang:hi')
      .row()
      .text('🇩🇪 Deutsch', 'set_lang:de')
      .text('🇨🇭 Schwiizerdütsch', 'set_lang:ch')
      .row()
      .text('🇸🇦 العربية', 'set_lang:ar');
  }

  function buildPlansKeyboard(): InlineKeyboard {
    const kb = new InlineKeyboard();
    TOKEN_PLANS.forEach((plan) => {
      const pop = plan.isPopular ? '🔥 ' : '';
      const tokenLabel = plan.tokens >= 1_000_000 ? `${plan.tokens / 1_000_000}M` : `${Math.round(plan.tokens / 1000)}k`;
      kb.text(
        `${pop}⭐ ${plan.stars} (was ${plan.originalStars}) — ${tokenLabel} tokens`,
        `buy_plan:${plan.id}`
      ).row();
    });
    return kb;
  }

  bot.command('start', async (ctx) => {
    if (!ctx.from) return;
    const user = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);

    const payload = ctx.match?.trim();
    let referralApplied = false;
    if (payload && payload.startsWith('ref_')) {
      const referrerId = Number(payload.slice(4));
      if (Number.isInteger(referrerId) && referrerId > 0) {
        referralApplied = db.applyReferral(referrerId, ctx.from.id);
      }
    }

    const activePersona = getPersonaById(user.active_persona_id) ?? PERSONAS[0];
    if (!user.language_selected) {
      await ctx.reply(
        `🌍 *Welcome, ${escapeMd(ctx.from.first_name)}!* Please choose your language first:\n_(Elige tu idioma • Выбери язык • भाषा चुनें • Sprache wählen • اختر لغتك)_`,
        {
          parse_mode: 'Markdown',
          reply_markup: buildLanguageKeyboard(),
        }
      );
      return;
    }

    const tBot = BOT_STRINGS[user.language || 'en'] || BOT_STRINGS.en;
    const prevHistory = db.getRecentMessages(ctx.from.id, activePersona.id, 6);
    const prevMemories = db.getAllUserMemories(ctx.from.id, 20).map((m) => m.fact);

    const lines = [
      tBot.welcome.replace('{name}', escapeMd(ctx.from.first_name)),
      ``,
      tBot.pickPersona,
      `_(All profiles are clearly labeled 18+ AI personas for fun, non-explicit chat.)_`,
      ``,
      `🪙 *Token Balance:* ${user.token_balance.toLocaleString()} tokens`,
      referralApplied ? `🎁 *Referral bonus unlocked:* +250 free tokens! 🎉` : '',
      tBot.verifiedChat
        .replace('{persona}', activePersona.name)
        .replace('{vibe}', activePersona.vibe),
    ].filter(Boolean);

    await ctx.reply(lines.join('\n'), {
      parse_mode: 'Markdown',
      reply_markup: buildPersonaKeyboard(),
    });

    // If user previously chatted or deleted & restarted the bot, continue the conversation naturally
    if (prevHistory.length > 0 || prevMemories.length > 0) {
      try {
        const cont = await ai.generateReply(
          activePersona,
          prevHistory,
          '(User reopened or restarted the chat—warmly welcome them back by name, reference something you remember about them, and continue the conversation naturally!)',
          ctx.from.first_name,
          user.language || 'en',
          prevMemories,
          db.getBondPoints(ctx.from.id, activePersona.id),
          user.persona_mood || 'playful'
        );
        db.recordMessage(ctx.from.id, activePersona.id, 'assistant', cont.reply);
        await ctx.reply(cont.reply);
      } catch {
        // Ignore non-critical continuation errors on /start
      }
    }
  });

  bot.command('personas', async (ctx) => {
    if (!ctx.from) return;
    const user = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    const tBot = BOT_STRINGS[user.language || 'en'] || BOT_STRINGS.en;
    await ctx.reply(tBot.pickPersona, {
      reply_markup: buildPersonaKeyboard(),
    });
  });

  bot.command('lang', async (ctx) => {
    if (!ctx.from) return;
    const user = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    await ctx.reply(
      `🌍 *Choose your language* (current: *${SUPPORTED_LANGUAGES[user.language] || 'English'}*):`,
      { parse_mode: 'Markdown', reply_markup: buildLanguageKeyboard() }
    );
  });

  bot.callbackQuery(/^set_lang:(.+)$/, async (ctx) => {
    if (!ctx.from) return;
    const lang = ctx.match[1];
    if (!SUPPORTED_LANGUAGES[lang]) {
      await ctx.answerCallbackQuery({ text: 'Unsupported language.' });
      return;
    }
    const existing = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    const wasFirstTime = !existing.language_selected;
    const user = db.setUserLanguage(ctx.from.id, lang);
    await ctx.answerCallbackQuery({ text: `Language: ${SUPPORTED_LANGUAGES[lang]}` });

    const tBot = BOT_STRINGS[lang] || BOT_STRINGS.en;
    const activePersona = getPersonaById(user.active_persona_id) ?? PERSONAS[0];
    if (wasFirstTime) {
      const lines = [
        `✅ *${SUPPORTED_LANGUAGES[lang]}*`,
        ``,
        tBot.welcome.replace('{name}', ctx.from.first_name),
        tBot.pickPersona,
        `🪙 *Token Balance:* ${user.token_balance.toLocaleString()} tokens`,
        tBot.verifiedChat
          .replace('{persona}', activePersona.name)
          .replace('{vibe}', activePersona.vibe),
      ];
      await ctx.reply(lines.join('\n'), {
        parse_mode: 'Markdown',
        reply_markup: buildPersonaKeyboard(),
      });
    } else {
      await ctx.reply(`✅ Language updated to *${SUPPORTED_LANGUAGES[lang]}*!`, {
        parse_mode: 'Markdown',
      });
    }
  });

  bot.command('plans', async (ctx) => {
    if (!ctx.from) return;
    const user = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    const msLeft = Math.max(0, user.monthly_reset_at - Date.now());
    const daysLeft = Math.floor(msLeft / (24 * 60 * 60 * 1000));
    const hoursLeft = Math.floor((msLeft % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));

    const packLines = TOKEN_PLANS.map(
      (p) =>
        `• *${p.name}*${p.isPopular ? ' (🔥 MOST POPULAR)' : ''}: *${p.tokens.toLocaleString()} tokens* — ⭐ *${p.stars}* (was ${p.originalStars} • ${p.discountPercent}% OFF)`
    ).join('\n');

    await ctx.reply(
      `🔥 *BIG SALE — Up to 60% OFF AI Tokens!*\n\n🪙 Your balance: *${user.token_balance.toLocaleString()} tokens*\n⏳ Next *+1,000 free monthly tokens* in: *${daysLeft}d ${hoursLeft}h*\n\n${packLines}`,
      {
        parse_mode: 'Markdown',
        reply_markup: buildPlansKeyboard(),
      }
    );
  });

  bot.command('status', async (ctx) => {
    if (!ctx.from) return;
    const user = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    const persona = getPersonaById(user.active_persona_id) ?? PERSONAS[0];
    const msLeft = Math.max(0, user.monthly_reset_at - Date.now());
    const daysLeft = Math.floor(msLeft / (24 * 60 * 60 * 1000));
    const hoursLeft = Math.floor((msLeft % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000));

    const kb = new InlineKeyboard()
      .text('🎭 Mood', 'open_mood')
      .text('🎁 Daily Bonus (+50)', 'claim_daily');

    await ctx.reply(
      `📊 *Your Account Status*\n\n• Active Persona: *${persona.name}* (${persona.vibe})\n• Language: *${SUPPORTED_LANGUAGES[user.language] || 'English'}*\n• Mood: *${user.persona_mood}*\n• Token Balance: *${user.token_balance.toLocaleString()} tokens*\n• Total Used: *${user.total_tokens_used.toLocaleString()} tokens*\n• Next +1,000 free tokens: *${daysLeft}d ${hoursLeft}h*\n• Friends Invited: *${db.getReferralCount(ctx.from.id)}*`,
      { parse_mode: 'Markdown', reply_markup: kb }
    );
  });

  bot.callbackQuery('open_personas', async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply('Pick your match below 👇😉', { reply_markup: buildPersonaKeyboard() });
  });

  bot.callbackQuery('open_mood', async (ctx) => {
    await ctx.answerCallbackQuery();
    const kb = new InlineKeyboard()
      .text('😜 Playful', 'set_mood:playful')
      .text('💛 Caring', 'set_mood:caring')
      .row()
      .text('😉 Flirty', 'set_mood:flirty')
      .text('😤 Angry', 'set_mood:angry')
      .text('🌙 Late-Night Deep', 'set_mood:deep');
    await ctx.reply('🎭 *Choose Persona Mood:*', { parse_mode: 'Markdown', reply_markup: kb });
  });

  bot.callbackQuery('open_lang', async (ctx) => {
    await ctx.answerCallbackQuery();
    const kb = new InlineKeyboard()
      .text('🇬🇧 English', 'set_lang:en')
      .text('🇷🇺 Русский', 'set_lang:ru')
      .row()
      .text('🇪🇸 Español', 'set_lang:es')
      .text('🇮🇳 हिन्दी', 'set_lang:hi')
      .row()
      .text('🇩🇪 Deutsch', 'set_lang:de')
      .text('🇨🇭 Schwiizerdütsch', 'set_lang:ch')
      .row()
      .text('🇸🇦 العربية', 'set_lang:ar');
    await ctx.reply('🌍 *Choose your language:*', { parse_mode: 'Markdown', reply_markup: kb });
  });

  bot.callbackQuery('claim_daily', async (ctx) => {
    if (!ctx.from) return;
    db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    const res = db.claimDailyReward(ctx.from.id);
    await ctx.answerCallbackQuery();
    if (!res.claimed) {
      await ctx.reply(`⏳ Already claimed today! Streak: *${res.streak}/7*.`, { parse_mode: 'Markdown' });
      return;
    }
    await ctx.reply(
      `🎁 *Daily Streak (Day ${res.streak}/7):* +${res.tokensAdded.toLocaleString()} tokens!`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.command('daily', async (ctx) => {
    if (!ctx.from) return;
    db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    const res = db.claimDailyReward(ctx.from.id);
    if (!res.claimed) {
      await ctx.reply(
        `⏳ You already claimed today's streak reward! Current streak: *${res.streak} day(s)*. Come back tomorrow!`,
        { parse_mode: 'Markdown' }
      );
      return;
    }
    await ctx.reply(
      `🎁 *Daily Streak Claimed (Day ${res.streak}/7)!*\n+${res.tokensAdded.toLocaleString()} free tokens added!\n🪙 New balance: *${res.tokenBalance.toLocaleString()} tokens*`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.command('mood', async (ctx) => {
    if (!ctx.from) return;
    const user = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    const kb = new InlineKeyboard()
      .text('😜 Playful', 'set_mood:playful')
      .text('💛 Caring', 'set_mood:caring')
      .row()
      .text('😉 Flirty', 'set_mood:flirty')
      .text('😤 Angry', 'set_mood:angry')
      .text('🌙 Late-Night Deep', 'set_mood:deep');
    await ctx.reply(
      `🎭 *Choose Persona Mood* (current: *${user.persona_mood}*):`,
      { parse_mode: 'Markdown', reply_markup: kb }
    );
  });

  bot.callbackQuery(/^set_mood:(.+)$/, async (ctx) => {
    if (!ctx.from) return;
    const mood = ctx.match[1];
    db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    db.setMood(ctx.from.id, mood);
    await ctx.answerCallbackQuery({ text: `Mood set to ${mood}` });
    await ctx.reply(`🎭 Mood updated to *${mood}*!`, { parse_mode: 'Markdown' });
  });

  bot.command('proactive', async (ctx) => {
    if (!ctx.from) return;
    db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    const enabled = db.toggleProactive(ctx.from.id);
    await ctx.reply(
      enabled
        ? '🔔 *1-Hour Auto Check-Ins: ON* — Your persona will text you if you disappear for an hour!'
        : '🔕 *1-Hour Auto Check-Ins: OFF*',
      { parse_mode: 'Markdown' }
    );
  });

  bot.command('memory', async (ctx) => {
    if (!ctx.from) return;
    const user = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    const persona = getPersonaById(user.active_persona_id) ?? PERSONAS[0];
    const newFact = ctx.match?.trim();
    if (newFact) {
      db.addMemory(ctx.from.id, persona.id, newFact);
      await ctx.reply(`🧠 Saved to *${persona.name}*'s memory: "${newFact}"`, {
        parse_mode: 'Markdown',
      });
      return;
    }

    const memories = db.getMemories(ctx.from.id, persona.id);
    const bond = db.getBondPoints(ctx.from.id, persona.id);
    const list = memories.length
      ? memories.map((m) => `• ${m.fact}`).join('\n')
      : '_No saved facts yet—just chat naturally or send `/memory I love coffee`!_';

    await ctx.reply(
      `🧠 *What ${persona.name} remembers about you*\n💖 Bond Points: *${bond}*\n\n${list}`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.command('dare', async (ctx) => {
    if (!ctx.from) return;
    const user = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    if (!db.hasTokenBalance(ctx.from.id)) {
      await ctx.reply('🪙 Out of tokens! Tap /plans to top up.');
      return;
    }
    const persona = getPersonaById(user.active_persona_id) ?? PERSONAS[0];
    await ctx.replyWithChatAction('typing');
    const memories = db.getAllUserMemories(ctx.from.id, 10).map((m) => m.fact);
    const { reply } = await ai.generateReply(
      persona,
      [],
      '(Give me a bold, flirty, fun 18+ Truth or Dare challenge in 1 short sentence!)',
      ctx.from.first_name,
      user.language || 'en',
      memories,
      db.getBondPoints(ctx.from.id, persona.id),
      user.persona_mood || 'flirty'
    );
    db.deductTokens(ctx.from.id, 150);
    await ctx.reply(`🎲 ${reply}`);
  });

  async function handlePhotoRequest(ctx: {
    from?: { id: number; first_name: string; username?: string };
    reply: (text: string, extra?: Record<string, unknown>) => Promise<unknown>;
    replyWithPhoto: (photo: InputFile, extra?: Record<string, unknown>) => Promise<unknown>;
    replyWithChatAction: (action: 'upload_photo') => Promise<unknown>;
  }): Promise<void> {
    if (!ctx.from) return;
    const user = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    const persona = getPersonaById(user.active_persona_id) ?? PERSONAS[0];
    const isVip = db.isUserVip(ctx.from.id);

    if (!isVip && user.free_pics_used >= 2) {
      const proPlan = getPlanById('pro') ?? getPlanById('vip_monthly')!;
      const kb = new InlineKeyboard().text(
        `🔥 Subscribe Pro — ⭐ ${proPlan.stars} (${proPlan.tokens.toLocaleString()} tokens)`,
        `buy_plan:${proPlan.id}`
      );
      await ctx.reply(
        `You've used your 2 free pics 😉 Subscribe to our Pro plan for paid users, then maybe I'll send you some private pictures.`,
        { reply_markup: kb }
      );
      return;
    }

    if (isVip && !db.hasTokenBalance(ctx.from.id)) {
      await ctx.reply('🪙 Out of tokens! Tap /plans to top up.');
      return;
    }

    await ctx.replyWithChatAction('upload_photo');
    const localPhoto = path.resolve(process.cwd(), 'public', persona.avatarUrl.replace(/^\//, ''));
    if (!isVip) {
      const used = db.incrementFreePicsUsed(ctx.from.id);
      const left = Math.max(0, 2 - used);
      if (fs.existsSync(localPhoto)) {
        await ctx.replyWithPhoto(new InputFile(localPhoto), {
          caption: `Here's a pic just for you, ${ctx.from.first_name} 😉 (${left} free pic${left === 1 ? '' : 's'} left)`,
        });
      } else {
        await ctx.reply(`Here's a pic just for you, ${ctx.from.first_name} 😉`);
      }
      return;
    }

    db.deductTokens(ctx.from.id, 250);
    if (fs.existsSync(localPhoto)) {
      await ctx.replyWithPhoto(new InputFile(localPhoto), {
        caption: `Just for my favorite VIP, ${ctx.from.first_name} 💋`,
      });
    } else {
      await ctx.reply(`Just for my favorite VIP, ${ctx.from.first_name} 💋`);
    }
  }

  bot.command(['photo', 'pic'], async (ctx) => {
    await handlePhotoRequest(ctx as unknown as Parameters<typeof handlePhotoRequest>[0]);
  });

  bot.command('dance', async (ctx) => {
    if (!ctx.from) return;
    db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    if (!db.isUserVip(ctx.from.id)) {
      const vipPlan = getPlanById('vip_monthly')!;
      const kb = new InlineKeyboard().text(
        `🔥 Unlock VIP — ⭐ ${vipPlan.stars} ($5/mo, 10k tokens)`,
        `buy_plan:${vipPlan.id}`
      );
      await ctx.reply(
        '🔒 *Elena Dance Video is VIP-only!* Upgrade to VIP ($5/mo, was $10) to unlock Elena dance videos.',
        { parse_mode: 'Markdown', reply_markup: kb }
      );
      return;
    }
    if (!db.hasTokenBalance(ctx.from.id)) {
      await ctx.reply('🪙 Out of tokens! Tap /plans to top up.');
      return;
    }

    const baseUrl = (config.webAppUrl || 'https://lolabab-telegram-bot.onrender.com').replace(/\/$/, '');
    await ctx.reply('💃 Generating Elena’s dance video... (~20s)');
    await ctx.replyWithChatAction('upload_video');
    try {
      const style = (ctx.match ?? '').trim() || 'salsa';
      const videoUrl = await videoService.generateElenaDanceVideo(`${baseUrl}/avatars/elena.jpg`, style);
      db.deductTokens(ctx.from.id, 250);
      await ctx.replyWithVideo(videoUrl, {
        caption: `💃 Elena dancing just for you, ${ctx.from.first_name} 🔥`,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Video service unavailable.';
      await ctx.reply(`⚠️ Could not generate dance video right now (${msg}).`);
    }
  });

  bot.command('sing', async (ctx) => {
    if (!ctx.from) return;
    const user = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    if (!db.isUserVip(ctx.from.id)) {
      const vipPlan = getPlanById('vip_monthly')!;
      const kb = new InlineKeyboard().text(
        `🔥 Unlock VIP — ⭐ ${vipPlan.stars} ($5/mo, 10k tokens)`,
        `buy_plan:${vipPlan.id}`
      );
      await ctx.reply(
        '🔒 *Elena Singing Mode is VIP-only!* Upgrade to VIP ($5/mo, was $10) to hear Elena sing custom songs for you.',
        { parse_mode: 'Markdown', reply_markup: kb }
      );
      return;
    }
    if (!db.hasTokenBalance(ctx.from.id)) {
      await ctx.reply('🪙 Out of tokens! Tap /plans to top up.');
      return;
    }

    const elena = getPersonaById('elena')!;
    const topic = (ctx.match ?? '').trim();
    await ctx.replyWithChatAction('record_voice');
    const lyrics = await ai.generateElenaSongLyrics(
      ctx.from.first_name,
      user.language || 'en',
      topic
    );
    db.deductTokens(ctx.from.id, 150);

    try {
      const mp3 = await tts.synthesizeMp3(
        lyrics,
        elena.gender,
        user.language || 'en',
        'sultry',
        elena.id
      );
      await ctx.replyWithVoice(new InputFile(mp3, 'elena_song.mp3'), {
        caption: `🎤 *Elena singing for ${escapeMd(ctx.from.first_name)}:*\n\n_${escapeMd(lyrics)}_`,
        parse_mode: 'Markdown',
      });
    } catch {
      await ctx.reply(`🎤 *Elena singing:*\n\n_${escapeMd(lyrics)}_`, {
        parse_mode: 'Markdown',
      });
    }
  });

  bot.command('compliment', async (ctx) => {
    if (!ctx.from) return;
    const user = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    if (!db.hasTokenBalance(ctx.from.id)) {
      await ctx.reply('🪙 Out of tokens! Tap /plans to top up.');
      return;
    }
    const persona = getPersonaById(user.active_persona_id) ?? PERSONAS[0];
    await ctx.replyWithChatAction('typing');
    const memories = db.getAllUserMemories(ctx.from.id, 10).map((m) => m.fact);
    const { reply } = await ai.generateReply(
      persona,
      [],
      '(Give me an irresistible, personal, flirty compliment in 1 short sentence!)',
      ctx.from.first_name,
      user.language || 'en',
      memories,
      db.getBondPoints(ctx.from.id, persona.id),
      'flirty'
    );
    db.deductTokens(ctx.from.id, 120);
    await ctx.reply(`💋 ${reply}`);
  });

  bot.command('help', async (ctx) => {
    await ctx.reply(
      `✨ *Lolabab Commands*\n\n/start — Main menu & Mini App\n/personas — Switch Girl & Boy AI personas\n/lang — Switch language (EN/RU/ES/HI/DE/CH/AR)\n/plans — Token packs (50%–60% OFF Sale)\n/status — View your balance & settings\n/invite — Earn +250 tokens + 20% of friend purchases\n/reset — Clear current persona chat history\n\n🎙️ You can also send **voice notes** directly here or use **Live Voice** in the Mini App!`,
      { parse_mode: 'Markdown' }
    );
  });

  const getAllAdmins = () => {
    const envUsernames = (process.env.ADMIN_USERNAMES ?? 'emperorinc')
      .split(',')
      .map((s) => s.trim().replace(/^@/, '').toLowerCase())
      .filter(Boolean);
    const dbUsernames = db.listDbAdminUsernames();
    const adminUsernames = Array.from(new Set([...envUsernames, ...dbUsernames]));
    const adminIds = (process.env.ADMIN_TELEGRAM_IDS ?? '')
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0);
    return { adminUsernames, adminIds };
  };

  const isCallerAdmin = (from: { id: number; username?: string }) => {
    const { adminUsernames, adminIds } = getAllAdmins();
    const caller = (from.username ?? '').toLowerCase();
    return adminIds.includes(from.id) || Boolean(caller && adminUsernames.includes(caller));
  };

  bot.command('addtokens', async (ctx) => {
    if (!ctx.from) return;
    if (!isCallerAdmin(ctx.from)) {
      const callerUsername = (ctx.from.username ?? '').toLowerCase();
      await ctx.reply(
        `⛔ Admin only. Your username: ${callerUsername ? `@${callerUsername}` : '(none)'}, ID: \`${ctx.from.id}\``,
        { parse_mode: 'Markdown' }
      );
      return;
    }

    const parts = (ctx.match ?? '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) {
      await ctx.reply('Usage: `/addtokens 500` or `/addtokens @username 500` or `/addtokens @username -200`', {
        parse_mode: 'Markdown',
      });
      return;
    }

    let target: string;
    let delta: number;
    if (parts.length === 1 && /^-?\d+$/.test(parts[0])) {
      target = String(ctx.from.id);
      delta = Number(parts[0]);
    } else if (parts.length >= 2) {
      target = parts[0];
      delta = Number(parts[1]);
    } else {
      await ctx.reply('Usage: `/addtokens 500` or `/addtokens @username 500`', {
        parse_mode: 'Markdown',
      });
      return;
    }
    if (!Number.isFinite(delta) || delta === 0) {
      await ctx.reply('Please provide a non-zero number, e.g. `/addtokens @username 500`', {
        parse_mode: 'Markdown',
      });
      return;
    }

    const res = db.adjustTokensByUsername(target, delta);
    if (!res.found) {
      await ctx.reply(`User @${res.username} has not started the bot yet.`);
      return;
    }

    const sign = delta > 0 ? `+${delta.toLocaleString()}` : delta.toLocaleString();
    await ctx.reply(
      `✅ Updated *@${res.username}*: ${sign} tokens.\n🪙 New balance: *${res.newBalance.toLocaleString()} tokens*`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.command('addadmin', async (ctx) => {
    if (!ctx.from) return;
    if (!isCallerAdmin(ctx.from)) {
      await ctx.reply('⛔ Admin only.');
      return;
    }
    const target = (ctx.match ?? '').trim().replace(/^@/, '').toLowerCase();
    if (!target) {
      await ctx.reply('Usage: `/addadmin @username`', { parse_mode: 'Markdown' });
      return;
    }
    const added = db.addDbAdminUsername(target);
    await ctx.reply(`✅ Added *@${added}* as bot admin.`, { parse_mode: 'Markdown' });
  });

  bot.command('removeadmin', async (ctx) => {
    if (!ctx.from) return;
    if (!isCallerAdmin(ctx.from)) {
      await ctx.reply('⛔ Admin only.');
      return;
    }
    const target = (ctx.match ?? '').trim().replace(/^@/, '').toLowerCase();
    if (!target || target === 'emperorinc') {
      await ctx.reply('Usage: `/removeadmin @username` (cannot remove primary owner).', {
        parse_mode: 'Markdown',
      });
      return;
    }
    const removed = db.removeDbAdminUsername(target);
    await ctx.reply(
      removed ? `✅ Removed *@${target}* from admins.` : `ℹ️ @${target} was not in DB admins.`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.command('unlockpro', async (ctx) => {
    if (!ctx.from) return;
    if (!isCallerAdmin(ctx.from)) {
      await ctx.reply('⛔ Admin only.');
      return;
    }
    const parts = (ctx.match ?? '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) {
      await ctx.reply('Usage: `/unlockpro @username [days]` (e.g. `/unlockpro @username 30`)', {
        parse_mode: 'Markdown',
      });
      return;
    }
    let target = parts[0];
    let days = parts[1] ? Number(parts[1]) : 30;
    if (parts.length === 1 && /^\d+$/.test(parts[0]) && Number(parts[0]) <= 3650) {
      target = String(ctx.from.id);
      days = Number(parts[0]);
    }
    if (!Number.isFinite(days) || days <= 0) days = 30;

    const res = db.unlockProByTarget(target, days);
    if (!res.found) {
      await ctx.reply(`User @${res.username} has not started the bot yet.`);
      return;
    }
    await ctx.reply(
      `👑 Unlocked *VIP / Pro Plan* for *@${res.username}* for *${days} days*!`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.command('admin', async (ctx) => {
    if (!ctx.from) return;
    if (!isCallerAdmin(ctx.from)) {
      await ctx.reply('⛔ Admin only.');
      return;
    }
    const { adminUsernames, adminIds } = getAllAdmins();
    const adminListText = [
      ...adminUsernames.map((u) => `@${u}`),
      ...adminIds.map((id) => `ID:${id}`),
    ].join(', ');

    const s = db.getAdminStats();
    await ctx.reply(
      `👑 *Admin Dashboard (@lolababbot)*\n\n• Admins: *${adminListText}*\n• Total Users: *${s.totalUsers}*\n• Active Today: *${s.activeToday}*\n• Total Messages: *${s.totalMessages}*\n• Paid Orders: *${s.totalPayments}*\n• Total Stars Earned: *⭐ ${s.totalStarsEarned}*\n\n🛠️ *Admin Commands:*\n/addtokens @user 5000\n/unlockpro @user 30\n/addadmin @user\n/removeadmin @user\n\n💰 *Where Payments Go:*\nTelegram Stars go directly to *@lolababbot*'s Telegram Balance (tap bot profile → Balance / Fragment.com).`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.command('verify', async (ctx) => {
    if (!ctx.from) return;
    const user = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    if (user.age_verified) {
      await ctx.reply('✅ You are already 18+ verified! Just send a message to start chatting.');
      return;
    }

    const dob = ctx.match?.trim();
    if (!dob) {
      await ctx.reply(
        'Please send your birth date in `YYYY-MM-DD` format, e.g.:\n`/verify 2000-05-14`',
        { parse_mode: 'Markdown' }
      );
      return;
    }

    if (!isAtLeast18(dob)) {
      await ctx.reply(
        'Sorry, you must be at least 18 years old (and use `YYYY-MM-DD` format) to use this service.',
        { parse_mode: 'Markdown' }
      );
      return;
    }

    db.verifyUserAge(ctx.from.id, dob);
    await ctx.reply('✅ Age verified (18+)! Pick a persona with /personas or send a message now.');
  });

  bot.command('invite', async (ctx) => {
    if (!ctx.from) return;
    const user = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    const botUsername = ctx.me.username;
    const inviteLink = `https://t.me/${botUsername}?start=ref_${ctx.from.id}`;
    const count = db.getReferralCount(ctx.from.id);

    await ctx.reply(
      `🚀 *Invite Friends & Earn Free Tokens*\n\nShare your personal link:\n${inviteLink}\n\n• Each friend who joins gives you both *+250 free tokens*\n• Plus you earn *20% bonus tokens* whenever they buy any token pack!\n• Total friends invited: *${count}*\n• Token balance: *${user.token_balance.toLocaleString()}*`,
      { parse_mode: 'Markdown' }
    );
  });

  bot.command('reset', async (ctx) => {
    if (!ctx.from) return;
    const user = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    db.clearMessages(ctx.from.id, user.active_persona_id);
    const persona = getPersonaById(user.active_persona_id) ?? PERSONAS[0];
    await ctx.reply(`🧹 Cleared your chat history with *${persona.name}*. Say hi to start fresh!`, {
      parse_mode: 'Markdown',
    });
  });

  bot.callbackQuery(/^buy_plan:(.+)$/, async (ctx) => {
    if (!ctx.from) return;
    const plan = getPlanById(ctx.match[1]);
    if (!plan) {
      await ctx.answerCallbackQuery({ text: 'Plan not found.' });
      return;
    }
    await ctx.answerCallbackQuery();
    await ctx.replyWithInvoice(
      plan.name,
      plan.description,
      `plan:${plan.id}:${ctx.from.id}`,
      'XTR',
      [{ label: `${plan.tokens.toLocaleString()} AI Tokens`, amount: plan.stars }]
    );
  });

  bot.on('pre_checkout_query', async (ctx) => {
    const payload = ctx.preCheckoutQuery.invoice_payload;
    const [, planId] = payload.split(':');
    const plan = getPlanById(planId);
    if (!plan) {
      await ctx.answerPreCheckoutQuery(false, 'Invalid token plan.');
      return;
    }
    await ctx.answerPreCheckoutQuery(true);
  });

  bot.on('message:successful_payment', async (ctx) => {
    if (!ctx.from) return;
    const payment = ctx.message.successful_payment;
    const [, planId] = payment.invoice_payload.split(':');
    const plan = getPlanById(planId);
    if (!plan) return;

    db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    const payRes = db.creditTokensFromPayment(
      ctx.from.id,
      plan.id,
      plan.stars,
      plan.tokens,
      payment.telegram_payment_charge_id,
      plan.vipDays ?? 0
    );
    const user = db.getUser(ctx.from.id)!;
    if (payRes.credited) {
      await ctx.reply(
        `🎉 Payment received! Added *+${plan.tokens.toLocaleString()} tokens* (${plan.name}).\nNew balance: *${user.token_balance.toLocaleString()} tokens*.`,
        { parse_mode: 'Markdown' }
      );
      if (payRes.referrerId && payRes.referrerBonus) {
        await bot.api
          .sendMessage(
            payRes.referrerId,
            `🎁 *20% Referral Bonus!* Your invited friend bought *${plan.name}* — you earned *+${payRes.referrerBonus.toLocaleString()} tokens*!`,
            { parse_mode: 'Markdown' }
          )
          .catch(() => {});
      }
    }
  });

  bot.callbackQuery(/^select_persona:(.+)$/, async (ctx) => {
    if (!ctx.from) return;
    const personaId = ctx.match[1];
    const persona = getPersonaById(personaId);
    if (!persona) {
      await ctx.answerCallbackQuery({ text: 'Persona not found.' });
      return;
    }

    db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    if (persona.isVip && !db.isUserVip(ctx.from.id)) {
      await ctx.answerCallbackQuery({ text: `${persona.name} is a VIP persona 🔒` });
      const vipPlan = getPlanById('vip_monthly')!;
      const kb = new InlineKeyboard().text(
        `🔥 Unlock VIP — ⭐ ${vipPlan.stars} ($5, was $10) • 10k tokens`,
        `buy_plan:${vipPlan.id}`
      );
      await ctx.reply(
        `🔒 *${persona.name}* (${persona.age}, ${persona.city}) is a *VIP Persona*.\n_${persona.vibe}_\n\nUpgrade to *VIP Monthly ($5/mo — 50% OFF, was $10)* to unlock:\n• 👩👨 All 4 VIP Girls & Boys\n• 🎙️ Live Voice Calls & Voice Notes\n• 🪙 *10,000 tokens* included`,
        { parse_mode: 'Markdown', reply_markup: kb }
      );
      return;
    }
    db.setActivePersona(ctx.from.id, persona.id);
    await ctx.answerCallbackQuery({ text: `Switched to ${persona.name}` });

    const icon = persona.gender === 'girl' ? '👩' : '👨';
    const caption = `${icon} *${persona.name}* (${persona.age}, ${persona.city})\n_${persona.vibe}_\n\n${persona.bio}\n\nSend a message to start chatting!`;
    const localPhoto = path.resolve(process.cwd(), 'public', persona.avatarUrl.replace(/^\//, ''));
    if (fs.existsSync(localPhoto)) {
      await ctx.replyWithPhoto(new InputFile(localPhoto), {
        caption,
        parse_mode: 'Markdown',
      });
    } else {
      await ctx.reply(caption, { parse_mode: 'Markdown' });
    }
  });

  bot.on('message:text', async (ctx) => {
    if (!ctx.from) return;
    const text = ctx.message.text;
    if (text.startsWith('/')) return;

    const user = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    if (!user.language_selected) {
      // Auto-mark language selected on first direct message so chat is never interrupted
      db.setUserLanguage(ctx.from.id, user.language || 'en');
    }
    if (/\b(send\s+(me\s+)?(a\s+)?(pic|pics|photo|photos|selfie)|your\s+(pic|photo|selfie))\b/i.test(text)) {
      await handlePhotoRequest(ctx as unknown as Parameters<typeof handlePhotoRequest>[0]);
      return;
    }
    const safety = checkMessageSafety(text);
    if (!safety.allowed) {
      if (safety.inCharacterReply) {
        if (!db.hasTokenBalance(ctx.from.id)) {
          await ctx.reply(
            '🪙 You are out of AI tokens! Tap /plans to top up with Telegram Stars or /invite friends for +2,500 free tokens each.'
          );
          return;
        }
        const activePersona = getPersonaById(user.active_persona_id) ?? PERSONAS[0];
        db.deductTokens(ctx.from.id, 40);
        if (!safety.skipHistory) {
          db.recordMessage(ctx.from.id, activePersona.id, 'user', text);
          db.recordMessage(ctx.from.id, activePersona.id, 'assistant', safety.inCharacterReply);
        }
        await ctx.reply(safety.inCharacterReply);
      } else {
        await ctx.reply(`⚠️ ${safety.reason}`);
      }
      return;
    }

    if (!db.hasTokenBalance(ctx.from.id)) {
      await ctx.reply(
        '🪙 You are out of AI tokens! Tap /plans to top up with Telegram Stars or /invite friends for +2,500 free tokens each.'
      );
      return;
    }

    const persona = getPersonaById(user.active_persona_id) ?? PERSONAS[0];
    try {
      await ctx.replyWithChatAction('typing');

      const autoFact = ai.extractMemoryFact(text);
      if (autoFact) {
        db.addMemory(ctx.from.id, persona.id, autoFact);
      }
      const memories = db.getAllUserMemories(ctx.from.id, 50).map((m) => m.fact);
      const bondPoints = db.incrementBond(ctx.from.id, persona.id, 5);
      const history = db.getRecentMessages(ctx.from.id, persona.id, 30);

      // Periodic background AI fact extraction (avoids burning extra Gemini RPM on every short message)
      if (text.trim().length >= 30 && history.length % 4 === 0) {
        void ai.extractFactsWithAi(text, memories).then((facts) => {
          for (const fact of facts) {
            db.addMemory(ctx.from!.id, persona.id, fact);
          }
        });
      }

      // Brief 0.8-1.5s typing feel without risking webhook timeout
      if (history.length >= 6 && Math.random() < 0.25) {
        const delayMs = 800 + Math.floor(Math.random() * 700);
        await new Promise((r) => setTimeout(r, delayMs));
        await ctx.replyWithChatAction('typing').catch(() => {});
      }

      const { reply, bubbles, tokensUsed } = await ai.generateReply(
        persona,
        history,
        text,
        ctx.from.first_name,
        user.language || 'en',
        memories,
        bondPoints,
        user.persona_mood || 'playful'
      );

      db.deductTokens(ctx.from.id, tokensUsed);
      db.recordMessage(ctx.from.id, persona.id, 'user', text);
      db.recordMessage(ctx.from.id, persona.id, 'assistant', reply);

      const partsToSend = bubbles && bubbles.length > 0 ? bubbles : [reply];
      await ctx.reply(partsToSend[0]);
      for (let i = 1; i < partsToSend.length; i++) {
        await ctx.replyWithChatAction('typing').catch(() => {});
        await new Promise((r) => setTimeout(r, 700 + Math.floor(Math.random() * 500)));
        await ctx.reply(partsToSend[i]);
      }
    } catch (err) {
      console.error('[Bot] Text reply error:', err);
      await ctx.reply(`Wait say that again ${ctx.from.first_name}? 👀`).catch(() => {});
    }
  });

  bot.on('message:voice', async (ctx) => {
    if (!ctx.from) return;
    const user = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    if (!db.isUserVip(ctx.from.id)) {
      const vipPlan = getPlanById('vip_monthly')!;
      const kb = new InlineKeyboard().text(
        `🔥 Unlock VIP Voice — ⭐ ${vipPlan.stars} ($5, was $10)`,
        `buy_plan:${vipPlan.id}`
      );
      await ctx.reply(
        `🔒 *Voice Chats & Voice Notes are VIP-only!*\n\nGet *VIP Monthly ($5/mo — 50% OFF, was $10)* for *10,000 tokens*, Live Voice, and all 4 VIP personas.`,
        { parse_mode: 'Markdown', reply_markup: kb }
      );
      return;
    }
    if (!db.hasTokenBalance(ctx.from.id)) {
      await ctx.reply(
        '🪙 You are out of AI tokens! Tap /plans to top up or /invite friends for +2,500 free tokens each.'
      );
      return;
    }

    const persona = getPersonaById(user.active_persona_id) ?? PERSONAS[0];
    await ctx.replyWithChatAction('typing');

    try {
      const file = await ctx.getFile();
      const fileUrl = `https://api.telegram.org/file/bot${config.token}/${file.file_path}`;
      const audioRes = await fetch(fileUrl);
      const arrayBuf = await audioRes.arrayBuffer();
      const audioBase64 = Buffer.from(arrayBuf).toString('base64');

      const history = db.getRecentMessages(ctx.from.id, persona.id, 14);
      const result = await ai.generateReplyFromAudio(
        persona,
        history,
        audioBase64,
        'audio/ogg',
        ctx.from.first_name,
        user.language || 'en'
      );

      db.deductTokens(ctx.from.id, result.tokensUsed);
      db.incrementBond(ctx.from.id, persona.id, 8);
      db.recordMessage(ctx.from.id, persona.id, 'user', '🎙️ Voice note');
      db.recordMessage(ctx.from.id, persona.id, 'assistant', result.reply);

      try {
        await ctx.replyWithChatAction('record_voice');
        const mp3 = await tts.synthesizeMp3(
          result.reply,
          persona.gender,
          user.language || 'en',
          'sultry',
          persona.id
        );
        await ctx.replyWithVoice(new InputFile(mp3, 'reply.mp3'), {
          caption: result.reply,
        });
      } catch {
        await ctx.reply(result.reply);
      }
    } catch (err) {
      console.error('[Bot] Voice note error:', err);
      await ctx.reply('Sorry, I could not hear that voice note clearly—mind sending it again?');
    }
  });

  bot.on('message:photo', async (ctx) => {
    if (!ctx.from) return;
    const user = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    if (!db.isUserVip(ctx.from.id)) {
      const vipPlan = getPlanById('vip_monthly')!;
      const kb = new InlineKeyboard().text(
        `🔥 Unlock Pro Vision — ⭐ ${vipPlan.stars} ($5, was $10)`,
        `buy_plan:${vipPlan.id}`
      );
      await ctx.reply(
        `🔒 *Photo Vision is a Pro / VIP feature!*\n\nUpgrade to *VIP Monthly ($5/mo — 50% OFF)* so I can see and react to your photos, plus Live Voice and all 4 VIP personas.`,
        { parse_mode: 'Markdown', reply_markup: kb }
      );
      return;
    }
    if (!db.hasTokenBalance(ctx.from.id)) {
      await ctx.reply('🪙 You are out of AI tokens! Tap /plans to top up.');
      return;
    }

    const persona = getPersonaById(user.active_persona_id) ?? PERSONAS[0];
    await ctx.replyWithChatAction('typing');

    try {
      const photos = ctx.message.photo;
      const bestPhoto = photos[photos.length - 1];
      const file = await ctx.api.getFile(bestPhoto.file_id);
      const fileUrl = `https://api.telegram.org/file/bot${config.token}/${file.file_path}`;
      const imgRes = await fetch(fileUrl);
      const arrayBuf = await imgRes.arrayBuffer();
      const imageBase64 = Buffer.from(arrayBuf).toString('base64');
      const mimeType = file.file_path?.endsWith('.png') ? 'image/png' : 'image/jpeg';

      const memories = db.getAllUserMemories(ctx.from.id, 30).map((m) => m.fact);
      const bondPoints = db.incrementBond(ctx.from.id, persona.id, 8);
      const history = db.getRecentMessages(ctx.from.id, persona.id, 14);
      const caption = ctx.message.caption || '';

      const { reply, tokensUsed } = await ai.generateReplyFromImage(
        persona,
        history,
        imageBase64,
        mimeType,
        caption,
        ctx.from.first_name,
        user.language || 'en',
        memories,
        bondPoints,
        user.persona_mood || 'playful'
      );

      db.deductTokens(ctx.from.id, tokensUsed);
      db.recordMessage(ctx.from.id, persona.id, 'user', caption ? `📷 ${caption}` : '📷 [Photo]');
      db.recordMessage(ctx.from.id, persona.id, 'assistant', reply);

      await ctx.reply(reply);
    } catch (err) {
      console.error('[Bot] Photo error:', err);
      await ctx.reply('wait that pic took forever to load lol send it again?').catch(() => {});
    }
  });

  bot.on('message:sticker', async (ctx) => {
    if (!ctx.from) return;
    const user = db.upsertUser(ctx.from.id, ctx.from.first_name, ctx.from.username);
    if (!db.hasTokenBalance(ctx.from.id)) {
      await ctx.reply('🪙 You are out of AI tokens! Tap /plans to top up.');
      return;
    }

    const persona = getPersonaById(user.active_persona_id) ?? PERSONAS[0];
    const emoji = ctx.message.sticker.emoji || '😄';
    const setName = ctx.message.sticker.set_name || 'sticker';

    await ctx.replyWithChatAction('typing');
    // React with a matching emoji on the sticker when Telegram allows it
    void ctx.react(emoji as Parameters<typeof ctx.react>[0]).catch(() => {});

    try {
      const memories = db.getAllUserMemories(ctx.from.id, 30).map((m) => m.fact);
      const bondPoints = db.incrementBond(ctx.from.id, persona.id, 5);
      const history = db.getRecentMessages(ctx.from.id, persona.id, 20);
      const sticker = ctx.message.sticker;
      const visualFileId =
        !sticker.is_animated && !sticker.is_video
          ? sticker.file_id
          : sticker.thumbnail?.file_id;

      let replyText = '';
      if (visualFileId) {
        try {
          const file = await ctx.api.getFile(visualFileId);
          const fileUrl = `https://api.telegram.org/file/bot${config.token}/${file.file_path}`;
          const imgRes = await fetch(fileUrl);
          const buf = await imgRes.arrayBuffer();
          const base64 = Buffer.from(buf).toString('base64');
          const mimeType = file.file_path?.endsWith('.jpg') ? 'image/jpeg' : 'image/webp';
          const visionRes = await ai.generateReplyFromImage(
            persona,
            history,
            base64,
            mimeType,
            `This is a Telegram sticker (${emoji} from "${setName}"). React with genuine humor to what you actually see in this sticker!`,
            ctx.from.first_name,
            user.language || 'en',
            memories,
            bondPoints,
            user.persona_mood || 'playful',
            false
          );
          replyText = visionRes.reply;
        } catch (visionErr) {
          console.warn('[Bot] Sticker vision fallback to text:', visionErr);
        }
      }

      if (!replyText) {
        const stickerPrompt = `[User sent a Telegram sticker: ${emoji} (pack: "${setName}"). React with genuine humor, teasing, or playful banter like a real person!]`;
        const textRes = await ai.generateReply(
          persona,
          history,
          stickerPrompt,
          ctx.from.first_name,
          user.language || 'en',
          memories,
          bondPoints,
          user.persona_mood || 'playful'
        );
        replyText = textRes.reply;
      }

      db.deductTokens(ctx.from.id, 40);
      db.recordMessage(ctx.from.id, persona.id, 'user', `[Sticker ${emoji}]`);
      db.recordMessage(ctx.from.id, persona.id, 'assistant', replyText);

      await ctx.reply(replyText);
    } catch (err) {
      console.error('[Bot] Sticker error:', err);
      await ctx.reply(`lmao okay ${emoji}`).catch(() => {});
    }
  });

  return bot;
}
