import assert from 'node:assert/strict';
import test from 'node:test';
import { steps } from '../data/story';
import { figures, figuresForStep } from '../data/figures';
import acts from '../data/actProfiles.json';
import correlations from '../data/profileCorrelations.json';
import tables from '../data/figureTables.json';
import { approach, sequences, checks } from '../data/results.json';
import { DEFAULT_REPRO_PARAMS } from './transitions';

test('Each manual checkpoint has its own anchor, and H4 follows the ten confirmed features', () => {
  const ids = steps.map((row) => row.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids[ids.indexOf('author') + 1], 'question');
  assert.deepEqual(ids.slice(ids.indexOf('checks')), [
    'checks',
    'profiles',
    'intent',
    'transitions',
    'score',
    'shuffle',
    'rarity',
    'tone',
    'h5',
    'styles',
    'results',
  ]);
});
test('The reference threshold passes all four adverb tests, a stricter threshold passes two', () => {
  const q = checks.cnt_pos_advb.flat();
  assert.equal(DEFAULT_REPRO_PARAMS.fdrQ, 0.05);
  assert.equal(q.filter((n) => n < 0.05).length, 4);
  assert.equal(q.filter((n) => n < 0.001).length, 2);
});
test('The seven-feature matrix is a reordered subset of the ten-feature matrix', () => {
  const { raw, features, afterFirst } = correlations;
  assert.equal(raw.length, 10);
  const pairs = tables[4].slice(1);
  assert.equal(pairs.length, 21);
  assert.equal(afterFirst.length, 21);
  const idx = [0, 5, 7, 8, 1, 2, 4];
  const keep = new Set(idx.map((i) => features[i]));
  assert.equal(keep.size, 7);
  for (let i = 0; i < 10; i++)
    for (let j = 0; j < 10; j++) {
      assert.equal(raw[i][j], raw[j][i]);
      assert.ok(i === j ? raw[i][j] === null : Math.abs(raw[i][j]!) <= 1);
    }
  for (const [, , , rho] of pairs) assert.ok(idx.some((i) => idx.some((j) => raw[i][j] === Number(rho))));
});
test('The 36 possible pairs of profiles recover Table 10 and distinguish repetitions from changes', () => {
  for (const [i, rows] of sequences.entries()) {
    assert.equal(new Set(rows.map((r) => r.from * 6 + r.to)).size, 36);
    assert.equal(
      rows.reduce((n, r) => n + r.observed, 0),
      [46455, 38961][i],
    );
    const repeat = rows.filter((r) => r.from === r.to);
    assert.equal(
      repeat.reduce((n, r) => n + r.observed, 0),
      [19445, 16363][i],
    );
    assert.deepEqual(
      rows.filter((r) => r.q < 0.05 && r.observed > r.expected),
      repeat,
    );
  }
});
test('Both full speech-act samples match Table 11 and contain all 148 H2 frequencies', () => {
  assert.deepEqual(
    acts.map((d) => [d.turns, d.requests, d.commands, d.mixed, d.dialogs, d.eligible]),
    [
      [43125, 2688, 18693, 220, 5964, 612],
      [37161, 2204, 15899, 176, 5964, 470],
    ],
  );
  for (const row of acts) {
    const keys = Object.keys(row.request) as (keyof typeof row.request)[];
    assert.equal(keys.length, 148);
    assert.deepEqual(keys, Object.keys(row.command));
    const gaps = keys.map((k) => Math.abs(row.request[k] - row.command[k]));
    assert.equal(gaps.filter((g) => g < 0.01).length, 98);
    assert.equal(keys[gaps.indexOf(Math.max(...gaps))], 'cnt_verb_impr_sing');
    assert.ok(row.request.cnt_pos_advb > row.command.cnt_pos_advb);
  }
});
test('The five styles, tied outcomes and cases without approach partition each window', () => {
  for (const row of approach)
    assert.equal(
      Object.values(row).reduce((n, style) => n + style.count, 0),
      row.ref_business.n,
    );
});

test('Pointwise dialogue bootstrap intervals distinguish direction from inclusion of zero', () => {
  for (const [index, row] of acts.entries()) {
    for (const series of [row.requestCI, row.commandCI, row.gapCI]) {
      assert.deepEqual(Object.keys(series), Object.keys(row.request));
      for (const bounds of Object.values(series)) {
        assert.equal(bounds.length, 2);
        assert.ok(bounds.every(Number.isFinite));
        assert.ok(bounds[0] <= bounds[1]);
      }
    }
    const all = Object.values(row.gapCI);
    assert.deepEqual(
      [all.filter(([low]) => low > 0).length, all.filter(([, high]) => high < 0).length],
      [
        [46, 48],
        [41, 46],
      ][index],
    );
    assert.ok(row.gapCI.cnt_pos_advb[1] < 0);
    assert.ok(row.gapCI.cnt_verb_impr[0] > 0);
    assert.deepEqual(
      row.gapCI.cnt_verb_impr_sing.map((v) => Number((v * 100).toFixed(2))),
      [
        [7.88, 8.73],
        [8.04, 8.96],
      ][index],
    );
  }
});

test('The request branches sum to the correct denominators and use expected counts', () => {
  for (const start of [1, 2]) {
    const pairs = tables[5].slice(1).filter((row) => Number(row[0]) === start);
    const requests = pairs.filter((row) => String(row[1]).startsWith('просьба →'));
    assert.equal(pairs.length, 9);
    assert.equal(
      pairs.reduce((n, row) => n + Number(row[2]), 0),
      start === 1 ? 518 : 424,
    );
    assert.equal(
      requests.reduce((n, row) => n + Number(row[2]), 0),
      start === 1 ? 21 : 15,
    );
    const cmd = requests.find((row) => row[1] === 'просьба → команда')!;
    assert.deepEqual(
      [Number(cmd[2]), Number(Number(cmd[3]).toFixed(2)), Number(cmd[4])],
      start === 1 ? [5, 4.91, 1] : [3, 2.4, 1],
    );
  }
});

test('The research panel selects figures by topic within the shared H2/H3 and H4/H5 chapters', () => {
  const ids = steps.map((s) => s.id);
  for (const figure of figures) {
    for (const id of figure.steps.split(' ')) assert.ok(ids.includes(id));
  }
  const numbers = (id: string) => figuresForStep(id).map((figure) => figure.number);
  assert.deepEqual(numbers('length'), [3]);
  for (const id of ['rank-method', 'trend', 'checks']) assert.deepEqual(numbers(id), []);
  assert.deepEqual(numbers('profiles'), [4]);
  assert.deepEqual(numbers('transitions'), [5]);
  assert.deepEqual(numbers('tone'), [6]);
  for (const id of ['h5', 'styles']) assert.deepEqual(numbers(id), [7]);
  assert.equal(figuresForStep('checks', true).length, 7);
});
