// Response header rewriting for the embed. Kept free of Electron so the rules
// can be unit tested; main.js wires them into session.webRequest.

const CSP_HEADERS = [
  'x-frame-options',
  'content-security-policy',
  'content-security-policy-report-only',
];

// Header names arrive in whatever case the server sent, so every lookup here is
// case-insensitive rather than guessing at spellings.
function withoutHeaders(responseHeaders, names) {
  const headers = { ...responseHeaders };
  for (const key of Object.keys(headers)) {
    if (names.includes(key.toLowerCase())) delete headers[key];
  }
  return headers;
}

// A policy of `frame-ancestors *` consents to being framed by anyone, and
// fails here only because `*` matches network schemes and this app's top page
// is file://. Dropping that directive gives the frame what a browser would. A
// policy that names its ancestors is a real refusal — an identity provider's
// sign-in page, say — and is left alone, as is X-Frame-Options alongside it.
function withoutWildcardFrameAncestors(responseHeaders) {
  const headers = { ...responseHeaders };
  let dropped = false;
  for (const [key, value] of Object.entries(headers)) {
    const name = key.toLowerCase();
    if (name !== 'content-security-policy' && name !== 'content-security-policy-report-only') continue;
    headers[key] = (Array.isArray(value) ? value : [value]).map((policy) => (
      policy
        .split(';')
        .filter((directive) => {
          const [directiveName, ...sources] = directive.trim().split(/\s+/);
          const wildcard = directiveName.toLowerCase() === 'frame-ancestors' && sources.includes('*');
          if (wildcard) dropped = true;
          return !wildcard;
        })
        .join(';')
    ));
  }
  // A CSP frame-ancestors directive takes precedence over X-Frame-Options, so
  // a browser ignores X-Frame-Options here. Once the directive is gone it would
  // start applying, and has to go with it.
  return dropped ? withoutHeaders(headers, ['x-frame-options']) : responseHeaders;
}

module.exports = { CSP_HEADERS, withoutHeaders, withoutWildcardFrameAncestors };
