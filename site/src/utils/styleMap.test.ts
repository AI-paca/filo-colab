import test from 'node:test';
import assert from 'node:assert/strict';
import {
  motionColor,
  coverage,
  samples,
  styles,
  styleLayout,
  projectedPairs,
  pearsonChi2,
  expectedCount,
  significantStyles,
  fictionGains,
} from './styleMap';
import { approach, nearest, paired } from '../data/results.json';
import { centers, crossing, switchExample } from '../data/styleDistances.json';

test('Coverage uses the union of five length-specific regions, independent of the closest centre', () => {
  assert.deepEqual(coverage(0), [428, 203, 168, 141, 296, 4106]);
  assert.deepEqual(coverage(1), [1619, 643, 1121, 737, 1125, 97]);
  for (const { dots } of samples) {
    for (const d of dots) {
      assert.equal(d.ratio0 > 1, d.mask0 === 0);
      assert.equal(d.ratio1 > 1, d.mask1 === 0);
    }
  }
  assert.ok(samples[0].dots.some((d) => d.mask1 && !(d.mask1 & (1 << d.end))));
});

test('Nearest-centre transitions and maximum gains remain separate for both starts', () => {
  for (const [i, { matrix, switched, dots }] of samples.entries()) {
    const row = approach[i];
    assert.equal(dots.length, row.ref_business.n);
    assert.equal(switched, i === 0 ? 2142 : 1624);
    assert.deepEqual([matrix[0][2], matrix[2][0]], i === 0 ? [208, 127] : [135, 135]);
    for (const [k, [key]] of styles.entries()) {
      if (i === 0)
        assert.equal(
          matrix.reduce((s, r) => s + r[k], 0),
          nearest[key],
        );
      assert.equal(dots.filter((d) => d.gain === k).length, row[key].count);
    }
    assert.equal(dots.filter((d) => d.gain === 5).length, row.no_approach.count);
    assert.equal(dots.filter((d) => d.gain === 6).length, row.tie.count);
    assert.equal(styles.filter(([key]) => row[key].q < 0.05).length, i === 0 ? 4 : 0);
  }
  assert.equal(crossing.nearest[2], 4);
  assert.ok(
    crossing.ref_science[0] - crossing.ref_science[2] >
      crossing.ref_journalism[0] - crossing.ref_journalism[2],
  );
});

test('Fiction gains exceed the reversal background while the last replies remain inside the five regions', () => {
  const i = styles.findIndex(([key]) => key === 'ref_fiction');
  const fiction = approach[0].ref_fiction;
  const pairs = samples[0].dots.filter((d) => d.gain === i);
  assert.equal(pairs.length, fiction.count);
  assert.equal(fiction.count, 796);
  assert.equal(expectedCount(fiction), 710);
  assert.equal(expectedCount(approach[0].ref_business), 980.5);
  assert.deepEqual(fictionGains, pairs);
  assert.equal(coverage(0, fictionGains)[5], 601);
  assert.deepEqual(coverage(1, fictionGains), [59, 138, 398, 49, 152, 0]);
  for (const layout of [0, 1]) {
    const paths = projectedPairs(styleLayout(480, 360, layout), fictionGains);
    assert.equal(paths.length, fiction.count);
    assert.ok(paths.every(({ d }) => d.mask1 !== 0 && d.ratio1 <= 1 && d.gain === i));
  }
  assert.ok(pairs.some((d) => d.end !== i));
  assert.ok(fiction.q < 0.001);
  assert.deepEqual(significantStyles(0.05), [4, 0]);
  assert.deepEqual(significantStyles(0), [0, 0]);
  assert.deepEqual(
    samples.map((s) => s.switchedInside),
    [2085, 1585],
  );
});

test('Nearest-style independence agrees with style_independence.csv for POS13, L1, equal_length', () => {
  assert.ok(Math.abs(pearsonChi2(samples[0].matrix) - 5085.887112242359) < 1e-8);
  assert.equal(
    pearsonChi2([
      [1, 2],
      [2, 4],
    ]),
    0,
  );
});

test('The four-word example uses the same measured positions in the two samples', () => {
  assert.equal(switchExample.words, 4);
  assert.deepEqual(switchExample.nearest, [2, 0, 0]);
  assert.deepEqual(switchExample.map[1], switchExample.map[2]);
  for (const [s, { dots }] of samples.entries()) {
    const [[x0, y0], [x1, y1]] = [switchExample.map[s], switchExample.map[2]];
    assert.ok(
      dots.some((d) => d.x0 === x0 && d.y0 === y0 && d.x1 === x1 && d.y1 === y1 && d.gain === (s ? 5 : 0)),
    );
  }
});

test('The common map separates the centres without crossing or clipping any of the paired endpoints', () => {
  for (const [w, h] of [
    [320, 215],
    [350, 349],
    [500, 315],
    [760, 390],
  ]) {
    const original = styleLayout(w, h);
    const zero = original.plane(0, 0);
    assert.ok(Math.abs(original.plane(1, 0).x - zero.x - (zero.y - original.plane(0, 1).y)) < 1e-8);
    for (const spread of [0, 0.3, 0.7, 1]) {
      const view = styleLayout(w, h, spread);
      for (const [i, c] of view.centers.entries()) {
        const pos = view.project(centers[i][0], centers[i][1], i);
        assert.equal(c.x, pos.x);
        assert.equal(c.y, pos.y);
        for (let j = 0; j < i; j++) {
          const d = Math.hypot(view.centers[j].x - c.x, view.centers[j].y - c.y);
          assert.ok(d > 2 * c.radius);
          if (spread === 1) {
            const a = original.centers[i],
              b = original.centers[j];
            assert.ok(d > Math.hypot(a.x - b.x, a.y - b.y));
          }
        }
      }
      for (const i of [0, 1]) {
        const paths = projectedPairs(view, samples[i].dots);
        assert.equal(paths.length, i ? 3880 : 5342);
        assert.equal(paths.filter((path) => path.length > 0).length, i ? 2505 : 3316);
        for (const { from, to, length, d } of paths) {
          assert.ok(from.x > 0 && from.x < w && from.y > 0 && from.y < h);
          assert.ok(to.x > 0 && to.x < w && to.y > 0 && to.y < h);
          assert.equal(length === 0, d.x0 === d.x1 && d.y0 === d.y1);
        }
      }
    }
  }
});
test('The circle groups by nearest style and uses all five boundaries to place a reply', () => {
  const view = styleLayout(354, 240, 1);
  for (const { x, y } of view.centers) {
    assert.ok(Math.abs(Math.hypot(x - view.cx, y - view.cy) - view.orbit) < 1e-8);
  }
  const angles = view.centers.map((p) => Math.atan2(p.y - view.cy, p.x - view.cx)).sort((a, b) => a - b);
  for (let i = 1; i < angles.length; i++) {
    assert.ok(Math.abs(angles[i] - angles[i - 1] - (2 * Math.PI) / styles.length) < 1e-8);
  }
  for (const reference of [0, 0.5, 1]) {
    const paths = projectedPairs(view, samples[0].dots, reference);
    let outside = 0;
    for (const { d, to } of paths) {
      const c = view.centers[d.end];
      const r = Math.hypot(to.x - c.x, to.y - c.y);
      assert.ok(r > c.radius && r < view.orbit / 1.9);
      const ratio = d.fixed * (1 - reference) + d.ratio1 * reference;
      assert.equal(r > view.limit + 1e-8, ratio > 1);
      if (r > view.limit + 1e-8) outside++;
    }
    assert.equal(outside, coverage(reference)[5]);
  }
});

test('A moving request takes the colours of its actual closest centres with a continuous blend', () => {
  const [a, b, last] = switchExample.nearest;
  assert.equal(motionColor(a, last, 0), styles[a][2]);
  assert.equal(motionColor(a, last, 1), styles[last][2]);
  assert.equal(motionColor(b, last, 0.5), styles[b][2]);
  const frames = Array.from({ length: 11 }, (_, i) => motionColor(a, last, i / 10));
  assert.equal(new Set(frames).size, 11);
  assert.equal(motionColor(a, last, 0.5), motionColor(last, a, 0.5));
});

test('Direct H5 contrasts use the same 920 dialogs, separate from the two full samples', () => {
  for (const [key] of styles) {
    const r = paired[key];
    assert.equal(r.n, 920);
    assert.ok(Math.abs(r.difference_pp - (r.second_delta_pp - r.first_delta_pp)) < 1e-12);
    assert.ok(r.ci_low_pp < 0 && r.ci_high_pp > 0);
    const [a, b] = approach.map((sample) => {
      const x = sample[key];
      assert.equal(x.background, (x.count + x.reverse) / (2 * x.n));
      return 100 * (x.observed - x.background);
    });
    assert.notEqual((b - a).toFixed(2), r.difference_pp.toFixed(2));
    assert.ok([a, b, r.ci_low_pp, r.ci_high_pp].every((x) => Math.abs(x) <= 3));
  }
});
