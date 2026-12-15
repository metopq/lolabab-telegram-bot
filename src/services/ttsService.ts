import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import type { PersonaGender } from '../personas/catalog.js';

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

export class NeuralTtsService {
  private cleanForSpeech(text: string): string {
    const stripped = text
      .replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, '')
      .replace(/[*_`~]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 600);
    return stripped || 'Hey!';
  }

  private async tryVoice(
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
    style: VoiceStyle = 'sultry'
  ): Promise<Buffer> {
    const langVoices = NEURAL_VOICES[language] ?? NEURAL_VOICES.en;
    const pool = [
      ...(gender === 'girl' ? langVoices.girl : langVoices.boy),
      gender === 'girl' ? 'en-US-AriaNeural' : 'en-US-GuyNeural',
    ];
    const uniquePool = Array.from(new Set(pool));
    const cleanText = this.cleanForSpeech(text);

    let lastErr: unknown;
    for (const voiceName of uniquePool) {
      try {
        return await this.tryVoice(voiceName, cleanText, style);
      } catch (err) {
        lastErr = err;
        console.warn(`[TTS] Voice ${voiceName} failed, trying fallback...`);
      }
    }
    throw lastErr ?? new Error('All neural voices failed.');
  }
}
