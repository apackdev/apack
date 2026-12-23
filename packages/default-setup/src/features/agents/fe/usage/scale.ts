/**
 * What an axis from nothing up to `highest` is marked at: 0, 2, 4, 6. The steps are round and at most four, and of whole
 * things never less than one.
 */
export function marksTo(highest: number, isWhole = false): number[] {
  const quarter = highest / 4 || 1;
  const unit = 10 ** Math.floor(Math.log10(quarter));
  const round = [1, 2, 5, 10].map((times) => times * unit).find((step) => step >= quarter)!;
  const step = isWhole ? Math.max(1, round) : round;
  return Array.from({ length: Math.max(1, Math.ceil(highest / step)) + 1 }, (_, index) => index * step);
}
