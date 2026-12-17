'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { clusterHits, centroid } = require('../src/scan/structures');

const hit = (x, z) => ({ x, y: 64, z, name: 'chest', tags: ['player'] });

test('nearby hits form one cluster', () => {
  const clusters = clusterHits([hit(0, 0), hit(3, 2), hit(20, 20)], 10);
  assert.strictEqual(clusters.length, 2);
  assert.strictEqual(clusters[0].length, 2);
});

test('centroid is the average of members', () => {
  const c = centroid([{ x: 0, y: 0, z: 0 }, { x: 10, y: 10, z: 10 }]);
  assert.deepStrictEqual(c, { x: 5, y: 5, z: 5 });
});

test('single hit cluster keeps its position', () => {
  const c = centroid(clusterHits([hit(7, -3)], 10)[0]);
  assert.strictEqual(c.x, 7);
  assert.strictEqual(c.z, -3);
});
