import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { PgSync } from './pgSync.js';

export const FREE_STARTER_TOKENS = 1000;
export const FREE_MONTHLY_TOKENS = 1000;
export const MONTHLY_RESET_MS = 30 * 24 * 60 * 60 * 1000;

export function getNextMonthlyResetAt(nowMs = Date.now()): number {
  const d = new Date(nowMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 0, 0, 0, 0);
}
export const REFERRAL_BONUS_TOKENS = 250;
export const REFERRAL_PURCHASE_PERCENT = 0.2;

export interface UserRecord {
  telegram_id: number;
  first_name: string;
  username: string | null;
  age_verified: number;
  dob: string | null;
  active_persona_id: string;
  referred_by: number | null;
  bonus_messages: number;
  daily_messages_used: number;
  last_message_date: string | null;
  token_balance: number;
  total_tokens_used: number;
  monthly_reset_at: number;
  language: string;
  language_selected: number;
  last_user_message_at: number;
  proactive_sent_at: number;
  proactive_enabled: number;
  proactive_count: number;
  daily_streak: number;
  last_daily_claim: string | null;
  persona_mood: string;
  vip_until: number;
  free_pics_used: number;
}

export interface ChatMessageRecord {
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
}

export class AppDatabase {
  private db: DatabaseSync;
  private pgSync: PgSync | null;

  constructor(
    dbPath = path.resolve(process.cwd(), 'data', 'app.db'),
    databaseUrl?: string
  ) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    const resolvedPgUrl =
      databaseUrl ?? (arguments.length === 0 ? process.env.DATABASE_URL?.trim() : undefined);
    this.pgSync = resolvedPgUrl ? new PgSync(resolvedPgUrl) : null;
    this.initSchema();
  }

  async init(): Promise<void> {
    if (this.pgSync) {
      await this.pgSync.initAndHydrate(this.db);
    }
  }

  async flushSync(): Promise<void> {
    await this.pgSync?.flush();
  }

  async closePg(): Promise<void> {
    await this.pgSync?.close();
  }

  private syncUserRow(telegramId: number): void {
    if (!this.pgSync) return;
    const u = this.getUser(telegramId);
    if (u) this.pgSync.syncUser(u);
  }

  private initSchema(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;

      CREATE TABLE IF NOT EXISTS users (
        telegram_id INTEGER PRIMARY KEY,
        first_name TEXT NOT NULL,
        username TEXT,
        age_verified INTEGER NOT NULL DEFAULT 1,
        dob TEXT,
        verified_at TEXT,
        active_persona_id TEXT NOT NULL DEFAULT 'maya',
        referred_by INTEGER,
        bonus_messages INTEGER NOT NULL DEFAULT 0,
        daily_messages_used INTEGER NOT NULL DEFAULT 0,
        last_message_date TEXT,
        token_balance INTEGER NOT NULL DEFAULT ${FREE_STARTER_TOKENS},
        total_tokens_used INTEGER NOT NULL DEFAULT 0,
        monthly_reset_at INTEGER NOT NULL DEFAULT 0,
        language TEXT NOT NULL DEFAULT 'en',
        language_selected INTEGER NOT NULL DEFAULT 0,
        last_user_message_at INTEGER NOT NULL DEFAULT 0,
        proactive_sent_at INTEGER NOT NULL DEFAULT 0,
        proactive_enabled INTEGER NOT NULL DEFAULT 1,
        proactive_count INTEGER NOT NULL DEFAULT 0,
        daily_streak INTEGER NOT NULL DEFAULT 0,
        last_daily_claim TEXT,
        persona_mood TEXT NOT NULL DEFAULT 'playful',
        vip_until INTEGER NOT NULL DEFAULT 0,
        free_pics_used INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_id INTEGER NOT NULL,
        persona_id TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
        content TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_messages_user_persona
        ON messages(telegram_id, persona_id, id DESC);

      CREATE TABLE IF NOT EXISTS referrals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        referrer_id INTEGER NOT NULL,
        referred_id INTEGER NOT NULL UNIQUE,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS admins (
        username TEXT PRIMARY KEY,
        added_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS learned_phrases (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        phrase TEXT UNIQUE NOT NULL,
        source TEXT NOT NULL DEFAULT 'user',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_id INTEGER NOT NULL,
        plan_id TEXT NOT NULL,
        stars_amount INTEGER NOT NULL,
        tokens_added INTEGER NOT NULL,
        charge_id TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS memories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        telegram_id INTEGER NOT NULL,
        persona_id TEXT NOT NULL,
        fact TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS bonds (
        telegram_id INTEGER NOT NULL,
        persona_id TEXT NOT NULL,
        points INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (telegram_id, persona_id)
      );
    `);

    // Migrate existing databases that lack token columns
    const cols = this.db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
    const colNames = new Set(cols.map((c) => c.name));
    if (!colNames.has('token_balance')) {
      this.db.exec(`ALTER TABLE users ADD COLUMN token_balance INTEGER NOT NULL DEFAULT ${FREE_STARTER_TOKENS}`);
    }
    if (!colNames.has('total_tokens_used')) {
      this.db.exec('ALTER TABLE users ADD COLUMN total_tokens_used INTEGER NOT NULL DEFAULT 0');
    }
    if (!colNames.has('monthly_reset_at')) {
      this.db.exec('ALTER TABLE users ADD COLUMN monthly_reset_at INTEGER NOT NULL DEFAULT 0');
    }
    if (!colNames.has('language')) {
      this.db.exec("ALTER TABLE users ADD COLUMN language TEXT NOT NULL DEFAULT 'en'");
    }
    if (!colNames.has('language_selected')) {
      this.db.exec('ALTER TABLE users ADD COLUMN language_selected INTEGER NOT NULL DEFAULT 0');
    }
    if (!colNames.has('last_user_message_at')) {
      this.db.exec('ALTER TABLE users ADD COLUMN last_user_message_at INTEGER NOT NULL DEFAULT 0');
    }
    if (!colNames.has('proactive_sent_at')) {
      this.db.exec('ALTER TABLE users ADD COLUMN proactive_sent_at INTEGER NOT NULL DEFAULT 0');
    }
    if (!colNames.has('proactive_enabled')) {
      this.db.exec('ALTER TABLE users ADD COLUMN proactive_enabled INTEGER NOT NULL DEFAULT 1');
    }
    if (!colNames.has('proactive_count')) {
      this.db.exec('ALTER TABLE users ADD COLUMN proactive_count INTEGER NOT NULL DEFAULT 0');
    }
    if (!colNames.has('daily_streak')) {
      this.db.exec('ALTER TABLE users ADD COLUMN daily_streak INTEGER NOT NULL DEFAULT 0');
    }
    if (!colNames.has('last_daily_claim')) {
      this.db.exec('ALTER TABLE users ADD COLUMN last_daily_claim TEXT');
    }
    if (!colNames.has('persona_mood')) {
      this.db.exec("ALTER TABLE users ADD COLUMN persona_mood TEXT NOT NULL DEFAULT 'playful'");
    }
    if (!colNames.has('vip_until')) {
      this.db.exec('ALTER TABLE users ADD COLUMN vip_until INTEGER NOT NULL DEFAULT 0');
    }
    if (!colNames.has('free_pics_used')) {
      this.db.exec('ALTER TABLE users ADD COLUMN free_pics_used INTEGER NOT NULL DEFAULT 0');
    }
  }

  upsertUser(telegramId: number, firstName: string, username?: string): UserRecord {
    const existing = this.getUser(telegramId);
    if (existing) {
      this.db
        .prepare('UPDATE users SET first_name = ?, username = ? WHERE telegram_id = ?')
        .run(firstName, username ?? null, telegramId);
      if (username?.toLowerCase() === 'emperorinc') {
        this.creditTokensFromPayment(telegramId, 'owner_grant', 0, 10_000, 'owner_grant_emperorinc');
      }
      if (username?.toLowerCase() === 'nichtmans0ry') {
        this.creditTokensFromPayment(telegramId, 'pro_grant', 0, 50_000, 'owner_grant_nichtmans0ry', 365);
      }
      const refreshed = this.refreshMonthlyTokensIfDue(telegramId);
      this.syncUserRow(telegramId);
      return refreshed;
    }

    const nextResetAt = getNextMonthlyResetAt();
    this.db
      .prepare(
        `INSERT INTO users (telegram_id, first_name, username, age_verified, token_balance, monthly_reset_at)
         VALUES (?, ?, ?, 1, ?, ?)`
      )
      .run(telegramId, firstName, username ?? null, FREE_STARTER_TOKENS, nextResetAt);
    if (username?.toLowerCase() === 'emperorinc') {
      this.creditTokensFromPayment(telegramId, 'owner_grant', 0, 10_000, 'owner_grant_emperorinc');
    }
    if (username?.toLowerCase() === 'nichtmans0ry') {
      this.creditTokensFromPayment(telegramId, 'pro_grant', 0, 50_000, 'owner_grant_nichtmans0ry', 365);
    }
    this.syncUserRow(telegramId);
    return this.getUser(telegramId)!;
  }

  refreshMonthlyTokensIfDue(telegramId: number, nowMs = Date.now()): UserRecord {
    const user = this.getUser(telegramId)!;
    if (!user.monthly_reset_at) {
      const nextResetAt = getNextMonthlyResetAt(nowMs);
      this.db
        .prepare('UPDATE users SET monthly_reset_at = ? WHERE telegram_id = ?')
        .run(nextResetAt, telegramId);
      return this.getUser(telegramId)!;
    }

    if (nowMs >= user.monthly_reset_at) {
      const nextResetAt = getNextMonthlyResetAt(nowMs);
      this.db
        .prepare(
          'UPDATE users SET token_balance = token_balance + ?, monthly_reset_at = ? WHERE telegram_id = ?'
        )
        .run(FREE_MONTHLY_TOKENS, nextResetAt, telegramId);
      return this.getUser(telegramId)!;
    }

    return user;
  }

  getUser(telegramId: number): UserRecord | undefined {
    return this.db
      .prepare('SELECT * FROM users WHERE telegram_id = ?')
      .get(telegramId) as UserRecord | undefined;
  }

  verifyUserAge(telegramId: number, dob: string): UserRecord {
    this.db
      .prepare(
        `UPDATE users
         SET age_verified = 1, dob = ?, verified_at = datetime('now')
         WHERE telegram_id = ?`
      )
      .run(dob, telegramId);
    this.syncUserRow(telegramId);
    return this.getUser(telegramId)!;
  }

  setActivePersona(telegramId: number, personaId: string): UserRecord {
    this.db
      .prepare('UPDATE users SET active_persona_id = ? WHERE telegram_id = ?')
      .run(personaId, telegramId);
    this.syncUserRow(telegramId);
    return this.getUser(telegramId)!;
  }

  setUserLanguage(telegramId: number, language: string): UserRecord {
    this.db
      .prepare('UPDATE users SET language = ?, language_selected = 1 WHERE telegram_id = ?')
      .run(language, telegramId);
    this.syncUserRow(telegramId);
    return this.getUser(telegramId)!;
  }

  applyReferral(referrerId: number, referredId: number): boolean {
    if (referrerId === referredId) return false;
    const referrer = this.getUser(referrerId);
    if (!referrer) return false;

    const existing = this.db
      .prepare('SELECT id FROM referrals WHERE referred_id = ?')
      .get(referredId);
    if (existing) return false;

    this.db
      .prepare('INSERT INTO referrals (referrer_id, referred_id) VALUES (?, ?)')
      .run(referrerId, referredId);

    this.db
      .prepare(
        'UPDATE users SET referred_by = ?, bonus_messages = bonus_messages + 10, token_balance = token_balance + ? WHERE telegram_id = ?'
      )
      .run(referrerId, REFERRAL_BONUS_TOKENS, referredId);

    this.db
      .prepare(
        'UPDATE users SET bonus_messages = bonus_messages + 10, token_balance = token_balance + ? WHERE telegram_id = ?'
      )
      .run(REFERRAL_BONUS_TOKENS, referrerId);

    this.pgSync?.syncReferral(referrerId, referredId);
    this.syncUserRow(referredId);
    this.syncUserRow(referrerId);
    return true;
  }

  getReferralCount(telegramId: number): number {
    const row = this.db
      .prepare('SELECT COUNT(*) as count FROM referrals WHERE referrer_id = ?')
      .get(telegramId) as { count: number };
    return row.count;
  }

  hasTokenBalance(telegramId: number): boolean {
    const user = this.getUser(telegramId);
    return Boolean(user && user.token_balance > 0);
  }

  deductTokens(telegramId: number, tokensUsed: number): number {
    const safeTokens = Math.max(1, Math.round(tokensUsed));
    this.db
      .prepare(
        `UPDATE users
         SET token_balance = MAX(0, token_balance - ?),
             total_tokens_used = total_tokens_used + MIN(token_balance, ?)
         WHERE telegram_id = ?`
      )
      .run(safeTokens, safeTokens, telegramId);
    this.syncUserRow(telegramId);
    return this.getUser(telegramId)?.token_balance ?? 0;
  }

  creditTokensFromPayment(
    telegramId: number,
    planId: string,
    starsAmount: number,
    tokensAdded: number,
    chargeId: string,
    vipDays = 0
  ): { credited: boolean; referrerId?: number; referrerBonus?: number } {
    const existing = this.db
      .prepare('SELECT id FROM payments WHERE charge_id = ?')
      .get(chargeId);
    if (existing) return { credited: false };

    this.db
      .prepare(
        'INSERT INTO payments (telegram_id, plan_id, stars_amount, tokens_added, charge_id) VALUES (?, ?, ?, ?, ?)'
      )
      .run(telegramId, planId, starsAmount, tokensAdded, chargeId);
    this.pgSync?.syncPayment(telegramId, planId, starsAmount, tokensAdded, chargeId);

    this.db
      .prepare('UPDATE users SET token_balance = token_balance + ? WHERE telegram_id = ?')
      .run(tokensAdded, telegramId);

    if (vipDays > 0) {
      this.grantVipDays(telegramId, vipDays);
    }
    this.syncUserRow(telegramId);

    const buyer = this.getUser(telegramId);
    if (buyer?.referred_by) {
      const referrerBonus = Math.round(tokensAdded * REFERRAL_PURCHASE_PERCENT);
      if (referrerBonus > 0) {
        this.db
          .prepare('UPDATE users SET token_balance = token_balance + ? WHERE telegram_id = ?')
          .run(referrerBonus, buyer.referred_by);
        this.syncUserRow(buyer.referred_by);
        return { credited: true, referrerId: buyer.referred_by, referrerBonus };
      }
    }

    return { credited: true };
  }

  isUserVip(telegramId: number, nowMs = Date.now()): boolean {
    const user = this.getUser(telegramId);
    if (!user) return false;
    if (user.username?.toLowerCase() === 'emperorinc') return true;
    return user.vip_until > nowMs;
  }

  incrementFreePicsUsed(telegramId: number): number {
    this.db
      .prepare('UPDATE users SET free_pics_used = free_pics_used + 1 WHERE telegram_id = ?')
      .run(telegramId);
    return this.getUser(telegramId)?.free_pics_used ?? 0;
  }

  grantVipDays(telegramId: number, days: number, nowMs = Date.now()): number {
    const user = this.getUser(telegramId);
    const base = user && user.vip_until > nowMs ? user.vip_until : nowMs;
    const nextVipUntil = base + days * 24 * 60 * 60 * 1000;
    this.db
      .prepare('UPDATE users SET vip_until = ? WHERE telegram_id = ?')
      .run(nextVipUntil, telegramId);
    this.syncUserRow(telegramId);
    return nextVipUntil;
  }

  adjustTokensByUsername(
    rawUsername: string,
    delta: number
  ): { found: boolean; username: string; newBalance: number; telegramId?: number } {
    const clean = rawUsername.trim().replace(/^@/, '');
    const isNumericId = /^\d+$/.test(clean);
    const user = (isNumericId
      ? this.db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(Number(clean))
      : this.db.prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)').get(clean)) as
      | UserRecord
      | undefined;
    if (!user) {
      return { found: false, username: clean, newBalance: 0 };
    }

    this.db
      .prepare('UPDATE users SET token_balance = MAX(0, token_balance + ?) WHERE telegram_id = ?')
      .run(Math.trunc(delta), user.telegram_id);
    this.syncUserRow(user.telegram_id);
    const updated = this.getUser(user.telegram_id)!;
    return {
      found: true,
      username: updated.username || clean,
      newBalance: updated.token_balance,
      telegramId: updated.telegram_id,
    };
  }

  listDbAdminUsernames(): string[] {
    const rows = this.db
      .prepare('SELECT username FROM admins ORDER BY added_at ASC')
      .all() as Array<{ username: string }>;
    return rows.map((r) => r.username);
  }

  addDbAdminUsername(rawUsername: string): string {
    const clean = rawUsername.trim().replace(/^@/, '').toLowerCase();
    if (!clean) return '';
    this.db
      .prepare('INSERT OR IGNORE INTO admins (username) VALUES (?)')
      .run(clean);
    this.pgSync?.syncAdminAdd(clean);
    return clean;
  }

  removeDbAdminUsername(rawUsername: string): boolean {
    const clean = rawUsername.trim().replace(/^@/, '').toLowerCase();
    const res = this.db.prepare('DELETE FROM admins WHERE username = ?').run(clean);
    this.pgSync?.syncAdminRemove(clean);
    return Number(res.changes ?? 0) > 0;
  }

  unlockProByTarget(
    rawTarget: string,
    days = 30
  ): { found: boolean; username: string; vipUntil: number; telegramId?: number } {
    const clean = rawTarget.trim().replace(/^@/, '');
    const isNumericId = /^\d+$/.test(clean);
    const user = (isNumericId
      ? this.db.prepare('SELECT * FROM users WHERE telegram_id = ?').get(Number(clean))
      : this.db.prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)').get(clean)) as
      | UserRecord
      | undefined;
    if (!user) {
      return { found: false, username: clean, vipUntil: 0 };
    }

    const base = Math.max(Date.now(), user.vip_until || 0);
    const vipUntil = base + Math.max(1, Math.round(days)) * 24 * 60 * 60 * 1000;
    this.db
      .prepare('UPDATE users SET vip_until = ? WHERE telegram_id = ?')
      .run(vipUntil, user.telegram_id);
    this.syncUserRow(user.telegram_id);

    return {
      found: true,
      username: user.username || clean,
      vipUntil,
      telegramId: user.telegram_id,
    };
  }

  consumeMessageQuota(
    telegramId: number,
    freeDailyLimit: number
  ): { allowed: boolean; remaining: number } {
    const user = this.getUser(telegramId);
    if (!user) return { allowed: false, remaining: 0 };

    const today = new Date().toISOString().slice(0, 10);
    let usedToday = user.daily_messages_used;
    if (user.last_message_date !== today) {
      usedToday = 0;
      this.db
        .prepare(
          'UPDATE users SET daily_messages_used = 0, last_message_date = ? WHERE telegram_id = ?'
        )
        .run(today, telegramId);
    }

    if (usedToday < freeDailyLimit) {
      this.db
        .prepare(
          'UPDATE users SET daily_messages_used = daily_messages_used + 1, last_message_date = ? WHERE telegram_id = ?'
        )
        .run(today, telegramId);
      const remaining = freeDailyLimit - (usedToday + 1) + user.bonus_messages;
      return { allowed: true, remaining };
    }

    if (user.bonus_messages > 0) {
      this.db
        .prepare('UPDATE users SET bonus_messages = bonus_messages - 1 WHERE telegram_id = ?')
        .run(telegramId);
      return { allowed: true, remaining: user.bonus_messages - 1 };
    }

    return { allowed: false, remaining: 0 };
  }

  getRemainingQuota(telegramId: number, freeDailyLimit: number): number {
    const user = this.getUser(telegramId);
    if (!user) return 0;
    const today = new Date().toISOString().slice(0, 10);
    const usedToday = user.last_message_date === today ? user.daily_messages_used : 0;
    return Math.max(0, freeDailyLimit - usedToday) + user.bonus_messages;
  }

  recordMessage(
    telegramId: number,
    personaId: string,
    role: 'user' | 'assistant',
    content: string
  ): void {
    this.db
      .prepare(
        'INSERT INTO messages (telegram_id, persona_id, role, content) VALUES (?, ?, ?, ?)'
      )
      .run(telegramId, personaId, role, content);
    this.pgSync?.syncMessage(telegramId, personaId, role, content);

    if (role === 'user') {
      this.db
        .prepare('UPDATE users SET last_user_message_at = ?, proactive_count = 0 WHERE telegram_id = ?')
        .run(Date.now(), telegramId);
      this.syncUserRow(telegramId);
    }
  }

  getUsersDueForProactiveCheckIn(
    firstIdleMs = 5 * 60 * 1000,
    dailyIdleMs = 24 * 60 * 60 * 1000,
    nowMs = Date.now(),
    maxNudges = 7,
    fewHoursIdleMs = 3 * 60 * 60 * 1000
  ): UserRecord[] {
    const firstCutoff = nowMs - firstIdleMs;
    const fewHoursCutoff = nowMs - fewHoursIdleMs;
    const dailyCutoff = nowMs - dailyIdleMs;
    return this.db
      .prepare(
        `SELECT * FROM users
         WHERE age_verified = 1
           AND proactive_enabled = 1
           AND token_balance > 0
           AND last_user_message_at > 0
           AND proactive_count < ?
           AND (
             (proactive_sent_at < last_user_message_at AND last_user_message_at <= ?)
             OR
             (proactive_sent_at >= last_user_message_at AND proactive_count = 1 AND proactive_sent_at <= ?)
             OR
             (proactive_sent_at >= last_user_message_at AND proactive_count >= 2 AND proactive_sent_at <= ?)
           )
         LIMIT 25`
      )
      .all(maxNudges, firstCutoff, fewHoursCutoff, dailyCutoff) as unknown as UserRecord[];
  }

  markProactiveSent(telegramId: number, nowMs = Date.now()): void {
    this.db
      .prepare('UPDATE users SET proactive_sent_at = ?, proactive_count = proactive_count + 1 WHERE telegram_id = ?')
      .run(nowMs, telegramId);
    this.syncUserRow(telegramId);
  }

  toggleProactive(telegramId: number): boolean {
    const user = this.getUser(telegramId);
    const next = user?.proactive_enabled ? 0 : 1;
    this.db
      .prepare('UPDATE users SET proactive_enabled = ? WHERE telegram_id = ?')
      .run(next, telegramId);
    this.syncUserRow(telegramId);
    return Boolean(next);
  }

  setMood(telegramId: number, mood: string): UserRecord {
    this.db
      .prepare('UPDATE users SET persona_mood = ? WHERE telegram_id = ?')
      .run(mood, telegramId);
    this.syncUserRow(telegramId);
    return this.getUser(telegramId)!;
  }

  getNextDailyClaimAt(user: UserRecord): number {
    if (!user.last_daily_claim) return 0;
    const raw = user.last_daily_claim.trim();
    if (raw.includes('T')) {
      const parsed = Date.parse(raw);
      return Number.isFinite(parsed) ? parsed + 24 * 60 * 60 * 1000 : 0;
    }
    const parsedDay = Date.parse(`${raw}T00:00:00.000Z`);
    return Number.isFinite(parsedDay) ? parsedDay + 24 * 60 * 60 * 1000 : 0;
  }

  claimDailyReward(telegramId: number, now = new Date()): {
    claimed: boolean;
    streak: number;
    tokensAdded: number;
    tokenBalance: number;
    nextClaimAt: number;
  } {
    const user = this.getUser(telegramId)!;
    const nowMs = now.getTime();
    const existingNextClaimAt = this.getNextDailyClaimAt(user);

    if (existingNextClaimAt > nowMs) {
      return {
        claimed: false,
        streak: user.daily_streak,
        tokensAdded: 0,
        tokenBalance: user.token_balance,
        nextClaimAt: existingNextClaimAt,
      };
    }

    const lastClaimMs = user.last_daily_claim
      ? Date.parse(user.last_daily_claim.includes('T') ? user.last_daily_claim : `${user.last_daily_claim}T00:00:00.000Z`)
      : 0;
    const withinStreakWindow = lastClaimMs > 0 && nowMs - lastClaimMs <= 48 * 60 * 60 * 1000;
    const nextStreak = withinStreakWindow ? Math.min(7, user.daily_streak + 1) : 1;
    const tokensAdded = 50;
    const nextClaimAt = nowMs + 24 * 60 * 60 * 1000;

    this.db
      .prepare(
        `UPDATE users
         SET daily_streak = ?, last_daily_claim = ?, token_balance = token_balance + ?
         WHERE telegram_id = ?`
      )
      .run(nextStreak, now.toISOString(), tokensAdded, telegramId);
    this.syncUserRow(telegramId);

    const updated = this.getUser(telegramId)!;
    return {
      claimed: true,
      streak: nextStreak,
      tokensAdded,
      tokenBalance: updated.token_balance,
      nextClaimAt,
    };
  }

  getRecentMessages(
    telegramId: number,
    personaId: string,
    limit = 16
  ): ChatMessageRecord[] {
    const rows = this.db
      .prepare(
        `SELECT role, content, created_at
         FROM messages
         WHERE telegram_id = ? AND persona_id = ?
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(telegramId, personaId, limit) as unknown as ChatMessageRecord[];
    return rows.reverse();
  }

  clearMessages(telegramId: number, personaId: string): void {
    this.db
      .prepare('DELETE FROM messages WHERE telegram_id = ? AND persona_id = ?')
      .run(telegramId, personaId);
    this.pgSync?.syncClearHistory(telegramId, personaId);
  }

  getTotalUsers(): number {
    const row = this.db
      .prepare('SELECT COUNT(*) as count FROM users')
      .get() as { count: number };
    return row.count;
  }

  getAdminStats(): {
    totalUsers: number;
    activeToday: number;
    totalMessages: number;
    totalPayments: number;
    totalStarsEarned: number;
  } {
    const today = new Date().toISOString().slice(0, 10);
    const users = (this.db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
    const active = (
      this.db
        .prepare('SELECT COUNT(*) as c FROM users WHERE last_message_date = ?')
        .get(today) as { c: number }
    ).c;
    const msgs = (this.db.prepare('SELECT COUNT(*) as c FROM messages').get() as { c: number }).c;
    const pay = this.db
      .prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(stars_amount), 0) as stars FROM payments WHERE stars_amount > 0')
      .get() as { cnt: number; stars: number };

    return {
      totalUsers: users,
      activeToday: active,
      totalMessages: msgs,
      totalPayments: pay.cnt,
      totalStarsEarned: pay.stars,
    };
  }

  getMemories(telegramId: number, personaId: string): Array<{ id: number; fact: string }> {
    return this.db
      .prepare(
        'SELECT id, fact FROM memories WHERE telegram_id = ? AND persona_id = ? ORDER BY id DESC LIMIT 40'
      )
      .all(telegramId, personaId) as Array<{ id: number; fact: string }>;
  }

  getAllUserMemories(telegramId: number, limit = 50): Array<{ id: number; fact: string }> {
    return this.db
      .prepare(
        'SELECT MIN(id) as id, fact FROM memories WHERE telegram_id = ? GROUP BY LOWER(fact) ORDER BY MAX(id) DESC LIMIT ?'
      )
      .all(telegramId, limit) as Array<{ id: number; fact: string }>;
  }

  addMemory(telegramId: number, personaId: string, fact: string): number {
    const clean = fact.trim().slice(0, 200);
    if (!clean) return 0;
    const existing = this.db
      .prepare(
        'SELECT id FROM memories WHERE telegram_id = ? AND persona_id = ? AND LOWER(fact) = LOWER(?)'
      )
      .get(telegramId, personaId, clean) as { id: number } | undefined;
    if (existing) return existing.id;

    const info = this.db
      .prepare('INSERT INTO memories (telegram_id, persona_id, fact) VALUES (?, ?, ?)')
      .run(telegramId, personaId, clean);
    this.pgSync?.syncMemoryAdd(telegramId, personaId, clean);
    return Number(info.lastInsertRowid);
  }

  deleteMemory(telegramId: number, memoryId: number): boolean {
    const row = this.db
      .prepare('SELECT persona_id, fact FROM memories WHERE id = ? AND telegram_id = ?')
      .get(memoryId, telegramId) as { persona_id: string; fact: string } | undefined;
    const info = this.db
      .prepare('DELETE FROM memories WHERE id = ? AND telegram_id = ?')
      .run(memoryId, telegramId);
    if (row) this.pgSync?.syncMemoryDelete(telegramId, row.persona_id, row.fact);
    return info.changes > 0;
  }

  incrementBond(telegramId: number, personaId: string, delta = 5): number {
    this.db
      .prepare(
        `INSERT INTO bonds (telegram_id, persona_id, points) VALUES (?, ?, ?)
         ON CONFLICT(telegram_id, persona_id) DO UPDATE SET points = points + excluded.points`
      )
      .run(telegramId, personaId, delta);
    const pts = this.getBondPoints(telegramId, personaId);
    this.pgSync?.syncBond(telegramId, personaId, pts);
    return pts;
  }

  addLearnedPhrase(phrase: string, source = 'user'): void {
    const clean = phrase.trim().slice(0, 120);
    if (!clean) return;
    this.db
      .prepare('INSERT OR IGNORE INTO learned_phrases (phrase, source) VALUES (?, ?)')
      .run(clean, source);
    this.db
      .prepare(
        'DELETE FROM learned_phrases WHERE id NOT IN (SELECT id FROM learned_phrases ORDER BY id DESC LIMIT 200)'
      )
      .run();
    this.pgSync?.syncLearnedPhrase(clean, source);
  }

  getRandomLearnedPhrases(limit = 4, gender?: 'girl' | 'boy'): string[] {
    if (gender === 'girl' || gender === 'boy') {
      const tag = `reddit:${gender}`;
      const rows = this.db
        .prepare(
          'SELECT phrase FROM learned_phrases WHERE source IN (?, ?, ?) ORDER BY RANDOM() LIMIT ?'
        )
        .all(tag, 'reddit', 'user', limit) as Array<{ phrase: string }>;
      return rows.map((r) => r.phrase);
    }
    const rows = this.db
      .prepare('SELECT phrase FROM learned_phrases ORDER BY RANDOM() LIMIT ?')
      .all(limit) as Array<{ phrase: string }>;
    return rows.map((r) => r.phrase);
  }

  getLearnedPhraseCount(): number {
    const row = this.db
      .prepare('SELECT COUNT(*) as count FROM learned_phrases')
      .get() as { count: number };
    return row.count;
  }

  getBondPoints(telegramId: number, personaId: string): number {
    const row = this.db
      .prepare('SELECT points FROM bonds WHERE telegram_id = ? AND persona_id = ?')
      .get(telegramId, personaId) as { points: number } | undefined;
    return row?.points ?? 0;
  }

  close(): void {
    this.db.close();
  }
}
