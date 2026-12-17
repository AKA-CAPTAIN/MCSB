'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { pickSupportedVersion, isPrivateHost } = require('../src/versionDetect');
const { formatReason, flattenChat } = require('../src/botClient');

test('pickSupportedVersion returns exact matches', () => {
  assert.strictEqual(pickSupportedVersion('1.21.4', ['1.20.1', '1.21.4']), '1.21.4');
});

test('pickSupportedVersion falls back to the same series', () => {
  assert.strictEqual(pickSupportedVersion('1.21.11', ['1.21.4', '1.21.9', '1.20.6']), '1.21.9');
});

test('pickSupportedVersion returns null when nothing fits', () => {
  assert.strictEqual(pickSupportedVersion('1.8.9', ['1.21.4']), null);
  assert.strictEqual(pickSupportedVersion(undefined), null);
});

test('isPrivateHost recognizes LAN ranges', () => {
  assert.ok(isPrivateHost('192.168.3.250'));
  assert.ok(isPrivateHost('127.0.0.1'));
  assert.ok(isPrivateHost('localhost'));
  assert.ok(isPrivateHost('10.1.2.3'));
  assert.ok(isPrivateHost('172.20.0.5'));
  assert.ok(!isPrivateHost('play.example.net'));
  assert.ok(!isPrivateHost('8.8.8.8'));
});

test('formatReason renders chat components instead of [object Object]', () => {
  assert.strictEqual(formatReason('plain text'), 'plain text');
  assert.strictEqual(formatReason({ text: 'Outdated client!' }), 'Outdated client!');
  assert.strictEqual(formatReason({ json: { text: 'You are not whitelisted', extra: [{ text: ' on this server' }] } }), 'You are not whitelisted on this server');
  assert.strictEqual(
    formatReason({ translate: 'multiplayer.disconnect.incompatible', with: ['1.21.4'] }),
    'incompatible client version [multiplayer.disconnect.incompatible] 1.21.4',
  );
  assert.strictEqual(formatReason(null), 'unknown');
});

test('formatReason explains unverified usernames and parses string JSON', () => {
  const text = formatReason({ json: '{"translate":"multiplayer.disconnect.unverified_username"}' });
  assert.ok(text.includes('premium'), text);
  assert.ok(text.includes('unverified_username'), text);
  const plain = formatReason('{"translate":"multiplayer.disconnect.unverified_username"}');
  assert.ok(plain.includes('premium'), plain);
});

test('flattenChat handles nested extras', () => {
  assert.strictEqual(flattenChat({ text: 'a', extra: [{ text: 'b', extra: ['c'] }] }), 'abc');
});

test('flattenChat reads NBT compound components', () => {
  const nbt = {
    type: 'compound',
    value: {
      text: { type: 'string', value: 'This server requires ' },
      extra: {
        type: 'list',
        value: {
          type: 'compound',
          value: [
            { text: { type: 'string', value: 'Fabric Loader' } },
            { '': { type: 'string', value: ' installed on your client!' } },
          ],
        },
      },
    },
  };
  assert.strictEqual(flattenChat(nbt), 'This server requires Fabric Loader installed on your client!');
});
