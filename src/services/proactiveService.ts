import type { Bot } from 'grammy';
import type { AppDatabase } from '../db/database.js';
import { getPersonaById, PERSONAS } from '../personas/catalog.js';
import type { AiPersonaService } from './aiService.js';

export class ProactiveCheckInService {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private bot: Bot,
    private db: AppDatabase,
    private ai: AiPersonaService,
    private firstIdleMs = 5 * 60 * 1000,
    private dailyIdleMs = 24 * 60 * 60 * 1000
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.runTick();
    }, 60 * 1000);
    console.log('[Proactive] 5-min then daily check-in scheduler started.');
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async runTick(): Promise<void> {
    const dueUsers = this.db.getUsersDueForProactiveCheckIn(this.firstIdleMs, this.dailyIdleMs);
    for (const user of dueUsers) {
      try {
        const persona = getPersonaById(user.active_persona_id) ?? PERSONAS[0];
        const history = this.db.getRecentMessages(user.telegram_id, persona.id, 6);
        const memories = this.db.getMemories(user.telegram_id, persona.id).map((m) => m.fact);

        const text = await this.ai.generateProactiveCheckIn(
          persona,
          history,
          memories,
          user.first_name,
          user.language || 'en',
          (user.proactive_count ?? 0) + 1
        );

        await this.bot.api.sendMessage(user.telegram_id, text);
        this.db.markProactiveSent(user.telegram_id);
        this.db.recordMessage(user.telegram_id, persona.id, 'assistant', text);
      } catch (err) {
        console.error(`[Proactive] Failed to send check-in to ${user.telegram_id}:`, err);
        this.db.markProactiveSent(user.telegram_id);
      }
    }
  }
}
