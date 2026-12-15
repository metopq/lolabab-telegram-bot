const BLOCKED_PATTERNS: RegExp[] = [
  /\b(porn|pornography|xxx|hentai|nsfw|nude|nudes|naked|sexting)\b/i,
  /\b(blowjob|handjob|fuck\s+me|suck\s+my|explicit\s+sex|erotic\s+roleplay)\b/i,
  /\b(underage|minor|child\s+porn|loli|shota)\b/i,
];

export interface SafetyCheckResult {
  allowed: boolean;
  reason?: string;
}

export function checkMessageSafety(text: string): SafetyCheckResult {
  const normalized = text.trim();
  if (!normalized) {
    return { allowed: false, reason: 'Message cannot be empty.' };
  }
  if (normalized.length > 2000) {
    return { allowed: false, reason: 'Message is too long (max 2000 characters).' };
  }
  for (const pattern of BLOCKED_PATTERNS) {
    if (pattern.test(normalized)) {
      return {
        allowed: false,
        reason:
          'This platform supports friendly 18+ social chat only and does not allow sexually explicit or unsafe content.',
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
