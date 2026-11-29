require('./helpers/electron-stub');
const test = require('node:test');
const assert = require('node:assert/strict');
const { probeHost } = require('../src/main/auth');

const answering = (status) => async () => ({ status, ok: status >= 200 && status < 300 });

test('probeHost asks the session endpoint on the given origin, without cookies', async () => {
  let seen;
  await probeHost('https://acme.thoughtspot.cloud', async (url, options) => {
    seen = { url, options };
    return { status: 401 };
  });
  assert.equal(seen.url, 'https://acme.thoughtspot.cloud/callosum/v1/session/isactive');
  assert.equal(seen.options.credentials, 'omit');
  assert.ok(seen.options.signal instanceof AbortSignal);
});

test('a signed-out or signed-in cluster is accepted', async () => {
  assert.equal(await probeHost('https://a.example', answering(401)), null);
  assert.equal(await probeHost('https://a.example', answering(200)), null);
});

test('a gateway answer is not held against the host', async () => {
  assert.equal(await probeHost('https://a.example', answering(403)), null);
  assert.equal(await probeHost('https://a.example', answering(503)), null);
});

test('a server without the endpoint is not ThoughtSpot', async () => {
  assert.equal(await probeHost('https://a.example', answering(404)), 'not-thoughtspot');
});

test('no answer at all is unreachable', async () => {
  const failing = async () => { throw new Error('ERR_NAME_NOT_RESOLVED'); };
  assert.equal(await probeHost('https://a.example', failing), 'unreachable');
});
