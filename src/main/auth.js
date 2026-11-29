const { session } = require('electron');
const config = require('./config');
const { isValidHttpsUrl } = require('./urls');

// The endpoint the SDK and ThoughtSpot itself use to ask "is this session still
// good": 200 while it is, 401 once it has expired or been signed out.
const IS_ACTIVE_PATH = '/callosum/v1/session/isactive';

// The persisted loggedIn flag only records that a sign-in once completed. The
// SDK cannot be asked instead: with AuthType.None it reports success without
// checking anything. So the session is checked here, on the same cookie jar the
// embed uses, before the app trusts the flag.
//
// Resolves true or false when the cluster answered, and null when it could not
// be reached. Offline is not signed out: treating it as such would send someone
// back to the sign-in screen every time they open the app on a train.
//
// The launch screen waits on this, so it is bounded: a network that accepts the
// connection and then says nothing (a captive portal, a dead VPN) counts as
// unreachable instead of holding the app on its spinner. The cluster normally
// answers in about a tenth of a second.
const IS_ACTIVE_TIMEOUT_MS = 8000;

async function isSessionActive() {
  const host = config.read().hostUrl;
  if (!isValidHttpsUrl(host)) return false;
  try {
    const res = await session.defaultSession.fetch(`${host}${IS_ACTIVE_PATH}`, {
      credentials: 'include',
      signal: AbortSignal.timeout(IS_ACTIVE_TIMEOUT_MS),
    });
    if (res.ok) return true;
    if (res.status === 401 || res.status === 403) return false;
    return null;
  } catch {
    return null;
  }
}

// Asked before a host URL is saved, so a mistyped address is reported on the
// setup screen instead of surfacing later as a sign-in window that goes nowhere.
//
// Resolves null when the host looks usable, otherwise why not:
//   'unreachable'     - no answer at all: wrong name, offline, or timed out
//   'not-thoughtspot' - a web server answered, but has no such endpoint
//
// Only a 404 counts as "not ThoughtSpot". A signed-out cluster answers 401, and
// one behind a gateway may answer 403 or a redirect; none of those is evidence
// against it, and wrongly refusing a real instance is worse than letting an odd
// one through to the sign-in step.
async function probeHost(origin, fetchImpl = (...args) => session.defaultSession.fetch(...args)) {
  try {
    const res = await fetchImpl(`${origin}${IS_ACTIVE_PATH}`, {
      credentials: 'omit',
      signal: AbortSignal.timeout(IS_ACTIVE_TIMEOUT_MS),
    });
    return res.status === 404 ? 'not-thoughtspot' : null;
  } catch {
    return 'unreachable';
  }
}

module.exports = { isSessionActive, probeHost };
