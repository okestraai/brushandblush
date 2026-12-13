/**
 * Split `total` cents across `weights` proportionally, in whole cents, by largest remainder (G-31): the parts
 * always add up to exactly `total`, and ties go to the earlier weight.
 */
export function allocateCents(total: number, weights: number[]): number[] {
  const sum = weights.reduce((n, w) => n + w, 0);
  if (total <= 0 || sum <= 0) return weights.map(() => 0);
  const capped = Math.min(total, sum);
  const raw = weights.map((w) => (capped * w) / sum);
  const parts = raw.map(Math.floor);
  let left = capped - parts.reduce((n, p) => n + p, 0);
  const order = raw.map((r, i) => ({ i, rem: r - Math.floor(r) })).sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    parts[i] += 1;
    left -= 1;
  }
  return parts;
}
