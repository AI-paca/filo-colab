import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeReproMetrics,
  DEFAULT_REPRO_PARAMS,
  getH2WordPoint,
  countAdjacentRepeats,
  permuteKeepFirst,
} from './transitions';
import { coverage } from './styleMap';
import data from '../data/results.json';
import { CLEAN_GROUPS } from '../data/researchData';
import labels from '../data/labels.json';

test('Cleaning balances and model features match the paper', () => {
  for (const [kind, total] of Object.entries({ drop: 151151, keep: 473520, review: 107735 })) {
    assert.equal(
      CLEAN_GROUPS.filter((g) => g.kind === kind).reduce((n, g) => n + g.count, 0),
      total,
    );
  }
  assert.equal(data.features.length, 148);
  assert.equal(new Set(data.features.map((f) => f.key)).size, 148);
  assert.ok(data.features.every((f) => f.key in labels));
  assert.deepEqual(
    ['C', 'D', 'E'].map((k) => data.features.filter((f) => f.group === k).length),
    [112, 29, 7],
  );
});

test('H5 preserves population and matches both measured counts', () => {
  const series = Array.from({ length: 101 }, (_, i) => coverage(i / 100)[5]);
  assert.equal(series[0], 4106);
  assert.equal(series.at(-1), 97);
  assert.ok(series.every((n, i) => i === 0 || n <= series[i - 1]));
});
test('default reproducibility parameters match exact published paper counts', () => {
  const m = computeReproMetrics(DEFAULT_REPRO_PARAMS);
  assert.equal(m.h2Start1Count, 127);
  assert.equal(m.h2Start2Count, 23);
  assert.equal(m.h2WordPoint.t, 161);
  assert.equal(m.h2WordPoint.l1, 0);
  assert.equal(m.h2WordPoint.stable, true);
  assert.equal(m.h3ConfirmedCount, 10);
  assert.equal(m.h3RisingCount, 3);
  assert.equal(m.h3FallingCount, 7);
  assert.equal(m.h1LossPp, 6.5);
  assert.equal(m.h1ReductionPass, false);
  assert.equal(m.h1RiskPassedCount, 0);
  assert.equal(m.h4TostPassStart1, true);
  assert.equal(m.h4TostPassStart2, true);
});

test('tightening FDR q or TOST margin recalculates verdicts dynamically', () => {
  const strict = computeReproMetrics({
    ...DEFAULT_REPRO_PARAMS,
    fdrQ: 0.01,
    tostMarginPp: 8,
    errorLimitPct: 15,
  });
  assert.equal(strict.h2Start1Count, 121);
  assert.equal(strict.h2Start2Count, 14);
  // At q=0.01, b_impr, cnt_verb_impr (q2e=0.045), and cnt_nouns_all (q2r=0.0144) drop out -> 7 confirmed
  assert.equal(strict.h3ConfirmedCount, 7);
  // At margin=8, lo90=-10.45 fails TOST
  assert.equal(strict.h4TostPassStart1, false);
  // All upper bounds exceed 15% even for no_context.
  assert.equal(strict.h1RiskPassedCount, 0);
});

test('H2 word horizon snaps cleanly and tracks lost features', () => {
  const low = getH2WordPoint(3);
  assert.equal(low.c1, 78);
  assert.equal(low.l1, 63);
  assert.equal(low.stable, false);

  const plateau = getH2WordPoint(161);
  assert.equal(plateau.c1, 127);
  assert.equal(plateau.l1, 0);
  assert.equal(plateau.stable, true);
});

test('H4 permutation keeps first turn fixed and computes adjacent repeats accurately', () => {
  const obs = ['Существительные', 'Существительные', 'Существительные', 'Без перевеса', 'Наречия'];
  assert.equal(countAdjacentRepeats(obs), 2);
  let seed = 42;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const shuffled = permuteKeepFirst(obs, rng);
  assert.equal(shuffled[0], 'Существительные');
  assert.equal(shuffled.length, obs.length);
});
