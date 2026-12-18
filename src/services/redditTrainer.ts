import type { AppDatabase } from '../db/database.js';
import type { AiPersonaService } from './aiService.js';

const INITIAL_REDDIT_STYLE_PHRASES = [
  'wait hold on explain yourself rn',
  'not u saying that with a straight face lol',
  'lowkey respect the audacity tbh',
  'bro my brain just buffered for two seconds',
  'okayy i see what u did there',
  'ngl that caught me off guard',
  'why is that actually kinda funny though',
  'you’ve got way too much confidence lol',
  'wait fr or are u messing with me',
  'say less, i’m listening',
];

export function extractLearnableUserPhrase(text: string): string | null {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean || clean.startsWith('/')) return null;
  if (/https?:\/\/|@/i.test(clean)) return null;
  const words = clean.split(' ');
  if (words.length < 3 || words.length > 10) return null;
  if (/\b(bitch|whore|slut|fuck|kill|suicide|nude|sex|porn)\b/i.test(clean)) return null;
  return clean.toLowerCase();
}

export class RedditStyleTrainer {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private db: AppDatabase,
    private ai: AiPersonaService
  ) {}

  seedDefaults(): void {
    if (this.db.getRandomLearnedPhrases(1).length === 0) {
      for (const phrase of INITIAL_REDDIT_STYLE_PHRASES) {
        this.db.addLearnedPhrase(phrase, 'reddit');
      }
    }
  }

  learnFromUserMessage(text: string): void {
    const phrase = extractLearnableUserPhrase(text);
    if (phrase) {
      this.db.addLearnedPhrase(phrase, 'user');
    }
  }

  start(): void {
    this.seedDefaults();
    if (this.timer) return;
    // Refresh fresh Reddit-style casual texting phrases every 6 hours
    this.timer = setInterval(() => {
      void this.refreshFromAi();
    }, 6 * 60 * 60 * 1000);
    console.log('[SelfTrain] Reddit & user-chat self-learning trainer started.');
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async refreshFromAi(): Promise<void> {
    try {
      const existing = this.db.getRandomLearnedPhrases(6).join(' | ');
      const phrases = await this.ai.synthesizeRedditStylePhrases(existing);
      for (const p of phrases) {
        this.db.addLearnedPhrase(p, 'reddit');
      }
    } catch (err) {
      console.warn('[SelfTrain] Refresh skipped:', err);
    }
  }
}
