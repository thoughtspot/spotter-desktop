const test = require('node:test');
const assert = require('node:assert/strict');
const { CSP_HEADERS, withoutHeaders, withoutWildcardFrameAncestors } = require('../src/main/headers');

test('withoutHeaders removes the named headers whatever their case', () => {
  const input = {
    'X-Frame-Options': ['DENY'],
    'content-security-policy': ["default-src 'self'"],
    'Content-Security-Policy-Report-Only': ['x'],
    'Set-Cookie': ['a=b'],
  };
  assert.deepEqual(withoutHeaders(input, CSP_HEADERS), { 'Set-Cookie': ['a=b'] });
});

test('withoutHeaders leaves its input untouched', () => {
  const input = { 'X-Frame-Options': ['DENY'] };
  withoutHeaders(input, CSP_HEADERS);
  assert.deepEqual(input, { 'X-Frame-Options': ['DENY'] });
});

test('a wildcard frame-ancestors is dropped, along with X-Frame-Options', () => {
  const out = withoutWildcardFrameAncestors({
    'Content-Security-Policy': ["default-src 'self'; frame-ancestors *; img-src data:"],
    'X-Frame-Options': ['SAMEORIGIN'],
    'Cache-Control': ['no-store'],
  });
  assert.equal(out['X-Frame-Options'], undefined);
  assert.equal(out['Cache-Control'][0], 'no-store');
  const policy = out['Content-Security-Policy'][0];
  assert.ok(!/frame-ancestors/i.test(policy));
  assert.ok(policy.includes("default-src 'self'"));
  assert.ok(policy.includes('img-src data:'));
});

test('a policy that names its ancestors is a real refusal and is returned as is', () => {
  const input = {
    'content-security-policy': ["frame-ancestors 'self' https://login.example.com"],
    'x-frame-options': ['DENY'],
  };
  assert.equal(withoutWildcardFrameAncestors(input), input);
});

test('headers with no CSP at all are returned as is', () => {
  const input = { 'X-Frame-Options': ['DENY'] };
  assert.equal(withoutWildcardFrameAncestors(input), input);
});

test('a wildcard is recognised among other sources and in a string-valued header', () => {
  const out = withoutWildcardFrameAncestors({
    'content-security-policy': 'Frame-Ancestors https://a.example *',
  });
  assert.deepEqual(out['content-security-policy'], ['']);
});
