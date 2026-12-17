'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { validateConfig } = require('../src/configCheck');
const { mergeWithDefaults } = require('../src/state');
const { mergeChunkSample } = require('../src/scan/terrain');

test('valid config produces no warnings', () => {
  const warnings = validateConfig({
    server: { host: 'localhost', port: 25565, auth: 'offline', username: 'bot' },
    threat: { weights: { health: 1 }, fleeThreshold: 5, engageThreshold: 2 },
    scan: { step: 4, radius: 16 },
    performance: { maxMapEntries: 50000 },
  });
  assert.deepStrictEqual(warnings, []);
});

test('bad config values are reported', () => {
  const warnings = validateConfig({
    server: { host: '', port: 99999, auth: 'magic', username: '' },
    threat: { weights: { health: -1 }, fleeThreshold: 1, engageThreshold: 2 },
    scan: { step: 0 },
  });
  assert.ok(warnings.length >= 5, JSON.stringify(warnings));
  assert.ok(warnings.some((w) => w.includes('port')));
  assert.ok(warnings.some((w) => w.includes('auth')));
  assert.ok(warnings.some((w) => w.includes('fleeThreshold')));
});

test('mergeWithDefaults fills missing nested stats', () => {
  const merged = mergeWithDefaults({ stats: { mobsKilled: 3 } });
  assert.strictEqual(merged.stats.mobsKilled, 3);
  assert.strictEqual(merged.stats.deaths, 0);
  assert.deepStrictEqual(merged.stats.oresFound, {});
  assert.deepStrictEqual(merged.bases, []);
});

test('mergeChunkSample aggregates multiple samples per chunk', () => {
  const a = mergeChunkSample(undefined, { surface: 70, ores: 2 });
  const b = mergeChunkSample(a, { surface: 64, ores: 1 });
  const c = mergeChunkSample(b, { surface: 75, ores: 0 });
  assert.strictEqual(c.samples, 3);
  assert.strictEqual(c.surface, 64);
  assert.strictEqual(c.maxSurface, 75);
  assert.strictEqual(c.ores, 3);
});

test('mergeChunkSample tolerates empty columns', () => {
  const a = mergeChunkSample(undefined, { surface: null, ores: 0 });
  assert.strictEqual(a.surface, null);
  const b = mergeChunkSample(a, { surface: 60, ores: 1 });
  assert.strictEqual(b.surface, 60);
});
