// What the person uses, how often and how lately, as one number for each thing: every use adds one, and it halves every few
// days. So what is used daily stays above what was used all day once.

/** By a thing's key: its number, and when it was last counted */
export type Uses = Readonly<Record<string, readonly [weight: number, at: number]>>;

const HALF_LIFE_MS = 4 * 24 * 60 * 60 * 1000;
/** As many as can still say something about what comes next */
const KEPT = 200;

/** How much a thing has been used, as of now. Zero for one that never was */
export function weightOf(uses: Uses, key: string, now: number): number {
  const [weight, at] = uses[key] ?? [0, now];
  return weight * 2 ** ((at - now) / HALF_LIFE_MS);
}

/** The uses with one more of a thing */
export function withUse(uses: Uses, key: string, now: number): Uses {
  const next = { ...uses, [key]: [weightOf(uses, key, now) + 1, now] as const };
  const keys = Object.keys(next);
  if (keys.length <= KEPT) return next;
  const heaviest = keys.sort((a, b) => weightOf(next, b, now) - weightOf(next, a, now)).slice(0, KEPT);
  return Object.fromEntries(heaviest.map((kept) => [kept, next[kept]!]));
}
