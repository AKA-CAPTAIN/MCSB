'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { StateStore } = require('../src/state');

function tempFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcb-'));
  return path.join(dir, 'state.json');
}

test('records chunks and persists them', () => {
  const file = tempFile();
  const s = new StateStore(file);
  s.recordChunk(1, -2, { surface: 70 });
  s.save();

  const reloaded = new StateStore(file);
  assert.ok(reloaded.data.map['1,-2']);
  assert.strictEqual(reloaded.data.map['1,-2'].surface, 70);
});

test('dedupes bases within the radius', () => {
  const s = new StateStore(tempFile());
  const a = s.recordBase({ x: 100, y: 64, z: 100, dimension: 'overworld', confidence: 0.6, dedupeRadius: 48 });
  const b = s.recordBase({ x: 110, y: 64, z: 110, dimension: 'overworld', confidence: 0.8, dedupeRadius: 48 });
  assert.strictEqual(a.id, b.id);
  assert.strictEqual(s.data.bases.length, 1);
  assert.strictEqual(b.visits, 2);
  assert.strictEqual(b.confidence, 0.8);
});

test('keeps far bases separate', () => {
  const s = new StateStore(tempFile());
  s.recordBase({ x: 0, y: 64, z: 0, dimension: 'overworld', dedupeRadius: 48 });
  s.recordBase({ x: 500, y: 64, z: 0, dimension: 'overworld', dedupeRadius: 48 });
  assert.strictEqual(s.data.bases.length, 2);
});

test('corrupt file falls back to defaults', () => {
  const file = tempFile();
  fs.writeFileSync(file, '{not json');
  const s = new StateStore(file);
  assert.strictEqual(s.data.bases.length, 0);
});
