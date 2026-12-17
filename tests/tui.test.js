'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { parseLanMotd } = require('../src/lan');
const { mergeServers, validateServerInput, mergeDefaults, markRecent } = require('../src/serverStore');

test('parseLanMotd reads motd and port', () => {
  const parsed = parseLanMotd('[MOTD]Zulfiqar world[/MOTD][AD]25570[/AD]');
  assert.deepStrictEqual(parsed, { motd: 'Zulfiqar world', port: 25570 });
});

test('parseLanMotd rejects malformed announcements', () => {
  assert.strictEqual(parseLanMotd('hello'), null);
  assert.strictEqual(parseLanMotd('[MOTD]x[/MOTD]'), null);
  assert.strictEqual(parseLanMotd('[MOTD]x[/MOTD][AD]99999[/AD]'), null);
});

test('mergeServers combines config and saved servers, saved wins', () => {
  const merged = mergeServers(
    { home: { host: '10.0.0.1', port: 25565, auth: 'offline' } },
    { home: { host: '10.0.0.2', port: 25566, auth: 'microsoft' }, lan: { host: '192.168.1.5', port: 25565, auth: 'offline' } },
  );
  const home = merged.find((s) => s.name === 'home');
  assert.strictEqual(home.host, '10.0.0.2');
  assert.strictEqual(home.source, 'both');
  assert.ok(merged.find((s) => s.name === 'lan'));
});

test('mergeServers orders by recent usage', () => {
  const merged = mergeServers({}, { a: {}, b: {}, c: {} }, ['c', 'a']);
  assert.deepStrictEqual(merged.map((s) => s.name), ['c', 'a', 'b']);
});

test('validateServerInput accepts a good server', () => {
  const res = validateServerInput({ name: ' smp ', host: 'play.example.net', port: '25565', auth: 'microsoft', username: 'zulfiqar' });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.server.name, 'smp');
  assert.strictEqual(res.server.port, 25565);
});

test('validateServerInput rejects bad values', () => {
  const res = validateServerInput({ name: '', host: '', port: 'abc', auth: 'magic' });
  assert.strictEqual(res.ok, false);
  assert.ok(res.errors.length >= 4);
});

test('store defaults survive partial files', () => {
  const store = mergeDefaults({ account: { username: 'x' } });
  assert.strictEqual(store.account.username, 'x');
  assert.strictEqual(store.account.auth, 'offline');
  assert.strictEqual(store.profile, 'balanced');
  assert.deepStrictEqual(store.servers, {});
});

test('markRecent dedupes and keeps newest first', () => {
  const store = mergeDefaults({ recent: ['a', 'b'] });
  markRecent(store, 'b');
  assert.deepStrictEqual(store.recent, ['b', 'a']);
});
