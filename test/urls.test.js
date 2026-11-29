const test = require('node:test');
const assert = require('node:assert/strict');
const { protocolOf, isSameOrigin, isValidHttpsUrl } = require('../src/main/urls');

test('protocolOf returns the scheme, or an empty string for junk', () => {
  assert.equal(protocolOf('https://acme.thoughtspot.cloud/x'), 'https:');
  assert.equal(protocolOf('file:///tmp/index.html'), 'file:');
  assert.equal(protocolOf('not a url'), '');
  assert.equal(protocolOf(undefined), '');
});

test('isSameOrigin compares origins, not string prefixes', () => {
  const origin = 'https://acme.thoughtspot.cloud';
  assert.equal(isSameOrigin('https://acme.thoughtspot.cloud/callosum/v1/x?y=1', origin), true);
  assert.equal(isSameOrigin('https://acme.thoughtspot.cloud.example.com/', origin), false);
  assert.equal(isSameOrigin('https://acme.thoughtspot.cloud@evil.example/', origin), false);
  assert.equal(isSameOrigin('http://acme.thoughtspot.cloud/', origin), false);
  assert.equal(isSameOrigin('https://acme.thoughtspot.cloud:8443/', origin), false);
});

test('isSameOrigin is false without an origin or with an unparseable URL', () => {
  assert.equal(isSameOrigin('https://acme.thoughtspot.cloud/', null), false);
  assert.equal(isSameOrigin('', 'https://acme.thoughtspot.cloud'), false);
});

test('isValidHttpsUrl accepts only https', () => {
  assert.equal(isValidHttpsUrl('https://acme.thoughtspot.cloud'), true);
  assert.equal(isValidHttpsUrl('http://acme.thoughtspot.cloud'), false);
  assert.equal(isValidHttpsUrl('file:///etc/passwd'), false);
  assert.equal(isValidHttpsUrl('acme.thoughtspot.cloud'), false);
  assert.equal(isValidHttpsUrl(undefined), false);
});
