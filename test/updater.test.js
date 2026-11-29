require('./helpers/electron-stub');
const test = require('node:test');
const assert = require('node:assert/strict');
const { isNewerVersion } = require('../src/main/updater');

test('isNewerVersion compares numerically, part by part', () => {
  assert.equal(isNewerVersion('1.10.0', '1.9.0'), true);
  assert.equal(isNewerVersion('2.0.0', '1.99.99'), true);
  assert.equal(isNewerVersion('1.9.1', '1.9.0'), true);
  assert.equal(isNewerVersion('1.9.0', '1.9.0'), false);
  assert.equal(isNewerVersion('1.8.9', '1.9.0'), false);
});

test('isNewerVersion accepts a leading v and surrounding whitespace', () => {
  assert.equal(isNewerVersion('v1.9.1', '1.9.0'), true);
  assert.equal(isNewerVersion(' v1.9.1\n', 'v1.9.0'), true);
});

test('an unparseable tag is never newer', () => {
  assert.equal(isNewerVersion('nightly', '1.9.0'), false);
  assert.equal(isNewerVersion('1.9', '1.8.0'), false);
  assert.equal(isNewerVersion('2.0.0', 'dev'), false);
  assert.equal(isNewerVersion(undefined, '1.9.0'), false);
});
