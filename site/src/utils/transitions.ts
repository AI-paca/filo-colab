import { H3_CANDIDATES, H4_DATA, H2WordPoint } from '../data/researchData';
import results from '../data/results.json';

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function getH2WordPoint(T: number): H2WordPoint {
  const t = clamp(Math.round(T), 3, 674);
  const [c1, l1, a1, c2, l2, a2] = results.limits[t - 3];
  return { t, c1, l1, a1, c2, l2, a2, stable: t >= 161 };
}

export function checksFor(key: string) {
  return results.checks[key as keyof typeof results.checks].flat();
}

export function confirmations(q: number) {
  return H3_CANDIDATES.filter((row) => checksFor(row.f).every((value) => value < q));
}

export function outsideCount(progress: number, fixed: number, matched: number) {
  return Math.round(fixed + (matched - fixed) * smoothstep(0.23, 0.8, progress));
}

export const fmt = (n: number, digits = 0) =>
  n.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits });

export interface ReproParams {
  M: number;
  N: number;
  window: number;
  permutations: number;
  fdrQ: number; // default 0.05
  wordLimitT: number; // default 161
  errorLimitPct: number; // default 5
  tolerancePp: number; // default 0.5
  tostMarginPp: number; // default 15
}

export const DEFAULT_REPRO_PARAMS: ReproParams = {
  M: 150,
  N: 300,
  window: 12,
  permutations: 9999,
  fdrQ: 0.05,
  wordLimitT: 161,
  errorLimitPct: 5,
  tolerancePp: 0.5,
  tostMarginPp: 15,
};

export interface ReproComputed {
  h1ReductionPass: boolean;
  h1LossPp: number;
  h1RiskPassedCount: number;
  h1RiskTotalCount: number;
  h2Start1Count: number;
  h2Start2Count: number;
  h2WordPoint: H2WordPoint;
  h3ConfirmedCount: number;
  h3RisingCount: number;
  h3FallingCount: number;
  h4TostPassStart1: boolean;
  h4TostPassStart2: boolean;
}

/**
 * Live recalculation of all key verdicts from real dataset thresholds when the user adjusts
 * reproducibility constants (q, T, ERROR_LIMIT, TOLERANCE, TOST margin).
 */
export function computeReproMetrics(params: ReproParams): ReproComputed {
  const peak = Math.max(...results.curve.map((r) => r.acc));
  const loss = peak - results.curve.find((r) => r.size === 8)!.acc;
  const h1LossPp = Number(loss.toFixed(2));
  const h1ReductionPass = loss <= params.tolerancePp;
  const h1RiskPassedCount = Object.values(results.risks)
    .flat()
    .filter((v) => v * 100 < params.errorLimitPct).length;
  const [h2Start1Count, h2Start2Count] = results.thresholds.map(
    (d) => d.all.filter((v) => v < params.fdrQ).length,
  );
  const h2WordPoint = getH2WordPoint(params.wordLimitT);
  const confirmed = confirmations(params.fdrQ);
  const h3RisingCount = confirmed.filter((r) => r.dir === 1).length;
  const h3FallingCount = confirmed.filter((r) => r.dir === -1).length;

  const h4TostPassStart1 =
    H4_DATA.tone.start1.lo90 > -params.tostMarginPp && H4_DATA.tone.start1.hi90 < params.tostMarginPp;
  const h4TostPassStart2 =
    H4_DATA.tone.start2.lo90 > -params.tostMarginPp && H4_DATA.tone.start2.hi90 < params.tostMarginPp;

  return {
    h1ReductionPass,
    h1LossPp,
    h1RiskPassedCount,
    h1RiskTotalCount: Object.values(results.risks).flat().length,
    h2Start1Count,
    h2Start2Count,
    h2WordPoint,
    h3ConfirmedCount: confirmed.length,
    h3RisingCount,
    h3FallingCount,
    h4TostPassStart1,
    h4TostPassStart2,
  };
}

/**
 * Counts adjacent identical profile repeats in a turn sequence.
 */
export function countAdjacentRepeats(chain: string[]): number {
  let count = 0;
  for (let i = 1; i < chain.length; i++) {
    if (chain[i] === chain[i - 1]) count++;
  }
  return count;
}

/**
 * Permutes turns 2..N while keeping turn 1 fixed (exact H4 null model).
 */
export function permuteKeepFirst(chain: string[], rng: () => number = Math.random): string[] {
  if (chain.length <= 2) return [...chain];
  const head = chain[0];
  const tail = chain.slice(1);
  for (let i = tail.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = tail[i];
    tail[i] = tail[j];
    tail[j] = tmp;
  }
  return [head, ...tail];
}
