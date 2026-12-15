export interface TokenPlan {
  id: string;
  name: string;
  description: string;
  originalStars: number;
  stars: number;
  discountPercent: number;
  tokens: number;
  badge?: string;
  isPopular?: boolean;
}

/**
 * Token packs priced with 50%–60% OFF Big Sale anchoring and high net margin.
 */
export const TOKEN_PLANS: TokenPlan[] = [
  {
    id: 'starter',
    name: 'Starter Pack',
    description: '50,000 AI tokens (~250+ replies) across all 18+ personas',
    originalStars: 100,
    stars: 50,
    discountPercent: 50,
    tokens: 50_000,
    badge: '50% OFF',
  },
  {
    id: 'pro',
    name: 'Pro Crush Pack',
    description: '150,000 AI tokens (~750+ replies) + Live Voice priority',
    originalStars: 300,
    stars: 150,
    discountPercent: 50,
    tokens: 150_000,
    badge: '🔥 MOST POPULAR • 50% OFF',
    isPopular: true,
  },
  {
    id: 'vip',
    name: 'VIP Big Sale Pack',
    description: '400,000 AI tokens (~2,000+ replies) for daily chat & voice',
    originalStars: 750,
    stars: 349,
    discountPercent: 53,
    tokens: 400_000,
    badge: '⚡ BIG SALE • 53% OFF',
  },
  {
    id: 'mega',
    name: 'Diamond Mega Pack',
    description: '1,000,000 AI tokens (~5,000+ replies) — max value',
    originalStars: 2000,
    stars: 799,
    discountPercent: 60,
    tokens: 1_000_000,
    badge: '👑 60% OFF',
  },
];

export function getPlanById(id: string): TokenPlan | undefined {
  return TOKEN_PLANS.find((p) => p.id === id);
}
