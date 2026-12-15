import { GoogleGenAI } from '@google/genai';
import { Mp3Encoder } from '@breezystack/lamejs';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import type { PersonaGender } from '../personas/catalog.js';

const GEMINI_PERSONA_VOICES: Record<string, string> = {
  sora: 'Aoede',
  elena: 'Kore',
  maya: 'Leda',
  mateo: 'Orus',
  liam: 'Puck',
  kai: 'Charon',
};

const GEMINI_LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  ru: 'Russian',
  es: 'Spanish',
  hi: 'Hindi',
  de: 'German',
  ch: 'Swiss German',
  ar: 'Arabic',
};

const NEURAL_VOICES: Record<string, { girl: string[]; boy: string[] }> = {
  en: {
    girl: ['en-US-AriaNeural', 'en-US-JennyNeural', 'en-GB-SoniaNeural'],
    boy: ['en-US-GuyNeural', 'en-GB-RyanNeural', 'en-US-ChristopherNeural'],
  },
  ru: {
    girl: ['ru-RU-SvetlanaNeural', 'ru-RU-DariyaNeural'],
    boy: ['ru-RU-DmitryNeural', 'en-US-GuyNeural'],
  },
  es: {
    girl: ['es-ES-ElviraNeural', 'es-MX-DaliaNeural'],
    boy: ['es-ES-AlvaroNeural', 'es-MX-JorgeNeural'],
  },
  hi: {
    girl: ['hi-IN-SwaraNeural', 'en-US-AriaNeural'],
    boy: ['hi-IN-MadhurNeural', 'en-US-GuyNeural'],
  },
  de: {
    girl: ['de-DE-KatjaNeural', 'de-DE-AmalaNeural'],
    boy: ['de-DE-ConradNeural', 'de-DE-KillianNeural'],
  },
  ch: {
    girl: ['de-CH-LeniNeural', 'de-DE-KatjaNeural'],
    boy: ['de-CH-JanNeural', 'de-DE-ConradNeural'],
  },
  ar: {
    girl: ['ar-SA-ZariyahNeural', 'ar-EG-SalmaNeural'],
    boy: ['ar-SA-HamedNeural', 'ar-EG-ShakirNeural'],
  },
};

export type VoiceStyle = 'sultry' | 'warm' | 'playful';

function pcmBase64ToMp3(base64Pcm: string, sampleRate = 24000): Buffer {
  const pcmBuf = Buffer.from(base64Pcm, 'base64');
  const sampleCount = Math.floor(pcmBuf.length / 2);
  const samples = new Int16Array(
    pcmBuf.buffer,
    pcmBuf.byteOffset,
    sampleCount
  );

  const encoder = new Mp3Encoder(1, sampleRate, 96);
  const chunks: Uint8Array[] = [];
  const blockSize = 1152;
  for (let i = 0; i < samples.length; i += blockSize) {
    const slice = samples.subarray(i, i + blockSize);
    const mp3buf = encoder.encodeBuffer(slice);
    if (mp3buf.length > 0) chunks.push(mp3buf);
  }
  const flushBuf = encoder.flush();
  if (flushBuf.length > 0) chunks.push(flushBuf);

  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
}

function parseSampleRate(mimeType?: string): number {
  const match = mimeType?.match(/rate=(\d+)/i);
  const parsed = match ? Number(match[1]) : 24000;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 24000;
}

export class NeuralTtsService {
  private cache = new Map<string, Buffer>();
  private readonly maxCacheEntries = 80;
  private geminiClient: GoogleGenAI | null;
  private readonly geminiTtsModel = 'gemini-2.5-flash-preview-tts';

  constructor(apiKey = process.env.GEMINI_API_KEY) {
    const trimmed = apiKey?.trim();
    this.geminiClient =
      trimmed && trimmed !== 'your_gemini_api_key_here'
        ? new GoogleGenAI({ apiKey: trimmed })
        : null;
  }

  private cleanForSpeech(text: string): string {
    const stripped = text
      .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, '')
      .replace(/[*_`~]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 600);
    return stripped || 'Hey!';
  }

  private async tryGeminiVoice(
    text: string,
    gender: PersonaGender,
    language: string,
    style: VoiceStyle,
    personaId?: string
  ): Promise<Buffer> {
    if (!this.geminiClient) {
      throw new Error('Gemini TTS unavailable without GEMINI_API_KEY.');
    }

    const voiceName =
      (personaId && GEMINI_PERSONA_VOICES[personaId]) ||
      (gender === 'girl' ? 'Aoede' : 'Orus');
    const langName = GEMINI_LANGUAGE_NAMES[language] || 'English';
    const genderLabel = gender === 'girl' ? 'young woman' : 'young man';
    const toneHint =
      style === 'sultry'
        ? 'warm, close, relaxed, natural conversational voice with subtle intimacy'
        : style === 'playful'
          ? 'bright, teasing, smiling, natural conversational voice'
          : 'genuine, caring, relaxed human voice';

    const prompt = `Speak in ${langName} like a real ${genderLabel} sending a casual voice note to someone they like (${toneHint}, natural breathing and human pacing, not robotic): "${text}"`;

    const response = await this.geminiClient.models.generateContent({
      model: this.geminiTtsModel,
      contents: prompt,
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    });

    const parts = response.candidates?.[0]?.content?.parts ?? [];
    const audioPart = parts.find((p) => p.inlineData?.data);
    const inline = audioPart?.inlineData;
    if (!inline?.data) {
      throw new Error('Gemini TTS returned no audio payload.');
    }

    const sampleRate = parseSampleRate(inline.mimeType);
    const mp3 = pcmBase64ToMp3(inline.data, sampleRate);
    if (mp3.length === 0) {
      throw new Error('Gemini TTS MP3 encoding produced empty buffer.');
    }
    return mp3;
  }

  private async tryEdgeVoice(
    voiceName: string,
    text: string,
    style: VoiceStyle
  ): Promise<Buffer> {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);

    const pitch =
      style === 'sultry' ? '-3Hz' : style === 'playful' ? '+4Hz' : '+0Hz';
    const rate =
      style === 'sultry' ? '-6%' : style === 'playful' ? '+4%' : '-2%';

    const { audioStream } = tts.toStream(text, { pitch, rate });
    const chunks: Buffer[] = [];
    for await (const chunk of audioStream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const buf = Buffer.concat(chunks);
    if (buf.length === 0) throw new Error(`Empty audio from ${voiceName}`);
    return buf;
  }

  async synthesizeMp3(
    text: string,
    gender: PersonaGender,
    language = 'en',
    style: VoiceStyle = 'sultry',
    personaId?: string,
    fastMode = false
  ): Promise<Buffer> {
    const cleanText = this.cleanForSpeech(text);
    const cacheKey = `${personaId || 'default'}:${language}:${gender}:${style}:${cleanText}`;
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    const saveCache = (buf: Buffer): Buffer => {
      if (this.cache.size >= this.maxCacheEntries) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey) this.cache.delete(oldestKey);
      }
      this.cache.set(cacheKey, buf);
      return buf;
    };

    if (this.geminiClient && !fastMode) {
      try {
        const mp3 = await Promise.race([
          this.tryGeminiVoice(cleanText, gender, language, style, personaId),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Gemini TTS timeout')), 5500)
          ),
        ]);
        return saveCache(mp3);
      } catch (err) {
        console.warn('[TTS] Gemini neural voice failed, falling back to Edge TTS:', err);
      }
    }

    const langVoices = NEURAL_VOICES[language] ?? NEURAL_VOICES.en;
    const pool = [
      ...(gender === 'girl' ? langVoices.girl : langVoices.boy),
      gender === 'girl' ? 'en-US-AriaNeural' : 'en-US-GuyNeural',
    ];
    const uniquePool = Array.from(new Set(pool));

    let lastErr: unknown;
    for (const voiceName of uniquePool) {
      try {
        const buf = await this.tryEdgeVoice(voiceName, cleanText, style);
        return saveCache(buf);
      } catch (err) {
        lastErr = err;
        console.warn(`[TTS] Voice ${voiceName} failed, trying fallback...`);
      }
    }
    throw lastErr ?? new Error('All neural voices failed.');
  }
}
