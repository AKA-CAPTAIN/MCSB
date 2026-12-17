'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ActivityLog, createMovementTrace, round } = require('../src/activityLog');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mcb-log-'));
}

test('writes JSONL entries', () => {
  const file = path.join(tempDir(), 'activity.log');
  const log = new ActivityLog(file);
  log.write('trace', { pos: { x: 1, y: 2, z: 3 } });
  log.write('session', { event: 'start' });
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
  assert.strictEqual(lines.length, 2);
  const first = JSON.parse(lines[0]);
  assert.strictEqual(first.kind, 'trace');
  assert.deepStrictEqual(first.pos, { x: 1, y: 2, z: 3 });
  assert.ok(first.ts);
});

test('rotates when the file grows past the cap', () => {
  const file = path.join(tempDir(), 'activity.log');
  const log = new ActivityLog(file, 120);
  for (let i = 0; i < 10; i += 1) log.write('trace', { i, padding: 'x'.repeat(30) });
  assert.ok(fs.existsSync(`${file}.1`), 'rotated file should exist');
  assert.ok(fs.statSync(file).size <= 120 + 100);
});

test('tail returns the last lines', () => {
  const file = path.join(tempDir(), 'activity.log');
  const log = new ActivityLog(file);
  for (let i = 0; i < 20; i += 1) log.write('trace', { i });
  const tail = log.tail(5);
  assert.strictEqual(tail.length, 5);
  assert.strictEqual(JSON.parse(tail[4]).i, 19);
});

test('movement trace rounds values and carries extras', () => {
  const bot = {
    entity: {
      position: { x: 1.23456, y: 64, z: -2.5 },
      velocity: { x: 0.1004, y: -0.7849, z: 0 },
      yaw: 1.23456,
      pitch: -0.5,
      onGround: true,
    },
    health: 20,
    food: 18,
  };
  const trace = createMovementTrace(bot, { task: 'wood' });
  assert.deepStrictEqual(trace.pos, { x: 1.23, y: 64, z: -2.5 });
  assert.deepStrictEqual(trace.velocity, { x: 0.1, y: -0.78, z: 0 });
  assert.strictEqual(trace.yaw, 1.23);
  assert.strictEqual(trace.onGround, true);
  assert.strictEqual(trace.task, 'wood');
});

test('movement trace is null without an entity', () => {
  assert.strictEqual(createMovementTrace(null), null);
  assert.strictEqual(createMovementTrace({}), null);
});

test('round leaves non-numbers untouched', () => {
  assert.strictEqual(round('x'), 'x');
  assert.strictEqual(round(1.005, 1), 1);
});
