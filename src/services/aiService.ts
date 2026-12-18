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
  bubbles?: string[];
  tokensUsed: number;
}

interface OpenAiCompatProvider {
  name: string;
  url: string;
  apiKey: string;
  model: string;
}

export class AiPersonaService {
  private client: GoogleGenAI | null;
  private secondaryGeminiClient: GoogleGenAI | null;
  private compatProviders: OpenAiCompatProvider[];
  private model: string;

  constructor(apiKey?: string, model = 'gemini-3.5-flash-lite') {
    const trimmed = apiKey?.trim();
    this.client =
      trimmed && trimmed !== 'your_gemini_api_key_here'
        ? new GoogleGenAI({ apiKey: trimmed })
        : null;
    const secondaryKey = process.env.GEMINI_API_KEY_2?.trim();
    this.secondaryGeminiClient =
      secondaryKey && secondaryKey !== trimmed && secondaryKey !== 'your_gemini_api_key_here'
        ? new GoogleGenAI({ apiKey: secondaryKey })
        : null;

    this.compatProviders = [];
    const groqKey = process.env.GROQ_API_KEY?.trim();
    if (groqKey) {
      this.compatProviders.push({
        name: 'Groq',
        url: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: groqKey,
        model: process.env.GROQ_MODEL?.trim() || 'openai/gpt-oss-20b',
      });
    }
    const cerebrasKey = process.env.CEREBRAS_API_KEY?.trim();
    if (cerebrasKey) {
      this.compatProviders.push({
        name: 'Cerebras',
        url: 'https://api.cerebras.ai/v1/chat/completions',
        apiKey: cerebrasKey,
        model: process.env.CEREBRAS_MODEL?.trim() || 'llama-3.3-70b',
      });
    }
    const openrouterKey = process.env.OPENROUTER_API_KEY?.trim();
    if (openrouterKey) {
      this.compatProviders.push({
        name: 'OpenRouter',
        url: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey: openrouterKey,
        model: process.env.OPENROUTER_MODEL?.trim() || 'openrouter/free',
      });
    }
    const mistralKey = process.env.MISTRAL_API_KEY?.trim();
    if (mistralKey) {
      this.compatProviders.push({
        name: 'Mistral',
        url: 'https://api.mistral.ai/v1/chat/completions',
        apiKey: mistralKey,
        model: process.env.MISTRAL_MODEL?.trim() || 'mistral-small-latest',
      });
    }
    const cfToken = process.env.CLOUDFLARE_API_TOKEN?.trim();
    const cfAccountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
    if (cfToken && cfAccountId) {
      this.compatProviders.push({
        name: 'Cloudflare',
        url: `https://api.cloudflare.com/client/v4/accounts/${cfAccountId}/ai/v1/chat/completions`,
        apiKey: cfToken,
        model: process.env.CLOUDFLARE_MODEL?.trim() || '@cf/meta/llama-3.1-8b-instruct-fast',
      });
    }

    this.model = model;
  }

  get isLiveAiEnabled(): boolean {
    return (
      this.client !== null ||
      this.secondaryGeminiClient !== null ||
      this.compatProviders.length > 0
    );
  }

  get activeProviderName(): string {
    const names: string[] = [];
    if (this.client) names.push(`Gemini (${this.model})`);
    if (this.secondaryGeminiClient) names.push('Gemini-2');
    for (const p of this.compatProviders) names.push(p.name);
    return names.join(' -> ') || 'Fallback';
  }

  async generateReply(
    persona: Persona,
    history: ChatMessageRecord[],
    userMessage: string,
    userName: string,
    language = 'en',
    memories: string[] = [],
    bondPoints = 0,
    mood = 'playful',
    preferFastGroq = false,
    learnedPhrases: string[] = []
  ): Promise<AiReplyResult> {
    const langName = SUPPORTED_LANGUAGES[language] || 'English';
    const bondStage =
      bondPoints >= 150
        ? 'Deeply close & affectionate (earned)'
        : bondPoints >= 80
        ? 'Warm & impressed (ready to say yes if they ask nicely)'
        : bondPoints >= 35
        ? 'Slightly interested but still guarded'
        : 'Selfish, unimpressed & hard to get (dont care yet)';
    const isRude = /\b(shut up|stupid|idiot|asshole|bitch|whore|slut|hoe|skank|ugly|annoying|trash|useless|fuck off|hate u|hate you|stfu|loser|dumb)\b/i.test(
      userMessage
    );
    const bondBehaviorHint =
      bondPoints >= 80 && !isRude
        ? `\nRELATIONSHIP: ${userName} has been genuinely nice and earned your trust. If they ask you to be their gf/bf nicely, you can say okay.`
        : `\nRELATIONSHIP: Be selfish and unimpressed right now—act like you don't care. If they ask "do u love me" or "i love u", say no and tell them to impress you first.`;
    const memoryBlock = memories.length
      ? `\nThings you remember about ${userName} (reference naturally when relevant, never list them):\n- ${memories.join('\n- ')}`
      : '';

    const isDryReply = /^(ok|okay|k|hm+|mhm|yeah|yep|yup|no|nope|lol|haha+|nice|cool|idk|sure|fine|alright|\.+|\?+)$/i.test(
      userMessage.trim()
    ) || userMessage.trim().split(/\s+/).length <= 2;

    const dryHint = isDryReply
      ? `\nThe user sent a super short reply ("${userMessage.trim()}"). React casually like a real friend (tease or pivot naturally) without sounding robotic.`
      : '';
    const elenaTemperHint =
      persona.id === 'elena'
        ? `\nPERSONALITY: You are extremely stubborn, proud, and quick to snap or get angry if someone annoys or disrespects you.`
        : '';
    const emotionHint =
      mood === 'angry' || isRude
        ? `\nEMOTION: You are genuinely pissed off / annoyed right now. Reply with sharp attitude, sarcasm, or cold anger like a real mad girlfriend/boyfriend. Do NOT be polite or sweet.`
        : elenaTemperHint;

    const styleHint = this.learnUserTextingStyle(history, userMessage);
    const learnedHint = learnedPhrases.length
      ? `\nFresh Reddit/human texting vibes (for tone inspiration only, never copy verbatim): ${learnedPhrases.join(' | ')}`
      : '';
    const systemInstruction = `${persona.systemPrompt}\nThe user's name is ${userName} (use it rarely, like a real person). Mood: ${mood}. Bond: ${bondStage}.${bondBehaviorHint}${memoryBlock}${styleHint}${learnedHint}${dryHint}${emotionHint}\nCRITICAL: Reply ONLY in ${langName}. NEVER say you are a bot, AI, or language model. Never use * asterisks. Use natural humor and wit, and keep it as short as possible (1 short sentence, max 14 words).`;

    if (!this.isLiveAiEnabled) {
      const reply = this.generateSmartFallbackReply(persona, history, userMessage, userName);
      return { reply, tokensUsed: 40 };
    }

    const cleanHistory = history.filter(
      (msg) =>
        !/\b(kill myself|suicide|end my life|want to die|wanna die|hurt myself|rape|raping|i['’]?m not going to (continue|keep)|sorry,?\s+but i['’]?m not going to)\b/i.test(
          msg.content
        )
    );
    const contents = [
      ...cleanHistory.map((msg) => ({
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: msg.content }],
      })),
      {
        role: 'user',
        parts: [{ text: userMessage }],
      },
    ];

    const geminiClients = [this.client, this.secondaryGeminiClient].filter(
      (c): c is GoogleGenAI => c !== null
    );
    const modelsToTry = Array.from(
      new Set([
        this.model,
        'gemini-3.5-flash',
      ])
    );

    let text: string | undefined;
    let lastModelErr: unknown;

    // For real-time Live Voice, try Groq first (~400ms) before multi-model Gemini fallback
    if (preferFastGroq && this.compatProviders.length > 0) {
      const groqProvider = this.compatProviders.find((p) => p.name === 'Groq');
      if (groqProvider) {
        try {
          const candidate = await this.callOpenAiCompatibleProvider(
            groqProvider,
            systemInstruction,
            history,
            userMessage
          );
          if (candidate) text = candidate;
        } catch (provErr) {
          lastModelErr = provErr;
        }
      }
    }

    if (!text) {
      for (const gClient of geminiClients) {
      for (const modelName of modelsToTry) {
        try {
          const isLite = modelName.includes('lite');
          const response = await Promise.race([
            this.callGeminiWithRetry(
              async () =>
                gClient.models.generateContent({
                  model: modelName,
                  contents,
                  config: {
                    systemInstruction,
                    temperature: 0.9,
                    maxOutputTokens: 200,
                    ...(isLite ? {} : { thinkingConfig: { thinkingBudget: 0 } }),
                  },
                }),
              this.compatProviders.length > 0 ? 0 : 1
            ),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error(`${modelName} timeout`)), 3500)
            ),
          ]);
          const parts = response.candidates?.[0]?.content?.parts ?? [];
          const nonThoughtText = parts
            .filter((p) => !(p as { thought?: boolean }).thought && typeof p.text === 'string')
            .map((p) => p.text)
            .join(' ')
            .trim();
          const candidate = nonThoughtText || response.text?.trim();
          if (candidate) {
            text = candidate;
            break;
          }
        } catch (modelErr) {
          lastModelErr = modelErr;
        }
      }
      if (text) break;
    }
    }

    if (!text && this.compatProviders.length > 0) {
      for (const provider of this.compatProviders) {
        try {
          const candidate = await this.callOpenAiCompatibleProvider(
            provider,
            systemInstruction,
            history,
            userMessage
          );
          if (candidate) {
            text = candidate;
            break;
          }
        } catch (provErr) {
          lastModelErr = provErr;
          console.warn(`[AI] ${provider.name} failover error:`, provErr);
        }
      }
    }

    if (!text) {
      if (lastModelErr) {
        console.error('[AI] All providers failed, falling back to smart reply:', lastModelErr);
      }
      const reply = this.generateSmartFallbackReply(persona, history, userMessage, userName);
      return { reply, tokensUsed: 40 };
    }

    const safety = checkMessageSafety(text);
    const isRefusal = /\b(i['’]?m not going to (continue|keep)|sorry,?\s+but i['’]?m not going to|i['’]?m sorry,?\s+but i can['’]?t|i cannot help with that|i can['’]?t assist with that|cannot fulfill|as an ai)\b/i.test(
      text
    );
    if (isRefusal) {
      const reply = this.generateSmartFallbackReply(persona, history, userMessage, userName);
      return { reply, tokensUsed: 40 };
    }
    const rawReply = safety.allowed
      ? text
      : `Hey ${userName}, let's keep things fun and flirty without crossing the line! Tell me what you're up to tonight.`;
    const deBotted = /\b(i am an? (ai|bot|language model)|i'm an? (ai|bot|language model)|as an ai)\b/i.test(rawReply)
      ? `lol what? im literally just chilling on my phone rn`
      : rawReply;
    const finalReply = this.clampToShortReply(deBotted, 16);

    // 40 tokens per message
    const tokensUsed = 40;

    return { reply: finalReply, tokensUsed };
  }

  private async callOpenAiCompatibleProvider(
    provider: OpenAiCompatProvider,
    systemInstruction: string,
    history: ChatMessageRecord[],
    userMessage: string
  ): Promise<string> {
    const messages = [
      { role: 'system', content: systemInstruction },
      ...history.slice(-14).map((msg) => ({
        role: msg.role === 'assistant' ? 'assistant' : 'user',
        content: msg.content,
      })),
      { role: 'user', content: userMessage },
    ];

    const res = await fetch(provider.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${provider.apiKey}`,
      },
      body: JSON.stringify({
        model: provider.model,
        messages,
        temperature: 0.9,
        max_tokens: 500,
        ...(provider.name === 'Groq' ? { reasoning_effort: 'low' } : {}),
      }),
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new Error(`${provider.name} HTTP ${res.status}: ${errBody.slice(0, 150)}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return data.choices?.[0]?.message?.content?.trim() || '';
  }

  private async transcribeWithGroqWhisper(
    audioBase64: string,
    mimeType: string,
    language = 'en'
  ): Promise<string> {
    const groqKey = process.env.GROQ_API_KEY?.trim();
    if (!groqKey) return '';
    const ext = mimeType.includes('mp4') ? 'mp4' : mimeType.includes('ogg') ? 'ogg' : 'webm';
    const buf = Buffer.from(audioBase64, 'base64');
    const form = new FormData();
    form.append('file', new Blob([buf], { type: mimeType }), `voice.${ext}`);
    form.append('model', 'whisper-large-v3-turbo');
    if (language && language !== 'ch') {
      form.append('language', language);
    }

    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${groqKey}` },
      body: form,
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return '';
    const data = (await res.json()) as { text?: string };
    return data.text?.trim() || '';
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

    // Fast path: Groq Whisper (~300ms) -> multi-provider reply (~400ms) for real-time voice
    if (process.env.GROQ_API_KEY?.trim()) {
      try {
        const transcriptText = await this.transcribeWithGroqWhisper(audioBase64, mimeType, language);
        if (transcriptText) {
          const res = await this.generateReply(
            persona,
            history,
            transcriptText,
            userName,
            language,
            [],
            0,
            'playful',
            true
          );
          return {
            transcript: transcriptText,
            reply: res.reply,
            tokensUsed: 50,
          };
        }
      } catch (err) {
        console.warn('[AI] Groq Whisper fast path failed, trying Gemini audio:', err);
      }
    }

    const geminiClients = [this.client, this.secondaryGeminiClient].filter(
      (c): c is GoogleGenAI => c !== null
    );
    const audioModels = Array.from(
      new Set([this.model, 'gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.8-flash'])
    );

    for (const gClient of geminiClients) {
      for (const modelName of audioModels) {
        try {
          const isLite = modelName.includes('lite');
          const response = await gClient.models.generateContent({
            model: modelName,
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
              ...(isLite ? {} : { thinkingConfig: { thinkingBudget: 0 } }),
            },
          });

          const parts = response.candidates?.[0]?.content?.parts ?? [];
          const nonThought = parts
            .filter((p) => !(p as { thought?: boolean }).thought && typeof p.text === 'string')
            .map((p) => p.text)
            .join(' ')
            .trim();
          const raw = nonThought || response.text?.trim();
          if (raw) {
            const safety = checkMessageSafety(raw);
            return {
              transcript: '(Voice message)',
              reply: this.clampToShortReply(
                safety.allowed ? raw : `Hey ${userName}, let's keep things fun and flirty!`,
                28
              ),
              tokensUsed: 50,
            };
          }
        } catch (err) {
          console.warn(`[AI] Audio model ${modelName} failed:`, err);
        }
      }
    }

    // Failover: transcribe via Groq Whisper then reply via multi-provider chat
    try {
      const transcriptText = await this.transcribeWithGroqWhisper(audioBase64, mimeType, language);
      const promptText = transcriptText || 'Hey, I just sent you a voice note!';
      const res = await this.generateReply(persona, history, promptText, userName, language);
      return {
        transcript: transcriptText || '(Voice message)',
        reply: res.reply,
        tokensUsed: 50,
      };
    } catch (err) {
      console.error('[AI] Audio failover error:', err);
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
        tokensUsed: 50,
      };
    }
  }

  async generateReplyFromImage(
    persona: Persona,
    history: ChatMessageRecord[],
    imageBase64: string,
    mimeType: string,
    caption: string,
    userName: string,
    language = 'en',
    memories: string[] = [],
    bondPoints = 0,
    mood = 'playful',
    allowFallbackText = true
  ): Promise<AiReplyResult> {
    const langName = SUPPORTED_LANGUAGES[language] || 'English';
    const memBlock = memories.length ? `\nKnown about ${userName}: ${memories.slice(0, 8).join('; ')}.` : '';
    const sysInstr = `${persona.systemPrompt}\nUser: ${userName}. Mood: ${mood}. Bond: ${bondPoints}.${memBlock}\nCRITICAL: Reply ONLY in ${langName}. Never say you are a bot/AI. React to the photo like a real person texting with humor and personality (1 short sentence, max 16 words).`;
    const userPrompt = caption.trim()
      ? `The user sent this photo with caption: "${caption.trim()}". React naturally to what you see.`
      : `The user sent this photo. React naturally and playfully to what you see in it.`;

    const geminiClients = [this.client, this.secondaryGeminiClient].filter(
      (c): c is GoogleGenAI => c !== null
    );
    const visionModels = Array.from(new Set(['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.8-flash', this.model]));

    for (const gClient of geminiClients) {
      for (const modelName of visionModels) {
        try {
          const isLite = modelName.includes('lite');
          const response = await Promise.race([
            gClient.models.generateContent({
              model: modelName,
              contents: [
                ...history.slice(-6).map((msg) => ({
                  role: msg.role === 'assistant' ? 'model' : 'user',
                  parts: [{ text: msg.content }],
                })),
                {
                  role: 'user',
                  parts: [
                    { inlineData: { data: imageBase64, mimeType } },
                    { text: userPrompt },
                  ],
                },
              ],
              config: {
                systemInstruction: sysInstr,
                temperature: 0.9,
                maxOutputTokens: 160,
                ...(isLite ? {} : { thinkingConfig: { thinkingBudget: 0 } }),
              },
            }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error(`${modelName} vision timeout`)), 5500)
            ),
          ]);
          const parts = response.candidates?.[0]?.content?.parts ?? [];
          const nonThought = parts
            .filter((p) => !(p as { thought?: boolean }).thought && typeof p.text === 'string')
            .map((p) => p.text)
            .join(' ')
            .trim();
          const raw = nonThought || response.text?.trim();
          if (raw) {
            return { reply: this.clampToShortReply(raw, 16), tokensUsed: 50 };
          }
        } catch (err) {
          console.warn(`[AI] Vision ${modelName} failed:`, err);
        }
      }
    }

    // Failover: OpenRouter free vision models if configured
    const openRouter = this.compatProviders.find((p) => p.name === 'OpenRouter');
    if (openRouter) {
      for (const orModel of ['google/gemma-4-26b-a4b-it:free', 'google/gemma-4-31b-it:free', 'nvidia/nemotron-3.5-super-vl:free']) {
        try {
          const res = await fetch(openRouter.url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${openRouter.apiKey}`,
            },
            body: JSON.stringify({
              model: orModel,
              messages: [
                { role: 'system', content: sysInstr },
                {
                  role: 'user',
                  content: [
                    { type: 'text', text: userPrompt },
                    { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } },
                  ],
                },
              ],
              max_tokens: 200,
            }),
            signal: AbortSignal.timeout(7000),
          });
          if (res.ok) {
            const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
            const raw = data.choices?.[0]?.message?.content?.trim();
            if (raw) return { reply: this.clampToShortReply(raw, 16), tokensUsed: 50 };
          }
        } catch {}
      }
    }

    if (!allowFallbackText) {
      return { reply: '', tokensUsed: 0 };
    }

    return {
      reply: 'wait hold on, send that pic one more time? it didn’t load right for me lol',
      tokensUsed: 50,
    };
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
    const langName = SUPPORTED_LANGUAGES[language] || 'English';
    const memText = memories.length ? `Saved memories about ${userName}: ${memories.join('; ')}.` : '';
    const recent = history
      .slice(-6)
      .map((m) => `${m.role}: ${m.content}`)
      .join('\n');
    const timingContext =
      nudgeNumber === 1
        ? `${userName} hasn't replied in 5 minutes.`
        : nudgeNumber === 2
          ? `It's been a few hours since you last texted ${userName}.`
          : `It's been a day since you last talked to ${userName}.`;

    const promptText = `${timingContext} Send ONE short, natural human follow-up text in ${langName} (4-11 words). Naturally reference a saved memory or what you were just talking about if relevant—never sound like a bot.\n${memText}\nRecent chat:\n${recent}`;
    const sysInstr = `${persona.systemPrompt}\nReply ONLY in ${langName}. Never say you are a bot or AI. STRICT MAX 11 WORDS.`;

    if (this.isLiveAiEnabled) {
      const geminiClients = [this.client, this.secondaryGeminiClient].filter(
        (c): c is GoogleGenAI => c !== null
      );
      for (const gClient of geminiClients) {
        try {
          const response = await Promise.race([
            gClient.models.generateContent({
              model: this.model,
              contents: [{ role: 'user', parts: [{ text: promptText }] }],
              config: {
                systemInstruction: sysInstr,
                temperature: 0.9,
                maxOutputTokens: 60,
              },
            }),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('Proactive Gemini timeout')), 3500)
            ),
          ]);
          const raw = response.text?.trim();
          if (raw) return this.clampToShortReply(raw, 12);
        } catch {}
      }

      for (const provider of this.compatProviders) {
        try {
          const raw = await this.callOpenAiCompatibleProvider(provider, sysInstr, [], promptText);
          if (raw) return this.clampToShortReply(raw, 12);
        } catch {}
      }
    }

    const fallbacks = memories.length
      ? [`hey, random thought about earlier lol u free?`, `wait u still alive or busy?`]
      : [`hey u disappeared lol everything good?`, `wyd rn?`];
    return fallbacks[nudgeNumber % fallbacks.length];
  }

  async synthesizeRedditStylePhrases(
    existingSample: string,
    gender: 'girl' | 'boy' = 'girl',
    redditSamples: string[] = []
  ): Promise<string[]> {
    const vibeDesc =
      gender === 'girl'
        ? 'a witty, expressive, stubborn young woman texting on Telegram (playful pushback, confident banter, never folding easily)'
        : 'a sharp, confident, stubborn guy texting on Telegram (dry humor, playful teasing, holding his ground)';
    const sampleBlock = redditSamples.length
      ? `\nReal Reddit comments to draw natural cadence from:\n${redditSamples.slice(0, 8).map((s) => `- ${s}`).join('\n')}`
      : '';
    const prompt =
      `Generate 5 short, natural, stubborn & witty texting comebacks or reactions for ${vibeDesc} ` +
      `(4-12 words each, lowercase, no asterisks, no em-dashes, no NSFW). ` +
      `Avoid repeating: ${existingSample}.${sampleBlock}\nReturn ONLY 5 lines, one per line.`;

    const groq = this.compatProviders.find((p) => p.name === 'Groq');
    if (groq) {
      try {
        const raw = await this.callOpenAiCompatibleProvider(groq, 'Return 5 short texting phrases, one per line.', [], prompt);
        return raw.split('\n').map((s) => s.replace(/^[-*\d.)\s]+/, '').trim()).filter((s) => s.length >= 6 && s.length <= 95).slice(0, 5);
      } catch {}
    }
    return [];
  }

  private learnUserTextingStyle(history: ChatMessageRecord[], currentMsg: string): string {
    const userMsgs = [
      ...history.filter((m) => m.role === 'user').slice(-8).map((m) => m.content),
      currentMsg,
    ].filter(Boolean);
    if (userMsgs.length === 0) return '';
    const joined = userMsgs.join(' ');
    const avgWords =
      userMsgs.reduce((acc, s) => acc + s.trim().split(/\s+/).length, 0) / userMsgs.length;
    const usesLower = joined === joined.toLowerCase();
    const usesSlang = /\b(u|ur|rn|ngl|tbh|fr|lol|bro|wyd|idk|af)\b/i.test(joined);
    const usesEmojis = /\p{Extended_Pictographic}/u.test(joined);
    const cues: string[] = [];
    if (avgWords <= 6) cues.push('super short 3-8 word replies');
    if (usesLower) cues.push('mostly lowercase');
    if (usesSlang) cues.push('casual texting slang');
    if (!usesEmojis) cues.push('minimal or zero emojis');
    return cues.length > 0
      ? `\nSelf-learned user texting style: mirror their vibe (${cues.join(', ')}).`
      : '';
  }

  private async callGeminiWithRetry<T>(fn: () => Promise<T>, retries = 1): Promise<T> {
    let lastErr: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await fn();
      } catch (err: unknown) {
        lastErr = err;
        const status = (err as { status?: number })?.status;
        const retryable = status === 503;
        if (!retryable || attempt === retries) break;
        await new Promise((r) => setTimeout(r, 400));
      }
    }
    throw lastErr;
  }

  splitIntoHumanBubbles(text: string): string[] {
    const rawParts = text
      .split(/\s*\|\|\s*|\n+/)
      .map((s) => this.clampToShortReply(s, 14))
      .filter((s) => s.length > 0);
    if (rawParts.length >= 2) {
      return rawParts.slice(0, 3);
    }
    const clamped = this.clampToShortReply(text, 22);
    // Occasionally split two distinct short sentences into 2 natural bubbles
    const sentences = clamped.match(/[^.!?]+[.!?]+/g);
    if (sentences && sentences.length >= 2 && sentences[0].trim().split(' ').length <= 10) {
      return sentences.slice(0, 3).map((s) => s.trim()).filter(Boolean);
    }
    return [clamped];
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

  private pickNonRepeating(options: string[], history: ChatMessageRecord[]): string {
    const recentAssistant = new Set(
      history
        .filter((m) => m.role === 'assistant')
        .slice(-12)
        .map((m) => m.content.trim().toLowerCase())
    );
    const fresh = options.filter((o) => !recentAssistant.has(o.trim().toLowerCase()));
    const pool = fresh.length > 0 ? fresh : options;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  private generateSmartFallbackReply(
    persona: Persona,
    history: ChatMessageRecord[],
    userMessage: string,
    userName: string
  ): string {
    const lower = userMessage.toLowerCase().trim();
    const isFirstTurn = history.length === 0;

    if (/\b(hi|hello|hey|yo|sup|hola|good morning|good evening)\b/.test(lower)) {
      if (isFirstTurn) {
        return `hey ${userName}, just chilling in ${persona.city} rn. what's good?`;
      }
      return this.pickNonRepeating(
        [
          'hey, what you up to?',
          'yo, how is your day going?',
          'heyy, just got on my phone',
          'hey there, surviving the day?',
        ],
        history
      );
    }

    if (/\b(movie|film|cinema|watch)\b/.test(lower)) {
      return `honestly ${persona.favoriteMovie}, still hits every time. you seen it?`;
    }

    if (/\b(song|music|listen|track|playlist)\b/.test(lower)) {
      return `been looping ${persona.favoriteSong} lately. what do you listen to?`;
    }

    if (/\b(food|eat|hungry|dinner|lunch|pizza|taco|ramen)\b/.test(lower)) {
      return `craving ${persona.favoriteFood} rn tbh. what are you eating?`;
    }

    if (/\b(how are you|how r u|wyd|what are you doing|whats up|what's up)\b/.test(lower)) {
      return this.pickNonRepeating(
        [
          `not much, just messing around with ${persona.interests[0].toLowerCase()}. you free rn?`,
          'just laying down scrolling on my phone lol, wbu?',
          'honestly just decompressing rn, what are you getting into?',
        ],
        history
      );
    }

    if (/\b(name|who are you|about you|tell me about)\b/.test(lower)) {
      return `i'm ${persona.name}, ${persona.age}, from ${persona.city}. mostly into ${persona.interests.slice(0, 2).join(' and ').toLowerCase()}.`;
    }

    if (/\b(love|lov eme|llove|miss|cute|pretty|hot|sexy|sex|kiss|bed|horny|naughty|my gf|girlfriend)\b/.test(lower)) {
      return this.pickNonRepeating(
        [
          'no lol why would i? impress me first',
          'lmao i don’t even care like that yet',
          'slow down, you haven’t earned that yet',
          'keep dreaming, impress me first lol',
        ],
        history
      );
    }

    if (/\b(shut up|stupid|idiot|asshole|bitch|whore|slut|hoe|skank|ugly|annoying|trash|useless|fuck off|hate u|hate you|stfu|loser|dumb)\b/i.test(lower)) {
      return this.pickNonRepeating(
        [
          'excuse me? watch how you talk to me.',
          'wow okay. text me when you fix that attitude.',
          'seriously? don’t test me right now.',
          'yeah i’m not doing this with you rn. bye.',
        ],
        history
      );
    }

    if (/\b(wtf|wth|bruh|bro|weird|spam|bot|repeat|same|lag|laggin|lagging)\b/.test(lower)) {
      return this.pickNonRepeating(
        [
          'bro my brain buffered for two seconds lol, say that again',
          'lmao chill im not lagging, im just half asleep',
          'bot?? rude, i literally just blinked lol',
          'okay fair i zoned out for a sec, what were u saying',
        ],
        history
      );
    }

    if (/\b(bored|sad|tired|lonely|stressed|sucked|rough|brutal)\b/.test(lower)) {
      return this.pickNonRepeating(
        [
          'ugh that sounds rough. long day?',
          'damn i feel that. you off work now at least?',
          'yeah those days drain everything out of you.',
          'oof, definitely sounds like you need a break tonight.',
        ],
        history
      );
    }

    if (/^(ok|okay|k|cool|nice|lol|haha|yeah|yep|nah|nope|idk|same)$/i.test(lower)) {
      return this.pickNonRepeating(
        [
          'lol dry much? what are you actually doing rn',
          'haha fair. anyway, survive your day okay?',
          'you sound half asleep lol',
          'alright alright, i see how it is lol',
        ],
        history
      );
    }

    if (lower.endsWith('?')) {
      return this.pickNonRepeating(
        [
          'depends on my mood tbh, probably something spontaneous. what about you?',
          'hmm good question, i usually just go with the vibe in the moment.',
          'honestly hard to pick one, what would you go with?',
        ],
        history
      );
    }

    return this.pickNonRepeating(
      [
        'wait fr? okay that’s actually funny',
        'lmao okay i respect the honesty',
        'not u saying that with a straight face lol',
        'haha fair enough, i’ll allow it',
        'lowkey didn’t expect that from u lol',
        'wait what, explain yourself rn',
      ],
      history
    );
  }
}
