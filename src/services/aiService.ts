import { GoogleGenAI } from '@google/genai';
import type { Persona } from '../personas/catalog.js';
import type { ChatMessageRecord } from '../db/database.js';
import { checkMessageSafety } from '../utils/safety.js';

export const SUPPORTED_LANGUAGES: Record<string, string> = {
  en: 'English',
  ru: 'Russian (Русский)',
  es: 'Spanish (Español)',
  hi: 'Hindi (हिन्दी)',
  de: 'German (Deutsch)',
  ch: 'Swiss German (Schwiizerdütsch)',
  ar: 'Arabic (العربية)',
};

export interface AiReplyResult {
  reply: string;
  tokensUsed: number;
}

export class AiPersonaService {
  private client: GoogleGenAI | null;
  private model: string;

  constructor(apiKey?: string, model = 'gemini-3.5-flash-lite') {
    const trimmed = apiKey?.trim();
    this.client =
      trimmed && trimmed !== 'your_gemini_api_key_here'
        ? new GoogleGenAI({ apiKey: trimmed })
        : null;
    this.model = model;
  }

  get isLiveAiEnabled(): boolean {
    return this.client !== null;
  }

  get activeProviderName(): string {
    return `Gemini (${this.model})`;
  }

  async generateReply(
    persona: Persona,
    history: ChatMessageRecord[],
    userMessage: string,
    userName: string,
    language = 'en',
    memories: string[] = [],
    bondPoints = 0,
    mood = 'playful'
  ): Promise<AiReplyResult> {
    if (!this.client) {
      const reply = this.generateSmartFallbackReply(persona, history, userMessage, userName);
      return { reply, tokensUsed: Math.ceil((userMessage.length + reply.length) / 3) };
    }

    const langName = SUPPORTED_LANGUAGES[language] || 'English';
    const bondStage =
      bondPoints >= 150
        ? 'Deeply close & affectionate'
        : bondPoints >= 60
        ? 'Warm, comfortable & flirty'
        : bondPoints >= 20
        ? 'Playful & interested'
        : 'Fresh new match';
    const memoryBlock = memories.length
      ? `\nThings you remember about ${userName} (reference naturally when relevant, never list them):\n- ${memories.join('\n- ')}`
      : '';

    const isDryReply = /^(ok|okay|k|hm+|mhm|yeah|yep|yup|no|nope|lol|haha+|nice|cool|idk|sure|fine|alright|\.+|\?+)$/i.test(
      userMessage.trim()
    ) || userMessage.trim().split(/\s+/).length <= 2;

    const dryHint = isDryReply
      ? `\nThe user sent a super short reply ("${userMessage.trim()}"). React casually like a real friend (tease or pivot naturally) without sounding robotic.`
      : '';

    const contents = [
      ...history.map((msg) => ({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }],
      })),
      {
        role: 'user',
        parts: [{ text: userMessage }],
      },
    ];

    try {
      const modelsToTry = Array.from(
        new Set([this.model, 'gemini-3.5-flash-lite', 'gemini-3.8-flash'])
      );
      let response: Awaited<ReturnType<typeof this.client.models.generateContent>> | null = null;
      let lastModelErr: unknown;
      for (const modelName of modelsToTry) {
        try {
          response = await this.callGeminiWithRetry(async () =>
            this.client!.models.generateContent({
              model: modelName,
              contents,
              config: {
                systemInstruction: `${persona.systemPrompt}\nThe user's name is ${userName} (use it rarely, like a real person). Mood: ${mood}. Bond: ${bondStage}.${memoryBlock}${dryHint}\nCRITICAL: Reply ONLY in ${langName}. Never use * asterisks. Sound like a real person texting (1 short sentence, max 24 words), not a flirting bot.`,
                temperature: 0.9,
                maxOutputTokens: 80,
              },
            })
          );
          break;
        } catch (modelErr) {
          lastModelErr = modelErr;
        }
      }
      if (!response) throw lastModelErr;

      const text = response.text?.trim();
      if (!text) {
        const reply = this.generateSmartFallbackReply(persona, history, userMessage, userName);
        return { reply, tokensUsed: Math.ceil((userMessage.length + reply.length) / 3) };
      }

      const safety = checkMessageSafety(text);
      const rawReply = safety.allowed
        ? text
        : `Hey ${userName}, let's keep things fun and flirty without crossing the line! Tell me what you're up to tonight.`;
      const finalReply = this.clampToShortReply(rawReply, 30);

      const tokensUsed = Math.max(
        100,
        Math.ceil((userMessage.length + finalReply.length) / 2) + 80
      );

      return { reply: finalReply, tokensUsed };
    } catch (err) {
      console.error('[AI] Gemini API error, falling back to smart reply:', err);
      const reply = this.generateSmartFallbackReply(persona, history, userMessage, userName);
      return { reply, tokensUsed: Math.max(80, Math.ceil((userMessage.length + reply.length) / 2) + 65) };
    }
  }

  async generateReplyFromAudio(
    persona: Persona,
    history: ChatMessageRecord[],
    audioBase64: string,
    mimeType: string,
    userName: string,
    language = 'en'
  ): Promise<{ transcript: string; reply: string; tokensUsed: number }> {
    const langName = SUPPORTED_LANGUAGES[language] || 'English';
    if (!this.client) {
      const res = await this.generateReply(
        persona,
        history,
        'Hey, I just sent you a voice note!',
        userName,
        language
      );
      return {
        transcript: '(Voice message)',
        reply: res.reply,
        tokensUsed: res.tokensUsed,
      };
    }

    try {
      const response = await this.client.models.generateContent({
        model: this.model,
        contents: [
          ...history.map((msg) => ({
            role: msg.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: msg.content }],
          })),
          {
            role: 'user',
            parts: [
              { inlineData: { data: audioBase64, mimeType } },
              {
                text: `Listen to the user voice message and reply naturally in ${langName} (1-2 short, direct sentences).`,
              },
            ],
          },
        ],
        config: {
          systemInstruction: `${persona.systemPrompt}\nThe user's name is ${userName}. Reply natively in ${langName}.`,
          temperature: 0.9,
          maxOutputTokens: 200,
        },
      });

      const reply = response.text?.trim() || `Hey ${userName}, I heard you! Tell me more.`;
      const safety = checkMessageSafety(reply);
      return {
        transcript: '(Voice message)',
        reply: safety.allowed
          ? reply
          : `Hey ${userName}, let's keep things fun and flirty!`,
        tokensUsed: Math.max(200, Math.ceil(reply.length / 2) + 160),
      };
    } catch (err) {
      console.error('[AI] Gemini audio error:', err);
      const res = await this.generateReply(
        persona,
        history,
        'Hey, I just sent you a voice note!',
        userName
      );
      return {
        transcript: '(Voice message)',
        reply: res.reply,
        tokensUsed: res.tokensUsed,
      };
    }
  }

  async generateElenaSongLyrics(
    userName: string,
    language = 'en',
    topic = ''
  ): Promise<string> {
    const langName = SUPPORTED_LANGUAGES[language] || 'English';
    if (!this.client) {
      return `Barcelona lights are shining low,\nThinking of you, ${userName}, slow and close,\nStay a little longer in the night,\nEverything feels better in your light.`;
    }
    try {
      const response = await this.callGeminiWithRetry(() =>
        this.client!.models.generateContent({
          model: this.model,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Write a short, romantic, catchy 4-line song verse as Elena Rostova singing to ${userName}${topic ? ` about "${topic}"` : ''}. Reply ONLY with the 4 sung lines in ${langName}. No title, no asterisks, no emojis.`,
                },
              ],
            },
          ],
          config: {
            temperature: 0.92,
            maxOutputTokens: 100,
          },
        })
      );
      return (
        response.text?.replace(/\*+/g, '').trim() ||
        `Barcelona lights are shining low,\nThinking of you, ${userName}, slow and close.`
      );
    } catch {
      return `Barcelona lights are shining low,\nThinking of you, ${userName}, slow and close.`;
    }
  }

  async generateProactiveCheckIn(
    persona: Persona,
    history: ChatMessageRecord[],
    memories: string[],
    userName: string,
    language = 'en',
    nudgeNumber = 1
  ): Promise<string> {
    if (!this.client) {
      return nudgeNumber === 1
        ? `hey ${userName}, u there? 👀`
        : `hey ${userName}, hope ur day's going good 💛`;
    }

    const langName = SUPPORTED_LANGUAGES[language] || 'English';
    const memText = memories.length ? `Saved facts: ${memories.join('; ')}.` : '';
    const recent = history
      .slice(-4)
      .map((m) => `${m.role}: ${m.content}`)
      .join('\n');
    const timingContext =
      nudgeNumber === 1
        ? `${userName} hasn't replied in 5 minutes.`
        : `It's been a day since you last texted ${userName}.`;

    try {
      const response = await this.client.models.generateContent({
        model: this.model,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `${timingContext} Send a VERY SHORT, natural, human text in ${langName} (MAX 4–9 words, like "hey u there? 👀" or "how's ur day going? 💛").\n${memText}\nRecent chat:\n${recent}`,
              },
            ],
          },
        ],
        config: {
          systemInstruction: `${persona.systemPrompt}\nReply ONLY in ${langName}. STRICT MAX 9 WORDS.`,
          temperature: 0.9,
          maxOutputTokens: 35,
        },
      });
      const raw = response.text?.trim() || `hey ${userName}, u there? 👀`;
      return this.clampToShortReply(raw, 10);
    } catch {
      return `hey ${userName}, u there? 👀`;
    }
  }

  private async callGeminiWithRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
    let lastErr: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await fn();
      } catch (err: unknown) {
        lastErr = err;
        const status = (err as { status?: number })?.status;
        const retryable = status === 503 || status === 429;
        if (!retryable || attempt === retries) break;
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
      }
    }
    throw lastErr;
  }

  clampToShortReply(text: string, maxWords = 24): string {
    const singleLine = text
      .replace(/\*+/g, '')
      .replace(/\s*—\s*/g, ', ')
      .replace(/\s+/g, ' ')
      .trim();
    const sentences = singleLine.match(/[^.!?]+[.!?]+/g);
    const candidate = sentences ? sentences.slice(0, 2).join(' ').trim() : singleLine;
    const words = candidate.split(' ');
    if (words.length <= maxWords) return candidate;
    return `${words.slice(0, maxWords).join(' ').replace(/[,;:-]+$/, '')}?`;
  }

  extractMemoryFact(userMessage: string): string | null {
    const trimmed = userMessage.trim();
    const nicknameMatch = /\bcall me\s+([a-z0-9\s'-]{2,25})/i.exec(trimmed);
    if (nicknameMatch) {
      return `Prefers to be called "${nicknameMatch[1].trim()}"`;
    }
    const patterns = [
      /\b(?:i am|i'm|im)\s+(?:a|an)\s+([a-z0-9\s-]{3,40})/i,
      /\b(?:i live in|i'm from|im from)\s+([a-z\s,]{2,40})/i,
      /\b(?:i love|i like|my favorite\s+[a-z]+\s+is)\s+([a-z0-9\s,&-]{3,50})/i,
      /\bmy name is\s+([a-z\s]{2,30})/i,
    ];
    for (const p of patterns) {
      const m = p.exec(trimmed);
      if (m) return m[0].trim();
    }
    return null;
  }

  async extractFactsWithAi(
    userMessage: string,
    existingMemories: string[]
  ): Promise<string[]> {
    if (!this.client || userMessage.trim().length < 8) return [];
    try {
      const existingText = existingMemories.slice(0, 15).join('; ');
      const response = await this.client.models.generateContent({
        model: this.model,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Extract any new personal facts, preferences, nicknames, plans, or life details from this user message (any language). Return ONLY a short semicolon-separated list of concise facts in English, or NONE if there are no new facts.\nAlready known: ${existingText || 'none'}\nUser message: "${userMessage}"`,
              },
            ],
          },
        ],
        config: {
          temperature: 0.1,
          maxOutputTokens: 80,
        },
      });
      const raw = response.text?.trim() || '';
      if (!raw || /^none$/i.test(raw)) return [];
      return raw
        .split(/[;\n]+/)
        .map((s) => s.replace(/^[-•*\d.)\s]+/, '').trim())
        .filter((s) => s.length >= 4 && s.length <= 160 && !/^none$/i.test(s));
    } catch {
      return [];
    }
  }

  private generateSmartFallbackReply(
    persona: Persona,
    history: ChatMessageRecord[],
    userMessage: string,
    userName: string
  ): string {
    const lower = userMessage.toLowerCase().trim();
    const isFirstTurn = history.length === 0;
    const idx = history.length;

    if (/\b(hi|hello|hey|yo|sup|hola|good morning|good evening)\b/.test(lower)) {
      if (isFirstTurn) {
        return `hey ${userName}, just chilling in ${persona.city} rn. what's good?`;
      }
      const greetings = ['hey, what you up to?', 'yo, how is your day going?', 'heyy, just got on my phone'];
      return greetings[idx % greetings.length];
    }

    if (/\b(movie|film|cinema|watch)\b/.test(lower)) {
      return `honestly ${persona.favoriteMovie}, still hits every time. you seen it?`;
    }

    if (/\b(song|music|listen|track|playlist)\b/.test(lower)) {
      return `been looping ${persona.favoriteSong} lately. what do you listen to?`;
    }

    if (/\b(food|eat|hungry|dinner|lunch|pizza)\b/.test(lower)) {
      return `craving ${persona.favoriteFood} rn tbh. what are you eating?`;
    }

    if (/\b(how are you|how r u|wyd|what are you doing|whats up|what's up)\b/.test(lower)) {
      return `not much, just messing around with ${persona.interests[0].toLowerCase()}. you free rn?`;
    }

    if (/\b(name|who are you|about you|tell me about)\b/.test(lower)) {
      return `i'm ${persona.name}, ${persona.age}, from ${persona.city}. mostly into ${persona.interests.slice(0, 2).join(' and ').toLowerCase()}.`;
    }

    if (/\b(bored|sad|tired|lonely|stressed|sucked)\b/.test(lower)) {
      const empathy = [
        'ugh that sounds rough. long day?',
        'damn i feel that. you off work now at least?',
        'yeah those days drain everything out of you.',
      ];
      return empathy[idx % empathy.length];
    }

    if (/^(ok|okay|k|cool|nice|lol|haha|yeah|yep|nah|nope|idk|same)$/i.test(lower)) {
      const dryReplies = [
        'lol dry much? what are you actually doing rn',
        'haha fair. anyway, survive your day okay?',
        'you sound half asleep lol',
      ];
      return dryReplies[idx % dryReplies.length];
    }

    if (lower.endsWith('?')) {
      return `depends on my mood tbh, probably something spontaneous. what about you?`;
    }

    const followUps = [
      'wait fr? okay i need the backstory on that.',
      'haha no way, that actually sounds hilarious.',
      'fair enough, i can respect that.',
      'wait what happened after that?',
    ];
    return followUps[idx % followUps.length];
  }
}
