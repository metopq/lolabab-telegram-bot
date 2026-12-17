import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isAtLeast18, checkMessageSafety } from '../utils/safety.js';
import { verifyTelegramInitData } from '../utils/telegramAuth.js';
import { AppDatabase, FREE_STARTER_TOKENS, FREE_MONTHLY_TOKENS, REFERRAL_BONUS_TOKENS } from '../db/database.js';
import { TOKEN_PLANS, getPlanById } from '../billing/plans.js';
import { PERSONAS } from '../personas/catalog.js';
import { AiPersonaService } from '../services/aiService.js';

describe('Safety & Age Verification', () => {
  it('validates 18+ dates of birth accurately', () => {
    const refDate = new Date('2026-12-14T00:00:00Z');
    assert.equal(isAtLeast18('2008-12-14', refDate), true);
    assert.equal(isAtLeast18('2008-12-15', refDate), false);
    assert.equal(isAtLeast18('1995-05-10', refDate), true);
    assert.equal(isAtLeast18('invalid-date', refDate), false);
  });

  it('blocks explicit/unsafe content and allows normal chat', () => {
    assert.equal(checkMessageSafety('Hey, how was your weekend?').allowed, true);
    assert.equal(checkMessageSafety('   ').allowed, false);
    assert.equal(checkMessageSafety('send nudes').allowed, false);
  });
});

describe('Telegram initData HMAC Verification', () => {
  it('verifies valid initData and rejects tampered data', () => {
    const botToken = '123456:ABC-DEF1234ghIkl-zyx57W2v1u123ew11';
    const authDate = Math.floor(Date.now() / 1000);
    const userJson = JSON.stringify({ id: 42, first_name: 'Alex', username: 'alex' });

    const params = new URLSearchParams({
      auth_date: String(authDate),
      user: userJson,
      start_param: 'ref_7',
    });

    const dataCheckString = Array.from(params.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');

    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
    const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
    params.set('hash', hash);

    const verified = verifyTelegramInitData(params.toString(), botToken);
    assert.ok(verified);
    assert.equal(verified.user.id, 42);
    assert.equal(verified.startParam, 'ref_7');

    params.set('user', JSON.stringify({ id: 99, first_name: 'Mallory' }));
    assert.equal(verifyTelegramInitData(params.toString(), botToken), null);
  });
});

describe('AppDatabase', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-persona-test-'));
  const db = new AppDatabase(path.join(tmpDir, 'test.db'));

  after(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('tracks users, age verification, referrals, and quotas', () => {
    const u1 = db.upsertUser(101, 'Alice', 'alice');
    const u2 = db.upsertUser(102, 'Bob', 'bob');
    assert.equal(u1.age_verified, 1);

    const verified = db.verifyUserAge(101, '1999-01-01');
    assert.equal(verified.age_verified, 1);

    assert.equal(db.applyReferral(101, 102), true);
    assert.equal(db.applyReferral(101, 102), false); // duplicate prevented
    assert.equal(db.getReferralCount(101), 1);

    const quota = db.consumeMessageQuota(101, 5);
    assert.equal(quota.allowed, true);
    assert.equal(quota.remaining, 14); // 4 daily left + 10 referral bonus

    db.recordMessage(102, 'maya', 'user', 'Hi Maya!');
    db.recordMessage(102, 'maya', 'assistant', 'Hey Bob!');
    const hist = db.getRecentMessages(102, 'maya', 10);
    assert.equal(hist.length, 2);
    assert.equal(hist[1].content, 'Hey Bob!');

    // Token balance & paid plan crediting (u1 has starter + referral bonus)
    assert.equal(u1.token_balance, FREE_STARTER_TOKENS);
    const remainingTokens = db.deductTokens(101, 500);
    const expectedAfterDeduct = FREE_STARTER_TOKENS + REFERRAL_BONUS_TOKENS - 500;
    assert.equal(remainingTokens, expectedAfterDeduct);

    const starter = getPlanById('starter')!;
    assert.ok(TOKEN_PLANS.length >= 3);
    const pay1 = db.creditTokensFromPayment(101, starter.id, starter.stars, starter.tokens, 'charge_abc');
    assert.equal(pay1.credited, true);
    assert.equal(db.creditTokensFromPayment(101, starter.id, starter.stars, starter.tokens, 'charge_abc').credited, false);
    assert.equal(db.getUser(101)!.token_balance, expectedAfterDeduct + starter.tokens);

    // 20% referral purchase commission when u2 (referred by u1=101) buys a plan
    const u1Before = db.getUser(101)!.token_balance;
    const pay2 = db.creditTokensFromPayment(102, starter.id, starter.stars, starter.tokens, 'charge_def');
    assert.equal(pay2.credited, true);
    assert.equal(pay2.referrerId, 101);
    assert.equal(pay2.referrerBonus, Math.round(starter.tokens * 0.2));
    assert.equal(db.getUser(101)!.token_balance, u1Before + Math.round(starter.tokens * 0.2));

    // Admin adjustTokensByUsername (+ and -)
    const adjPlus = db.adjustTokensByUsername('@alice', 500);
    assert.equal(adjPlus.found, true);
    assert.equal(adjPlus.newBalance, u1Before + Math.round(starter.tokens * 0.2) + 500);
    const adjMinus = db.adjustTokensByUsername('alice', -200);
    assert.equal(adjMinus.newBalance, adjPlus.newBalance - 200);

    // VIP Monthly Pass ($5/mo = 250 Stars, 10,000 tokens + 30d VIP) + 2 girls / 2 boys locked
    assert.equal(db.isUserVip(101), false);
    const vipMonthly = getPlanById('vip_monthly')!;
    db.creditTokensFromPayment(101, vipMonthly.id, vipMonthly.stars, vipMonthly.tokens, 'charge_vip', vipMonthly.vipDays);
    assert.equal(db.isUserVip(101), true);
    assert.equal(PERSONAS.filter((p) => p.gender === 'girl' && p.isVip).length, 2);
    assert.equal(PERSONAS.filter((p) => p.gender === 'boy' && p.isVip).length, 2);

    // Monthly 2,000 token refresh when reset timer expires
    const beforeMonthly = db.getUser(101)!;
    const refreshed = db.refreshMonthlyTokensIfDue(101, beforeMonthly.monthly_reset_at + 1000);
    assert.equal(refreshed.token_balance, beforeMonthly.token_balance + FREE_MONTHLY_TOKENS);

    // Daily streak & proactive 1-hour check-in query
    const daily1 = db.claimDailyReward(101, new Date('2026-12-15T12:00:00Z'));
    assert.equal(daily1.claimed, true);
    assert.equal(daily1.streak, 1);
    assert.equal(daily1.tokensAdded, 50);
    const dailyDup = db.claimDailyReward(101, new Date('2026-12-15T18:00:00Z'));
    assert.equal(dailyDup.claimed, false);

    db.recordMessage(101, 'maya', 'user', 'wish me luck in 5 min');
    const dueNow = db.getUsersDueForProactiveCheckIn(5 * 60 * 1000, 24 * 60 * 60 * 1000, Date.now());
    assert.equal(dueNow.length, 0);
    const due5m = db.getUsersDueForProactiveCheckIn(5 * 60 * 1000, 24 * 60 * 60 * 1000, Date.now() + 6 * 60 * 1000);
    assert.ok(due5m.some((u) => u.telegram_id === 101));
    db.markProactiveSent(101, Date.now() + 6 * 60 * 1000);
    const due10m = db.getUsersDueForProactiveCheckIn(5 * 60 * 1000, 24 * 60 * 60 * 1000, Date.now() + 12 * 60 * 1000);
    assert.equal(due10m.some((u) => u.telegram_id === 101), false); // no 5-min spam!
    const due24h = db.getUsersDueForProactiveCheckIn(5 * 60 * 1000, 24 * 60 * 60 * 1000, Date.now() + 25 * 60 * 60 * 1000);
    assert.ok(due24h.some((u) => u.telegram_id === 101)); // once per day!

    // Memories & Bond points
    const memId = db.addMemory(101, 'maya', 'Prefers to be called "Boss"');
    assert.ok(memId > 0);
    assert.equal(db.addMemory(101, 'maya', 'Prefers to be called "Boss"'), memId); // deduplicated
    assert.equal(db.getMemories(101, 'maya').length, 1);
    assert.equal(db.deleteMemory(101, memId), true);
    assert.equal(db.getMemories(101, 'maya').length, 0);

    assert.equal(db.incrementBond(101, 'maya', 25), 25);
    assert.equal(db.getBondPoints(101, 'maya'), 25);

    // Exact 1k token math, 799 mega pack, 24h daily cooldown, and underflow protection
    assert.equal(FREE_STARTER_TOKENS, 1000);
    assert.equal(FREE_MONTHLY_TOKENS, 1000);
    const mega = getPlanById('mega')!;
    assert.equal(mega.stars, 799);
    assert.equal(mega.originalStars, 1600);

    const u3 = db.upsertUser(103, 'Bob', 'bob');
    assert.equal(u3.token_balance, 1000);
    db.deductTokens(103, 10);
    db.deductTokens(103, 50);
    const u3Mid = db.getUser(103)!;
    assert.equal(u3Mid.token_balance, 940);
    assert.equal(u3Mid.total_tokens_used, 60);
    db.deductTokens(103, 5000);
    const u3Empty = db.getUser(103)!;
    assert.equal(u3Empty.token_balance, 0);
    assert.equal(u3Empty.total_tokens_used, 1000);

    const d1 = db.claimDailyReward(103, new Date('2026-12-16T00:00:00Z'));
    assert.equal(d1.claimed, true);
    const dEarly = db.claimDailyReward(103, new Date('2026-12-16T23:59:00Z'));
    assert.equal(dEarly.claimed, false);
    const dNext = db.claimDailyReward(103, new Date('2026-12-17T00:00:01Z'));
    assert.equal(dNext.claimed, true);
  });
});

describe('AiPersonaService Helpers', () => {
  it('extracts nicknames and personal facts, clamps long replies, and keeps exact token rates', async () => {
    const ai = new AiPersonaService();
    assert.equal(ai.extractMemoryFact('please call me Daddy'), 'Prefers to be called "Daddy"');
    assert.equal(ai.extractMemoryFact('i live in Zurich'), 'i live in Zurich');
    assert.equal(ai.extractMemoryFact('ok'), null);

    const longText =
      'One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty.';
    const clamped = ai.clampToShortReply(longText, 12);
    assert.ok(clamped.split(' ').length <= 12);

    const textRes = await ai.generateReply(PERSONAS[0], [], 'hey wyd', 'Bob');
    assert.equal(textRes.tokensUsed, 40);
    const voiceRes = await ai.generateReplyFromAudio(PERSONAS[0], [], '', 'audio/webm', 'Bob');
    assert.equal(voiceRes.tokensUsed, 50);
  });
});
