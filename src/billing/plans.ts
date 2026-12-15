export interface TokenPlan {
  id: string;
  name: string;
  description: string;
  originalStars: number;
  stars: number;
  discountPercent: number;
  tokens: number;
  vipDays?: number;
  badge?: string;
  isPopular?: boolean;
}

/**
 * Anchored pricing: $5/mo VIP Pass (250 Stars, anchored at $10 / 500 Stars) + token top-ups.
 */
export const TOKEN_PLANS: TokenPlan[] = [
  {
    id: 'vip_monthly',
    name: 'VIP Monthly Pass ($5/mo)',
    description: '10,000 tokens + 30 days Live Voice & all 4 locked VIP Girls/Boys (was $10)',
    originalStars: 500,
    stars: 250,
    discountPercent: 50,
    tokens: 10_000,
    vipDays: 30,
    badge: '🔥 $5 SALE (WAS $10) • MOST POPULAR',
    isPopular: true,
  },
  {
    id: 'starter',
    name: 'Starter Pack',
    description: '50,000 AI tokens across unlocked personas',
    originalStars: 100,
    stars: 50,
    discountPercent: 50,
    tokens: 50_000,
    badge: '50% OFF',
  },
  {
    id: 'pro',
    name: 'Pro Crush Pack',
    description: '150,000 AI tokens + 30 days VIP Voice & all models',
    originalStars: 600,
    stars: 300,
    discountPercent: 50,
    tokens: 150_000,
    vipDays: 30,
    badge: '⚡ 50% OFF + VIP',
  },
  {
    id: 'mega',
    name: 'Diamond Mega Pack',
    description: '1,000,000 AI tokens + 90 days VIP — max value',
    originalStars: 2000,
    stars: 799,
    discountPercent: 60,
    tokens: 1_000_000,
    vipDays: 90,
    badge: '👑 60% OFF + 90d VIP',
  },
];

export function getPlanById(id: string): TokenPlan | undefined {
  return TOKEN_PLANS.find((p) => p.id === id);
}
