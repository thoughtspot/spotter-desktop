const { userData } = require('./helpers/electron-stub');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const config = require('../src/main/config');

const onDisk = () => JSON.parse(fs.readFileSync(config.configPath, 'utf8'));

test('the config file lives in userData', () => {
  assert.equal(config.configPath, path.join(userData, 'spotter-config.json'));
});

test('a missing file reads as an empty config', () => {
  assert.deepEqual(config.read(), {});
});

test('update merges a patch and persists it', () => {
  config.update({ hostUrl: 'https://acme.thoughtspot.cloud' });
  config.update({ loggedIn: true });
  assert.deepEqual(config.read(), { hostUrl: 'https://acme.thoughtspot.cloud', loggedIn: true });
  assert.deepEqual(onDisk(), { hostUrl: 'https://acme.thoughtspot.cloud', loggedIn: true });
});

test('a key patched to undefined is removed, not stored as null', () => {
  config.update({ loggedIn: undefined });
  assert.deepEqual(onDisk(), { hostUrl: 'https://acme.thoughtspot.cloud' });
  assert.equal('loggedIn' in config.read(), false);
});

test('writing leaves no temp file behind', () => {
  config.update({ appearance: 'dark' });
  assert.deepEqual(fs.readdirSync(userData), ['spotter-config.json']);
});
