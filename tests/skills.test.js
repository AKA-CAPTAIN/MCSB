'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { weaponScore, armorScore, decide } = require('../src/threat');
const { gapDecision } = require('../src/movement');
const { parseCommand, resolveAlias } = require('../src/commands');
const { keepFor } = require('../src/automation');
const { median } = require('../src/performance');

test('weaponScore ranks netherite above wood', () => {
  assert.ok(weaponScore([{ name: 'netherite_sword' }]) > weaponScore([{ name: 'wooden_sword' }]));
  assert.strictEqual(weaponScore([]), 0);
});

test('armorScore counts distinct pieces', () => {
  const items = [
    { name: 'iron_helmet' }, { name: 'iron_chestplate' },
    { name: 'iron_helmet' }, { name: 'diamond_boots' },
  ];
  assert.strictEqual(armorScore(items), 3);
});

test('decide flees on high threat and engages on low', () => {
  const cfg = { fleeThreshold: 4.5, engageThreshold: 2 };
  assert.strictEqual(decide({ score: 9, distance: 2 }, cfg), 'flee');
  assert.strictEqual(decide({ score: 3, distance: 5 }, cfg), 'kite');
  assert.strictEqual(decide({ score: 1, distance: 4 }, cfg), 'engage');
});

test('gapDecision jumps over a gap with ground beyond', () => {
  assert.strictEqual(gapDecision({ aheadGround: false, aheadHeadBlocked: false, beyondGround: true }), 'jump');
});

test('gapDecision stops at a wall', () => {
  assert.strictEqual(gapDecision({ aheadGround: true, aheadHeadBlocked: true, beyondGround: true }), 'stop');
});

test('gapDecision does nothing on flat ground', () => {
  assert.strictEqual(gapDecision({ aheadGround: true, aheadHeadBlocked: false, beyondGround: true }), 'none');
});

test('parseCommand extracts name and args', () => {
  assert.deepStrictEqual(parseCommand('!follow Ahmed', '!'), { name: 'follow', args: ['Ahmed'], raw: 'follow Ahmed' });
  assert.strictEqual(parseCommand('hello', '!'), null);
  assert.strictEqual(parseCommand('!', '!'), null);
});

test('whisper commands work without a prefix', () => {
  assert.deepStrictEqual(parseCommand('status', '!', true), { name: 'status', args: [], raw: 'status' });
  assert.strictEqual(parseCommand('status', '!', false), null);
  const withPrefix = parseCommand('!goto 10 64 -3', '!', true);
  assert.deepStrictEqual(withPrefix.args, ['10', '64', '-3']);
});

test('applyProfile light lowers scan cost', () => {
  const { applyProfile } = require('../src/configCheck');
  const cfg = { scan: { radius: 24, intervalMs: 30000 }, automation: {}, performance: { lagThresholdMs: 80 } };
  applyProfile(cfg, 'light');
  assert.ok(cfg.scan.radius <= 12);
  assert.ok(cfg.scan.intervalMs >= 60000);
  applyProfile(cfg, 'aggressive');
  assert.ok(cfg.scan.radius >= 32);
});

test('short command aliases resolve to full names', () => {
  assert.strictEqual(resolveAlias('s'), 'status');
  assert.strictEqual(resolveAlias('g'), 'guard');
  assert.strictEqual(resolveAlias('c'), 'come');
  assert.strictEqual(resolveAlias('?'), 'help');
  assert.strictEqual(resolveAlias('bases'), 'bases');
  assert.strictEqual(resolveAlias('zz'), 'zz');
});

test('keepFor keeps tools and drops junk', () => {
  assert.ok(keepFor('diamond_sword') >= 1);
  assert.ok(keepFor('torch') >= 1);
  assert.strictEqual(keepFor('gravel'), 0);
});

test('median handles even and odd samples', () => {
  assert.strictEqual(median([3, 1, 2]), 2);
  assert.strictEqual(median([4, 1, 3, 2]), 3);
  assert.strictEqual(median([]), 0);
});
