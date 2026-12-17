'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { shortestAngle, gaussian, randomBetween, Humanizer } = require('../src/humanizer');

test('shortestAngle wraps across the -PI/PI boundary', () => {
  const d = shortestAngle(Math.PI - 0.1, -Math.PI + 0.1);
  assert.ok(Math.abs(d - 0.2) < 1e-6, `expected ~0.2, got ${d}`);
});

test('shortestAngle returns small deltas unchanged', () => {
  const d = shortestAngle(0.2, 0.5);
  assert.ok(Math.abs(d - 0.3) < 1e-6);
});

test('gaussian stays roughly centred', () => {
  const samples = Array.from({ length: 2000 }, () => gaussian(10, 2));
  const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
  assert.ok(Math.abs(mean - 10) < 0.4, `mean ${mean}`);
});

test('randomBetween respects bounds', () => {
  for (let i = 0; i < 500; i += 1) {
    const v = randomBetween(5, 9);
    assert.ok(v >= 5 && v <= 9);
  }
});

test('reaction time stays within a human-ish floor', () => {
  const h = new Humanizer({ enabled: true }, null);
  for (let i = 0; i < 500; i += 1) {
    const t = h.reactionTime();
    assert.ok(t >= 80 && t <= 800, `reaction ${t}`);
  }
});

test('typo keeps the same characters', () => {
  const h = new Humanizer({ enabled: true, typoChance: 1 }, null);
  const input = 'hello world';
  const out = h.maybeTypo(input);
  assert.strictEqual(out.length, input.length);
  assert.deepStrictEqual([...out].sort(), [...input].sort());
});
