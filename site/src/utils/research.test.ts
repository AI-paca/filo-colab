import test from 'node:test';
import assert from 'node:assert/strict';

import bio from '../data/bio.json';
import breakdown from '../data/bioBreakdown.json';
import runs from '../data/inference.json';
import examples from '../data/examples.json';
import data from '../data/results.json';
import { CLEAN_GROUPS, H1_DATA, H3_CANDIDATES, H5_DATA } from '../data/researchData';
import { decode, tags } from './viterbi';
import {
  checksFor,
  confirmations,
  computeReproMetrics,
  DEFAULT_REPRO_PARAMS,
  getH2WordPoint,
} from './transitions';

test('Viterbi reproduces both exported token traces and their context boundaries', () => {
  assert.equal(runs.length, 2);
  const [lines, spaces] = runs;
  assert.equal(lines.text.replaceAll('\n', ' '), spaces.text);
  assert.deepEqual(lines.trans, spaces.trans);
  assert.deepEqual(
    runs.map((r) => r.tokens.length),
    [53, 51],
  );
  assert.deepEqual(
    runs.map((r) => r.spans),
    [[[55, 148]], []],
  );

  for (const run of runs) {
    const { tokens, text, spans } = run;
    const { path, links } = decode(run);
    assert.deepEqual(
      path.map((k) => tags[k]),
      tokens.map((t) => t.tag),
    );
    assert.equal(links.length, tokens.length - 1);
    assert.equal(tokens.map((t) => text.slice(t.a, t.b)).join(''), text);
    const decoded: number[][] = [];
    for (const [i, k] of path.entries()) {
      if (i > 0) assert.equal(links[i - 1][k], path[i - 1]);
      if (tags[k] === 'B') decoded.push([tokens[i].a, tokens[i].b]);
      if (tags[k] === 'I') {
        assert.ok(i > 0 && tags[path[i - 1]] !== 'O');
        decoded[decoded.length - 1][1] = tokens[i].b;
      }
    }
    assert.deepEqual(decoded, spans);
  }
});

test('BIO composition accounts for all eligible messages, separately from the review sample', () => {
  const eligible = CLEAN_GROUPS.filter((group) => group.kind === 'keep').reduce(
    (total, g) => total + g.count,
    0,
  );
  assert.deepEqual(bio, { user: 360631, context: 35555, mixed: 77334 });
  assert.equal(eligible, 473520);
  assert.equal(bio.user + bio.context + bio.mixed, eligible);
  assert.equal(H1_DATA.panelDrawn, 300);
  assert.equal(H1_DATA.panelUsable, H1_DATA.panelDrawn - 11);
  assert.equal(H1_DATA.panelUsable, 150 + 138 + 1);
  assert.equal(+((100 * H1_DATA.panelUsable) / H1_DATA.panelDrawn).toFixed(2), H1_DATA.panelQualityPct);
});

test('L(t) examples update only registered counters and span one and two 12-unit windows', () => {
  const keys = new Set(data.features.map((f) => f.key));
  for (const example of [examples.short, examples.long]) {
    for (const token of example) {
      assert.ok(
        token.hits.every((key) => keys.has(key)),
        token.word,
      );
      assert.equal(new Set(token.hits).size, token.hits.length);
    }
  }
  assert.deepEqual(
    examples.short.map((item) => item.hits.length),
    [10, 1, 6, 1, 0, 0, 0, 0],
  );
  const latin = examples.short
    .map((t) => t.word)
    .join('')
    .match(/[A-Za-z]/g);
  assert.equal(latin?.length, 21);
  const width = DEFAULT_REPRO_PARAMS.window;
  assert.deepEqual(
    [examples.short, examples.long].map((row) => Math.ceil(row.length / width)),
    [1, 2],
  );
});

test('Reduction uses all measured models and compares losses before rounding', () => {
  const { curve } = data;
  assert.deepEqual(
    curve.map((point) => point.size),
    [148, 97, 64, 42, 27, 17, 11, 8, 7, 6, 5, 4, 3, 2, 1],
  );
  const peak = curve.reduce((a, b) => (a.acc > b.acc ? a : b));
  const core = curve.find((row) => row.size === 8)!;
  assert.equal(peak.size, 64);
  assert.equal(peak.acc.toFixed(2), '81.02');
  assert.equal(core.acc.toFixed(2), '74.52');
  assert.equal((peak.acc - core.acc).toFixed(2), '6.50');
  const smallest = (margin: number) =>
    Math.min(...curve.filter((r) => peak.acc - r.acc <= margin).map((r) => r.size));
  assert.equal(smallest(DEFAULT_REPRO_PARAMS.tolerancePp), 64);
  assert.equal(smallest(2), 42);
  // At 6.50 the exact loss (6.500489...) still exceeds the tolerance.
  for (const [tolerancePp, pass] of [
    [0.5, false],
    [6.5, false],
    [6.6, true],
  ] as const) {
    assert.equal(computeReproMetrics({ ...DEFAULT_REPRO_PARAMS, tolerancePp }).h1ReductionPass, pass);
  }
});

test('The word limit is the first length where both lists agree at every longer length', () => {
  const { limits } = data;
  assert.equal(limits.length, 672);
  let stable = true;
  let minimum = Infinity;
  for (let j = limits.length - 1; j >= 0; j--) {
    const t = j + 3;
    const [c1, l1, a1, c2, l2, a2] = limits[j];
    assert.equal(c1, 127 - l1 + a1);
    assert.equal(c2, 23 - l2 + a2);
    stable = stable && l1 + a1 + l2 + a2 === 0;
    assert.deepEqual(getH2WordPoint(t), { t, c1, l1, a1, c2, l2, a2, stable });
    if (stable) minimum = t;
  }
  assert.equal(minimum, 161);
  const equal = [127, 0, 0, 23, 0, 0];
  const lost = [126, 1, 0, 23, 0, 0];
  for (let t = 121; t <= 128; t++) assert.deepEqual(limits[t - 3], equal);
  for (const t of [129, 160]) assert.deepEqual(limits[t - 3], lost);
  assert.deepEqual(limits[161 - 3], equal);
});

test('The fixed discovery overlap is followed by two shift and two trend checks', () => {
  const names = H3_CANDIDATES.map((r) => r.f);
  assert.equal(new Set(names).size, 22);
  assert.deepEqual([...names].sort(), Object.keys(data.checks).sort());
  const m = computeReproMetrics(DEFAULT_REPRO_PARAMS);
  const firstOnly = m.h2Start1Count - names.length,
    secondOnly = m.h2Start2Count - names.length;
  assert.deepEqual(
    [firstOnly, names.length, secondOnly, data.features.length - firstOnly - secondOnly - names.length],
    [105, 22, 1, 20],
  );
  for (const [q, expected] of [
    [0.05, [22, 12, 12, 10]],
    [0.01, [21, 8, 8, 7]],
    [0.12, [22, 17, 17, 15]],
  ] as const) {
    let remaining = names;
    const totals = [0, 2, 1, 3].map((k) => {
      remaining = remaining.filter((key) => checksFor(key)[k] < q);
      return remaining.length;
    });
    assert.deepEqual(totals, expected);
    assert.deepEqual(
      remaining,
      confirmations(q).map((r) => r.f),
    );
  }
  const confirmed = confirmations(0.05);
  assert.deepEqual(
    confirmed
      .filter((row) => row.dir === 1)
      .map((r) => r.f)
      .sort(),
    ['cnt_pos_advb', 'cnt_pos_prcl', 'cnt_prcl_neg'],
  );
  assert.deepEqual(
    confirmed
      .filter((row) => row.dir === -1)
      .map((r) => r.f)
      .sort(),
    [
      'b_impr',
      'cnt_noun_gent',
      'cnt_noun_inan',
      'cnt_nouns_all',
      'cnt_verb_2p',
      'cnt_verb_impr',
      'raw_period',
    ],
  );
});

test('H5 keeps the 5,342-message orbit display separate from 920 paired dialogues', () => {
  const { nearest, paired } = data;
  const styles = H5_DATA.styles.map((s) => s.key).sort();
  assert.deepEqual(Object.keys(nearest).sort(), styles);
  assert.deepEqual(Object.keys(paired).sort(), styles);
  assert.equal(
    Object.values(nearest).reduce((a, b) => a + b, 0),
    5342,
  );
  const { n, fixed, matched } = H5_DATA.coverage;
  assert.deepEqual([n, fixed, matched], [5342, 4106, 97]);
  for (const row of Object.values(paired)) {
    assert.equal(row.n, 920);
    assert.ok(Math.abs(row.second_delta_pp - row.first_delta_pp - row.difference_pp) < 1e-12);
    assert.ok(row.ci_low_pp <= 0 && row.ci_high_pp >= 0);
  }
});

import cross from '../data/cross.json';

test('BIO groups reconcile with every agent decision, including uncertain labels', () => {
  const kinds = ['user', 'mixed', 'context'] as const;
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  for (const k of kinds) {
    assert.equal(sum(Object.values(cross.byAgentFlag[k])), bio[k]);
    assert.equal(sum(Object.values(cross.byRole[k])), bio[k]);
  }
  assert.deepEqual(
    (['usable', 'excluded', 'undecided'] as const).map((key) =>
      sum(kinds.map((k) => cross.byAgentFlag[k][key])),
    ),
    [409711, 58099, 5710],
  );
});

test('Figure 14 uses the direct and reverse order of equal-length pairs in each window', () => {
  const styles = ['ref_business', 'ref_fiction', 'ref_spoken', 'ref_journalism', 'ref_science'] as const;
  assert.deepEqual(
    data.approach.map((series) => series.ref_business.n),
    [5342, 3880],
  );
  assert.deepEqual(
    data.approach.map((series) => styles.filter((key) => series[key].q < 0.05).length),
    [4, 0],
  );
  for (const series of data.approach)
    for (const row of Object.values(series)) {
      assert.ok(Math.abs(row.background - (row.count + row.reverse) / (2 * row.n)) < 1e-10);
      assert.equal(row.observed, row.count / row.n);
    }
});

import early from '../data/early-curve.json';
import { chord } from './knee';
test('The historical 141-feature and published 148-feature curves have distinct knees', () => {
  const old = chord(early);
  assert.equal(old.knee.size, 8);
  assert.equal(chord(data.curve).knee.size, 64);
  for (const [i, row] of early.entries()) assert.ok(Math.abs(old.points[i].gap - row.gap) < 0.002);
  assert.deepEqual(
    data.curve.map((p) => p.size),
    [148, 97, 64, 42, 27, 17, 11, 8, 7, 6, 5, 4, 3, 2, 1],
  );
});

test('BIO groups account for the full input, bypass and context intervals', () => {
  assert.equal(breakdown.n, 473520);
  for (const key of ['user', 'mixed', 'context'] as const) {
    const row = breakdown[key];
    assert.equal(row.n, bio[key]);
    assert.equal(
      row.fragments.reduce((a, b) => a + b.n, 0),
      row.n,
    );
    assert.ok(row.bypass <= row.fragments[0].n);
  }
  assert.equal(breakdown.user.bypass, 100754);
  assert.deepEqual(
    breakdown.mixed.fragments.map((d) => d.n),
    [0, 66843, 10491],
  );
  assert.equal(breakdown.context.fragments[1].n, 35555);
});
