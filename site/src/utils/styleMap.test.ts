import test from 'node:test';
import assert from 'node:assert/strict';
import { motionColor, coverage, samples, styles, styleLayout } from './styleMap';
import { approach, nearest } from '../data/results.json';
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

test('Every endpoint and centre fits the same isotropic 2D projection in every layout', () => {
  for (const [w, h] of [
    [320, 215],
    [350, 349],
    [500, 315],
    [760, 390],
  ]) {
    const layout = styleLayout(w, h);
    assert.ok(Math.abs(layout.x(1) - layout.x(0) - (layout.y(0) - layout.y(1))) < 1e-8);
    for (const [i, c] of layout.centers.entries()) {
      assert.equal(c.x, layout.x(centers[i][0]));
      assert.equal(c.y, layout.y(centers[i][1]));
    }
    for (const { dots } of samples)
      for (const { x0, y0, x1, y1 } of dots) {
        for (const x of [x0, x1]) assert.ok(layout.x(x) > 0 && layout.x(x) < w);
        for (const y of [y0, y1]) assert.ok(layout.y(y) > 0 && layout.y(y) < h);
      }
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
