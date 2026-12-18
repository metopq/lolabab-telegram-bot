import { Pool } from 'pg';
import type { DatabaseSync } from 'node:sqlite';
import type { UserRecord } from './database.js';

export class PgSync {
  private pool: Pool;
  private queue: Promise<void> = Promise.resolve();

  constructor(databaseUrl: string) {
    this.pool = new Pool({
      connectionString: databaseUrl,
      ssl: { rejectUnauthorized: false },
      max: 5,
    });
  }

  private enqueue(task: () => Promise<void>): void {
    this.queue = this.queue
      .then(task)
      .catch((err) => {
        console.error('[PG] Sync error:', err);
      });
  }

  async flush(): Promise<void> {
    await this.queue;
  }

  async close(): Promise<void> {
    await this.flush();
    await this.pool.end();
  }

  async initAndHydrate(sqlite: DatabaseSync): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        telegram_id BIGINT PRIMARY KEY,
        first_name TEXT NOT NULL,
        username TEXT,
        age_verified INTEGER NOT NULL DEFAULT 0,
        dob TEXT,
        active_persona_id TEXT NOT NULL DEFAULT 'maya',
        referred_by BIGINT,
        bonus_messages INTEGER NOT NULL DEFAULT 0,
        daily_messages_used INTEGER NOT NULL DEFAULT 0,
        last_message_date TEXT,
        token_balance INTEGER NOT NULL DEFAULT 1000,
        total_tokens_used INTEGER NOT NULL DEFAULT 0,
        monthly_reset_at BIGINT NOT NULL DEFAULT 0,
        language TEXT NOT NULL DEFAULT 'en',
        language_selected INTEGER NOT NULL DEFAULT 0,
        proactive_sent_at BIGINT NOT NULL DEFAULT 0,
        proactive_enabled INTEGER NOT NULL DEFAULT 1,
        proactive_count INTEGER NOT NULL DEFAULT 0,
        daily_streak INTEGER NOT NULL DEFAULT 0,
        last_daily_claim TEXT,
        persona_mood TEXT NOT NULL DEFAULT 'playful',
        vip_until BIGINT NOT NULL DEFAULT 0,
        free_pics_used INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id SERIAL PRIMARY KEY,
        telegram_id BIGINT NOT NULL,
        persona_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS referrals (
        id SERIAL PRIMARY KEY,
        referrer_id BIGINT NOT NULL,
        referred_id BIGINT NOT NULL UNIQUE,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS payments (
        id SERIAL PRIMARY KEY,
        telegram_id BIGINT NOT NULL,
        plan_id TEXT NOT NULL,
        stars_amount INTEGER NOT NULL,
        tokens_added INTEGER NOT NULL,
        charge_id TEXT UNIQUE,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS memories (
        id SERIAL PRIMARY KEY,
        telegram_id BIGINT NOT NULL,
        persona_id TEXT NOT NULL,
        fact TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(telegram_id, persona_id, fact)
      );

      CREATE TABLE IF NOT EXISTS bonds (
        telegram_id BIGINT NOT NULL,
        persona_id TEXT NOT NULL,
        points INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (telegram_id, persona_id)
      );

      CREATE TABLE IF NOT EXISTS admins (
        username TEXT PRIMARY KEY,
        added_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS learned_phrases (
        id SERIAL PRIMARY KEY,
        phrase TEXT UNIQUE NOT NULL,
        source TEXT NOT NULL DEFAULT 'user',
        created_at TEXT NOT NULL
      );
    `);

    const usersRes = await this.pool.query('SELECT * FROM users');
    const insertUser = sqlite.prepare(`
      INSERT OR REPLACE INTO users (
        telegram_id, first_name, username, age_verified, dob, active_persona_id,
        referred_by, bonus_messages, daily_messages_used, last_message_date,
        token_balance, total_tokens_used, monthly_reset_at, language,
        language_selected, proactive_sent_at, proactive_enabled, proactive_count,
        daily_streak, last_daily_claim, persona_mood, vip_until, free_pics_used, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of usersRes.rows) {
      insertUser.run(
        Number(r.telegram_id),
        r.first_name,
        r.username,
        Number(r.age_verified),
        r.dob,
        r.active_persona_id,
        r.referred_by !== null ? Number(r.referred_by) : null,
        Number(r.bonus_messages),
        Number(r.daily_messages_used),
        r.last_message_date,
        Number(r.token_balance),
        Number(r.total_tokens_used),
        Number(r.monthly_reset_at),
        r.language,
        Number(r.language_selected),
        Number(r.proactive_sent_at),
        Number(r.proactive_enabled),
        Number(r.proactive_count),
        Number(r.daily_streak),
        r.last_daily_claim,
        r.persona_mood,
        Number(r.vip_until),
        Number(r.free_pics_used),
        r.created_at
      );
    }

    const msgRes = await this.pool.query('SELECT * FROM messages ORDER BY id ASC');
    const insertMsg = sqlite.prepare(
      'INSERT INTO messages (telegram_id, persona_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)'
    );
    sqlite.exec('DELETE FROM messages');
    for (const m of msgRes.rows) {
      insertMsg.run(Number(m.telegram_id), m.persona_id, m.role, m.content, m.created_at);
    }

    const refRes = await this.pool.query('SELECT * FROM referrals');
    const insertRef = sqlite.prepare(
      'INSERT OR IGNORE INTO referrals (referrer_id, referred_id, created_at) VALUES (?, ?, ?)'
    );
    for (const rf of refRes.rows) {
      insertRef.run(Number(rf.referrer_id), Number(rf.referred_id), rf.created_at);
    }

    const payRes = await this.pool.query('SELECT * FROM payments');
    const insertPay = sqlite.prepare(
      'INSERT OR IGNORE INTO payments (telegram_id, plan_id, stars_amount, tokens_added, charge_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const p of payRes.rows) {
      insertPay.run(
        Number(p.telegram_id),
        p.plan_id,
        Number(p.stars_amount),
        Number(p.tokens_added),
        p.charge_id,
        p.created_at
      );
    }

    const memRes = await this.pool.query('SELECT * FROM memories ORDER BY id ASC');
    const insertMem = sqlite.prepare(
      'INSERT OR IGNORE INTO memories (telegram_id, persona_id, fact, created_at) VALUES (?, ?, ?, ?)'
    );
    for (const mm of memRes.rows) {
      insertMem.run(Number(mm.telegram_id), mm.persona_id, mm.fact, mm.created_at);
    }

    const bondRes = await this.pool.query('SELECT * FROM bonds');
    const insertBond = sqlite.prepare(
      'INSERT OR REPLACE INTO bonds (telegram_id, persona_id, points) VALUES (?, ?, ?)'
    );
    for (const b of bondRes.rows) {
      insertBond.run(Number(b.telegram_id), b.persona_id, Number(b.points));
    }

    const adminRes = await this.pool.query('SELECT * FROM admins');
    const insertAdmin = sqlite.prepare(
      'INSERT OR IGNORE INTO admins (username, added_at) VALUES (?, ?)'
    );
    for (const a of adminRes.rows) {
      insertAdmin.run(a.username, a.added_at);
    }

    const phraseRes = await this.pool.query(
      'SELECT * FROM learned_phrases ORDER BY id DESC LIMIT 80'
    );
    const insertPhrase = sqlite.prepare(
      'INSERT OR IGNORE INTO learned_phrases (phrase, source, created_at) VALUES (?, ?, ?)'
    );
    for (const lp of phraseRes.rows) {
      insertPhrase.run(lp.phrase, lp.source, lp.created_at);
    }

    console.log(`[PG] Hydrated ${usersRes.rows.length} users from Neon Postgres.`);
  }

  syncUser(u: UserRecord): void {
    this.enqueue(async () => {
      await this.pool.query(
        `INSERT INTO users (
          telegram_id, first_name, username, age_verified, dob, active_persona_id,
          referred_by, bonus_messages, daily_messages_used, last_message_date,
          token_balance, total_tokens_used, monthly_reset_at, language,
          language_selected, proactive_sent_at, proactive_enabled, proactive_count,
          daily_streak, last_daily_claim, persona_mood, vip_until, free_pics_used, created_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, $8, $9, $10,
          $11, $12, $13, $14,
          $15, $16, $17, $18,
          $19, $20, $21, $22, $23, $24
        )
        ON CONFLICT (telegram_id) DO UPDATE SET
          first_name = EXCLUDED.first_name,
          username = EXCLUDED.username,
          age_verified = EXCLUDED.age_verified,
          dob = EXCLUDED.dob,
          active_persona_id = EXCLUDED.active_persona_id,
          referred_by = EXCLUDED.referred_by,
          bonus_messages = EXCLUDED.bonus_messages,
          daily_messages_used = EXCLUDED.daily_messages_used,
          last_message_date = EXCLUDED.last_message_date,
          token_balance = EXCLUDED.token_balance,
          total_tokens_used = EXCLUDED.total_tokens_used,
          monthly_reset_at = EXCLUDED.monthly_reset_at,
          language = EXCLUDED.language,
          language_selected = EXCLUDED.language_selected,
          proactive_sent_at = EXCLUDED.proactive_sent_at,
          proactive_enabled = EXCLUDED.proactive_enabled,
          proactive_count = EXCLUDED.proactive_count,
          daily_streak = EXCLUDED.daily_streak,
          last_daily_claim = EXCLUDED.last_daily_claim,
          persona_mood = EXCLUDED.persona_mood,
          vip_until = EXCLUDED.vip_until,
          free_pics_used = EXCLUDED.free_pics_used`,
        [
          u.telegram_id,
          u.first_name,
          u.username,
          u.age_verified,
          u.dob,
          u.active_persona_id,
          u.referred_by,
          u.bonus_messages,
          u.daily_messages_used,
          u.last_message_date,
          u.token_balance,
          u.total_tokens_used,
          u.monthly_reset_at,
          u.language,
          u.language_selected,
          u.proactive_sent_at,
          u.proactive_enabled,
          u.proactive_count,
          u.daily_streak,
          u.last_daily_claim,
          u.persona_mood,
          u.vip_until,
          u.free_pics_used,
          (u as unknown as { created_at?: string }).created_at || new Date().toISOString(),
        ]
      );
    });
  }

  syncMessage(telegramId: number, personaId: string, role: string, content: string): void {
    this.enqueue(async () => {
      await this.pool.query(
        'INSERT INTO messages (telegram_id, persona_id, role, content, created_at) VALUES ($1, $2, $3, $4, $5)',
        [telegramId, personaId, role, content, new Date().toISOString()]
      );
    });
  }

  syncClearHistory(telegramId: number, personaId: string): void {
    this.enqueue(async () => {
      await this.pool.query(
        'DELETE FROM messages WHERE telegram_id = $1 AND persona_id = $2',
        [telegramId, personaId]
      );
    });
  }

  syncReferral(referrerId: number, referredId: number): void {
    this.enqueue(async () => {
      await this.pool.query(
        'INSERT INTO referrals (referrer_id, referred_id, created_at) VALUES ($1, $2, $3) ON CONFLICT (referred_id) DO NOTHING',
        [referrerId, referredId, new Date().toISOString()]
      );
    });
  }

  syncPayment(
    telegramId: number,
    planId: string,
    starsAmount: number,
    tokensAdded: number,
    chargeId: string
  ): void {
    this.enqueue(async () => {
      await this.pool.query(
        'INSERT INTO payments (telegram_id, plan_id, stars_amount, tokens_added, charge_id, created_at) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (charge_id) DO NOTHING',
        [telegramId, planId, starsAmount, tokensAdded, chargeId, new Date().toISOString()]
      );
    });
  }

  syncMemoryAdd(telegramId: number, personaId: string, fact: string): void {
    this.enqueue(async () => {
      await this.pool.query(
        'INSERT INTO memories (telegram_id, persona_id, fact, created_at) VALUES ($1, $2, $3, $4) ON CONFLICT (telegram_id, persona_id, fact) DO NOTHING',
        [telegramId, personaId, fact, new Date().toISOString()]
      );
    });
  }

  syncMemoryDelete(telegramId: number, personaId: string, fact: string): void {
    this.enqueue(async () => {
      await this.pool.query(
        'DELETE FROM memories WHERE telegram_id = $1 AND persona_id = $2 AND fact = $3',
        [telegramId, personaId, fact]
      );
    });
  }

  syncBond(telegramId: number, personaId: string, points: number): void {
    this.enqueue(async () => {
      await this.pool.query(
        'INSERT INTO bonds (telegram_id, persona_id, points) VALUES ($1, $2, $3) ON CONFLICT (telegram_id, persona_id) DO UPDATE SET points = EXCLUDED.points',
        [telegramId, personaId, points]
      );
    });
  }

  syncAdminAdd(username: string): void {
    this.enqueue(async () => {
      await this.pool.query(
        'INSERT INTO admins (username, added_at) VALUES ($1, $2) ON CONFLICT (username) DO NOTHING',
        [username, new Date().toISOString()]
      );
    });
  }

  syncAdminRemove(username: string): void {
    this.enqueue(async () => {
      await this.pool.query('DELETE FROM admins WHERE username = $1', [username]);
    });
  }

  syncLearnedPhrase(phrase: string, source: string): void {
    this.enqueue(async () => {
      await this.pool.query(
        'INSERT INTO learned_phrases (phrase, source, created_at) VALUES ($1, $2, $3) ON CONFLICT (phrase) DO NOTHING',
        [phrase, source, new Date().toISOString()]
      );
    });
  }
}
