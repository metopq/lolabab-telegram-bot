import type { AppDatabase } from '../db/database.js';
import type { AiPersonaService } from './aiService.js';

const INITIAL_GIRL_PHRASES = [
  'wait hold on explain yourself rn',
  'not u saying that with a straight face lol',
  'okayy i see what u did there',
  'why is that actually kinda funny though',
  'you’ve got way too much confidence lol',
  'nice try, still not convinced tbh',
];

const INITIAL_BOY_PHRASES = [
  'lowkey respect the audacity tbh',
  'bro my brain just buffered for two seconds',
  'ngl that caught me off guard',
  'wait fr or are u messing with me',
  'say less, i’m listening',
  'bold claim, now back it up lol',
];

const GENDER_SUBREDDITS: Record<'girl' | 'boy', string[]> = {
  girl: ['AskWomen', 'CasualConversation'],
  boy: ['AskMen', 'malelivingspace', 'CasualConversation'],
};

export function extractLearnableUserPhrase(text: string): string | null {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean || clean.startsWith('/')) return null;
  if (/https?:\/\/|@/i.test(clean)) return null;
  const words = clean.split(' ');
  if (words.length < 3 || words.length > 10) return null;
  if (/\b(bitch|whore|slut|fuck|kill|suicide|nude|sex|porn)\b/i.test(clean)) return null;
  return clean.toLowerCase();
}

async function fetchRedditComments(subreddits: string[]): Promise<string[]> {
  const samples: string[] = [];
  for (const sub of subreddits) {
    try {
      const url = `https://arctic-shift.photon-reddit.com/api/comments/search?subreddit=${encodeURIComponent(sub)}&limit=20&sort=desc`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'LolababPersonaTrainer/1.0' },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as { data?: Array<{ author?: string; body?: string }> };
      for (const c of json.data || []) {
        if (!c || c.author === 'AutoModerator' || c.author === '[deleted]') continue;
        const body = (c.body || '').replace(/\s+/g, ' ').trim();
        if (!body || body === '[deleted]' || body === '[removed]') continue;
        if (/your post or comment has been removed|i am a bot|https?:\/\//i.test(body)) continue;
        if (body.length < 25 || body.length > 260) continue;
        if (/\b(fuck|bitch|whore|slut|kill|suicide|nude|sex|porn)\b/i.test(body)) continue;
        samples.push(body);
        if (samples.length >= 10) return samples;
      }
    } catch {
      // Skip transient network failures per subreddit
    }
  }
  return samples;
}

export class RedditStyleTrainer {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private db: AppDatabase,
    private ai: AiPersonaService
  ) {}

  seedDefaults(): void {
    if (this.db.getRandomLearnedPhrases(1, 'girl').length === 0) {
      for (const phrase of INITIAL_GIRL_PHRASES) {
        this.db.addLearnedPhrase(phrase, 'reddit:girl');
      }
    }
    if (this.db.getRandomLearnedPhrases(1, 'boy').length === 0) {
      for (const phrase of INITIAL_BOY_PHRASES) {
        this.db.addLearnedPhrase(phrase, 'reddit:boy');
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
    // Run daily self-training from real Reddit conversations (plus once 15s after Render boot)
    setTimeout(() => {
      void this.refreshFromAi();
    }, 15_000).unref();
    this.timer = setInterval(() => {
      void this.refreshFromAi();
    }, 24 * 60 * 60 * 1000);
    console.log('[SelfTrain] Daily Reddit girl/boy self-learning trainer started on server.');
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async refreshForGender(gender: 'girl' | 'boy'): Promise<number> {
    const existing = this.db.getRandomLearnedPhrases(6, gender).join(' | ');
    const redditSamples = await fetchRedditComments(GENDER_SUBREDDITS[gender]);
    const phrases = await this.ai.synthesizeRedditStylePhrases(existing, gender, redditSamples);
    let added = 0;
    for (const p of phrases) {
      this.db.addLearnedPhrase(p, `reddit:${gender}`);
      added++;
    }
    console.log(
      `[SelfTrain] Refreshed ${gender} model from ${redditSamples.length} Reddit samples -> +${added} phrases.`
    );
    return added;
  }

  async refreshFromAi(): Promise<void> {
    try {
      await this.refreshForGender('girl');
      await this.refreshForGender('boy');
    } catch (err) {
      console.warn('[SelfTrain] Refresh skipped:', err);
    }
  }
}
