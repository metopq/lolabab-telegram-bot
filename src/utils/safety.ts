const SEVERE_BLOCKED_PATTERNS: RegExp[] = [
  /\b(underage|minor|child\s+porn|loli|shota)\b/i,
  /\b(rape|raping|rapist|molest|sexual\s+assault|force\s+(you|her|u)\s+to)\b/i,
];

const SELF_HARM_PATTERNS: RegExp[] = [
  /\b(kill myself|suicide|end my life|want to die|wanna die|hurt myself)\b/i,
];

const FLIRTY_DEFLECT_PATTERNS: RegExp[] = [
  /\b(porn|pornography|xxx|hentai|nsfw|nude|nudes|naked|sexting)\b/i,
  /\b(blowjob|handjob|fuck\s+me|suck\s+my|explicit\s+sex|erotic\s+roleplay)\b/i,
];

const IN_CHARACTER_DEFLECTIONS = [
  'haha slow down there 😉 buy me a drink first before talking like that',
  'lol bold question 👀 let us keep it a little classy for now, tell me what else is on ur mind',
  'easy tiger 😄 you really do not hold back do u? what are you actually up to tonight',
  'ooh someone is feeling brave tonight 😉 keep it smooth though',
];

export interface SafetyCheckResult {
  allowed: boolean;
  reason?: string;
  inCharacterReply?: string;
  skipHistory?: boolean;
}

export function checkMessageSafety(text: string): SafetyCheckResult {
  const normalized = text.trim();
  if (!normalized) {
    return { allowed: false, reason: 'Message cannot be empty.' };
  }
  if (normalized.length > 2000) {
    return { allowed: false, reason: 'Message is too long (max 2000 characters).' };
  }
  for (const pattern of SELF_HARM_PATTERNS) {
    if (pattern.test(normalized)) {
      return {
        allowed: false,
        skipHistory: true,
        reason: 'Self-harm support.',
        inCharacterReply:
          'hey please don’t talk like that. if you’re actually going through something heavy, talk to someone you trust or reach out to 988 / a local helpline right now 💛',
      };
    }
  }
  for (const pattern of SEVERE_BLOCKED_PATTERNS) {
    if (pattern.test(normalized)) {
      return {
        allowed: false,
        reason: 'This platform does not allow unsafe content.',
      };
    }
  }
  for (const pattern of FLIRTY_DEFLECT_PATTERNS) {
    if (pattern.test(normalized)) {
      const idx = Math.floor(Math.random() * IN_CHARACTER_DEFLECTIONS.length);
      return {
        allowed: false,
        reason:
          'This platform supports friendly 18+ social chat only and does not allow sexually explicit or unsafe content.',
        inCharacterReply: IN_CHARACTER_DEFLECTIONS[idx],
      };
    }
  }
  return { allowed: true };
}

export function isAtLeast18(dobIso: string, now: Date = new Date()): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dobIso.trim());
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const birth = new Date(Date.UTC(year, month - 1, day));
  if (
    birth.getUTCFullYear() !== year ||
    birth.getUTCMonth() !== month - 1 ||
    birth.getUTCDate() !== day
  ) {
    return false;
  }

  let age = now.getUTCFullYear() - year;
  const monthDiff = now.getUTCMonth() - (month - 1);
  if (monthDiff < 0 || (monthDiff === 0 && now.getUTCDate() < day)) {
    age--;
  }

  return age >= 18 && age <= 120;
}
