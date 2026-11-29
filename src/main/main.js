const { app, BrowserWindow, Notification, dialog, session, ipcMain, shell, screen, nativeTheme, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const config = require('./config');
const orgs = require('./orgs');
const user = require('./user');
const auth = require('./auth');
const { protocolOf, isSameOrigin, isValidHttpsUrl } = require('./urls');
const { CSP_HEADERS, withoutHeaders, withoutWildcardFrameAncestors } = require('./headers');
const updater = require('./updater');
const { buildMenu } = require('./menu');
const { attachContextMenu } = require('./contextMenu');
const { handleDownloads } = require('./downloads');

const { pathToFileURL } = require('url');

// A shipped build must not be drivable from outside. Started with a remote
// debugging switch, the app would hand its signed-in session to any local
// process that asked: cookies, conversations, and the privileged API below.
// The Node-level equivalents (--inspect, NODE_OPTIONS, ELECTRON_RUN_AS_NODE)
// are turned off in the binary itself, by the fuses in package.json.
// Development builds keep the switch; it is how the app is debugged.
if (app.isPackaged) {
  app.commandLine.removeSwitch('remote-debugging-port');
  app.commandLine.removeSwitch('remote-debugging-pipe');
  app.commandLine.removeSwitch('remote-debugging-address');
}

const INDEX_HTML = path.join(__dirname, '../../build/index.html');
const INDEX_URL = pathToFileURL(INDEX_HTML).href;

// Whether a URL is the app's own page, ignoring any query or fragment.
function isAppPage(url) {
  return typeof url === 'string' && url.split(/[?#]/)[0] === INDEX_URL;
}

// Every IPC channel below carries privilege: it reads the session, changes the
// saved instance, opens windows. Only the app's own page, in the main window's
// top frame, may call them. Nothing else can reach ipcRenderer today — the
// preload is not injected into subframes or the sign-in window — so this is a
// second lock rather than the only one.
function isTrustedSender(event) {
  const frame = event.senderFrame;
  return !!mainWindow && !mainWindow.isDestroyed()
    && event.sender === mainWindow.webContents
    && !!frame && frame === event.sender.mainFrame
    && isAppPage(frame.url);
}

function handle(channel, listener) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!isTrustedSender(event)) throw new Error(`Refused ${channel}: untrusted sender`);
    return listener(event, ...args);
  });
}

function on(channel, listener) {
  ipcMain.on(channel, (event, ...args) => {
    if (isTrustedSender(event)) listener(event, ...args);
  });
}
const AUTH_LOADING_HTML = path.join(__dirname, 'auth-loading.html');
// Derived from the updater's repo constant so the allowlist cannot drift away
// from the release URLs the banner actually hands us.
const RELEASES_URL_PREFIX = `https://github.com/${updater.REPO}/`;

// Match the renderer's --bg for the current appearance, so the window does not
// flash the wrong color before the first paint. Mirrors styles.css.
function windowBackground() {
  return nativeTheme.shouldUseDarkColors ? '#1f2024' : '#ffffff';
}

// The titlebar's appearance switch. themeSource is what prefers-color-scheme
// reports to every page in the app, so this one value themes the app's own
// screens and the embedded Spotter together — the embed follows the system
// color scheme unless the user picked a theme in ThoughtSpot itself.
const APPEARANCES = ['system', 'light', 'dark'];

function savedAppearance() {
  const { appearance } = config.read();
  return APPEARANCES.includes(appearance) ? appearance : 'system';
}
const DEFAULT_BOUNDS = { width: 1440, height: 900 };

// Zoom, in Chromium's levels: 0 is 100% and each step is about 20%. The range
// is the one browsers offer, roughly 50% to 300%.
const ZOOM_MIN = -3;
const ZOOM_MAX = 6;
const ZOOM_STEP = 0.5;

function savedZoomLevel() {
  const { zoomLevel } = config.read();
  return Number.isFinite(zoomLevel) ? Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoomLevel)) : 0;
}

// `change` is a step to move by, or null to go back to 100%.
function changeZoom(change) {
  const level = change === null
    ? 0
    : Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, savedZoomLevel() + change));
  config.update({ zoomLevel: level });
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.setZoomLevel(level);
}

let mainWindow = null;
let currentTsHost = null;

// ---------- Window bounds ----------

function savedBounds() {
  const { bounds } = config.read();
  if (!bounds || !Number.isFinite(bounds.width) || !Number.isFinite(bounds.height)) return null;
  if (!Number.isFinite(bounds.x) || !Number.isFinite(bounds.y)) {
    return { width: bounds.width, height: bounds.height };
  }
  // A window restored onto a display that is no longer connected is invisible and
  // unrecoverable without editing the config, so fall back to centering.
  const onScreen = screen.getAllDisplays().some(({ workArea: a }) => (
    bounds.x < a.x + a.width && bounds.x + bounds.width > a.x &&
    bounds.y < a.y + a.height && bounds.y + bounds.height > a.y
  ));
  return onScreen ? bounds : { width: bounds.width, height: bounds.height };
}

let boundsTimer = null;
function rememberBounds() {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMinimized()) return;
  clearTimeout(boundsTimer);
  boundsTimer = setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      config.update({ bounds: mainWindow.getNormalBounds() });
    }
  }, 400);
}

// ---------- Session hardening ----------

// Embedded content must never be able to spawn an unmanaged BrowserWindow —
// will-navigate only covers top-level navigation, not window.open.
function denyWindowOpen(contents) {
  contents.setWindowOpenHandler(({ url }) => {
    const protocol = protocolOf(url);
    if (protocol === 'https:' || protocol === 'http:') shell.openExternal(url);
    return { action: 'deny' };
  });
}

function configureSession() {
  const defaultSession = session.defaultSession;

  // Deny every privileged web permission except the one Spotter's file upload
  // may need: picking a file through the File System Access API asks for
  // 'fileSystem'. Granted only to the configured ThoughtSpot origin, so an
  // identity provider or any other page in this session still gets nothing.
  const allowed = (permission, url) => (
    permission === 'fileSystem' && isSameOrigin(url, currentTsHost)
  );

  defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const requester = details?.requestingUrl || webContents?.getURL() || '';
    callback(allowed(permission, requester));
  });

  defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => (
    allowed(permission, requestingOrigin || '')
  ));

  // Cancel source map requests to suppress console noise
  defaultSession.webRequest.onBeforeRequest((details, callback) => {
    if (details.url.endsWith('.js.map') || details.url.endsWith('.css.map')) {
      return callback({ cancel: true });
    }
    callback({});
  });

  // Strip framing and CSP restrictions so the embed iframe works. Scoped to the
  // configured ThoughtSpot origin so third-party requests (e.g. OIDC providers)
  // keep their security headers.
  //
  // Nested frames on other origins keep their headers, with one exception.
  // ThoughtSpot renders charts in an iframe on its own chart host, which allows
  // `frame-ancestors *` — and `*` matches network schemes only, so the file://
  // page this app runs on is not an allowed ancestor and Chromium blocks the
  // frame. The embedded app then shows "Cannot display the chart". A browser
  // never hits this because its page is served over https.
  defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const trusted = isSameOrigin(details.url, currentTsHost);
    if (!trusted && details.resourceType !== 'subFrame') return callback({});
    const headers = trusted
      ? withoutHeaders(details.responseHeaders, CSP_HEADERS)
      : withoutWildcardFrameAncestors(details.responseHeaders);
    callback({ responseHeaders: headers });
  });

  handleDownloads(defaultSession, () => currentTsHost);
}

// ---------- Main window ----------

function createWindow() {
  currentTsHost = config.read().hostUrl || null;

  mainWindow = new BrowserWindow({
    ...DEFAULT_BOUNDS,
    ...savedBounds(),
    minWidth: 800,
    minHeight: 600,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    backgroundColor: windowBackground(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadFile(INDEX_HTML);
  denyWindowOpen(mainWindow.webContents);

  // Keep the main window on the app's own page at all times — that page and no
  // other local file, since whatever loads in the top frame is handed the
  // privileged API from the preload.
  // isMainFrame check is critical: will-navigate/will-redirect fire for ALL frames including
  // iframes — without this, the SpotterEmbed iframe's OIDC redirect to Okta gets blocked.
  const blockExternalNavigation = (event, url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isAppPage(url)) {
      event.preventDefault();
    }
  };
  mainWindow.webContents.on('will-navigate', blockExternalNavigation);
  mainWindow.webContents.on('will-redirect', blockExternalNavigation);

  // The embed frame leaves the ThoughtSpot origin for one of two reasons, and
  // neither destination belongs inside it.
  //
  // When the session expires, the embedded app sends its own frame off to the
  // identity provider. That page either refuses to be framed and leaves a dead
  // area, or fails with an error, and if it did render it would be a password
  // form with no address bar to show whose it is. The user is handed to the
  // sign-in window instead.
  //
  // Otherwise it is a link in an answer that navigates in place. Followed, it
  // would replace Spotter with a web page and no way back, so it opens in the
  // browser.
  //
  // The URL alone cannot tell the two apart — the identity provider is whatever
  // the cluster is configured with — so the navigation is stopped first and the
  // cluster is asked whether the session is still good. Anything short of a
  // clear yes is treated as an expiry, which is what every such navigation was
  // taken for before. Only the embed frame itself is checked — the chart frames
  // nested inside it live on other origins by design.
  mainWindow.webContents.on('will-frame-navigate', (details) => {
    const { frame, url } = details;
    const isEmbedFrame = frame?.parent && !frame.parent.parent;
    if (!isEmbedFrame || protocolOf(url) === 'about:' || isSameOrigin(url, currentTsHost)) return;
    details.preventDefault();
    const protocol = protocolOf(url);
    const isWebLink = protocol === 'https:' || protocol === 'http:';
    auth.isSessionActive().then((active) => {
      if (active === true && isWebLink) shell.openExternal(url);
      else sendToRenderer('session-expired');
    });
  });

  attachContextMenu(mainWindow.webContents);

  // Zoom is kept in config rather than left to Chromium, and reapplied on each
  // load: the window reloads on sign-out and would otherwise snap back.
  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow?.webContents.setZoomLevel(savedZoomLevel());
  });

  // Seeing the window is what the "answer ready" badge was waiting for.
  mainWindow.on('focus', clearAnswerReadyBadge);

  mainWindow.on('resize', rememberBounds);
  mainWindow.on('move', rememberBounds);

  if (process.argv.includes('--devtools')) {
    mainWindow.webContents.openDevTools();
  }

  mainWindow.on('closed', () => { mainWindow = null; });
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

// ---------- IPC ----------

handle('get-host-url', () => config.read().hostUrl || null);

// Resolves { ok: true } once the host is saved, or { ok: false, reason } when
// the probe says it is not a ThoughtSpot instance we can reach — nothing is
// saved in that case, so a typo is caught here rather than at sign-in.
handle('set-host-url', async (_event, url) => {
  if (typeof url !== 'string' || !isValidHttpsUrl(url)) {
    throw new Error('Invalid URL: must be a valid HTTPS URL');
  }
  const origin = new URL(url).origin;
  const reason = await auth.probeHost(origin);
  if (reason) return { ok: false, reason };
  config.update({ hostUrl: origin });
  currentTsHost = origin;
  return { ok: true };
});

handle('clear-host-url', () => {
  config.update({ hostUrl: undefined, loggedIn: undefined });
  currentTsHost = null;
  return true;
});


// Signing out has two jobs and only one of them is reliable, so they are
// ordered accordingly.
//
// clearStorageData() never settles while this session is live — it neither
// resolves nor rejects — so anything sequenced after it is unreachable. The
// reload is what returns the user to the login screen, so it runs first and
// unconditionally. Sequencing it after the clear left the window sitting on a
// signed-out embed indefinitely. Reloading first does not rescue the clear
// either; it still times out.
//
// The ThoughtSpot session is already ended server-side by the SDK's logout()
// that runs before this handler, so a clear that fails here leaves cached data
// and identity-provider cookies behind rather than an active app session. The
// cookies are the part worth fighting for: while they survive, a later sign-in
// can be answered by the identity provider without re-authenticating. Removing
// them one at a time does complete where the bulk clear stalls — a real logout
// went from leaving nine cookies behind, identity provider included, to none.
// It keeps the timeout anyway: the reason the bulk call stalls is still not
// understood, so this one is not assumed immune. Everything here is bounded, so
// logout cannot hang again whatever the storage layer does.
const LOGOUT_CLEAR_TIMEOUT_MS = 5000;

function withTimeout(promise, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error(`${label} timed out after ${LOGOUT_CLEAR_TIMEOUT_MS}ms`)), LOGOUT_CLEAR_TIMEOUT_MS);
    }),
  ]);
}

async function removeAllCookies(ses) {
  for (const cookie of await ses.cookies.get({})) {
    const host = cookie.domain.replace(/^\./, '');
    const url = `http${cookie.secure ? 's' : ''}://${host}${cookie.path}`;
    // One bad cookie must not strand the rest.
    try { await ses.cookies.remove(url, cookie.name); } catch { /* next */ }
  }
}

handle('logout', async () => {
  config.update({ loggedIn: undefined });

  if (mainWindow) {
    try {
      await mainWindow.loadFile(INDEX_HTML);
    } catch (err) {
      console.error('Could not reload after logout:', err?.message || err);
    }
  }

  const ses = session.defaultSession;

  try {
    await withTimeout(removeAllCookies(ses), 'Cookie removal');
  } catch (err) {
    console.error('Logout:', err?.message || err);
  }

  // Started rather than awaited: these are the calls that do not settle, and
  // the handler must not be held open by a promise that never resolves. They
  // clear what they can in the background.
  ses.clearStorageData().catch(() => { /* best effort */ });
  ses.clearCache().catch(() => { /* best effort */ });
  ses.clearAuthCache().catch(() => { /* best effort */ });
});

// ---------- Orgs ----------

handle('get-orgs', () => orgs.fetchOrgs());

handle('get-current-user', () => user.fetchCurrentUser());

handle('switch-org', (_event, orgId) => orgs.switchOrg(orgId));

// Switching Org reloads the embed, which throws away whatever is on screen. Ask
// first when there is something to lose. A native sheet rather than an in-page
// modal: the renderer's chat area belongs to the iframe, and this reads as an
// app-level decision.
handle('confirm-org-switch', async (_event, orgName) => {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'question',
    buttons: ['Switch', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
    message: `Switch to ${orgName}?`,
    detail: 'Your current conversation will be closed.',
  });
  return response === 0;
});

handle('get-app-version', () => app.getVersion());

handle('get-appearance', () => savedAppearance());

handle('set-appearance', (_event, appearance) => {
  if (!APPEARANCES.includes(appearance)) return savedAppearance();
  config.update({ appearance });
  // 'updated' fires next, which repaints the window background below.
  nativeTheme.themeSource = appearance;
  return appearance;
});

handle('get-logged-in', () => config.read().loggedIn || false);

handle('is-session-active', () => auth.isSessionActive());

handle('set-logged-in', (_event, value) => {
  config.update({ loggedIn: !!value });
  return true;
});

function focusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// The Dock icon says what Spotter is doing while the window is out of sight:
// "…" while an answer is being generated, then a dot once one is waiting to be
// read. app.dock only exists on macOS, so the optional call is the platform
// check throughout.
const BADGE_WORKING = '…';
const BADGE_READY = '•';
// The embed has no single "gave up" signal — a stopped generation or a dropped
// connection can end a question without a completion event — so the working
// badge also clears itself rather than risk sitting on the Dock for good.
const BADGE_WORKING_TIMEOUT_MS = 5 * 60 * 1000;
let badgeTimer = null;

function setBadge(text) {
  clearTimeout(badgeTimer);
  app.dock?.setBadge(text);
}

function clearAnswerReadyBadge() {
  if (app.dock?.getBadge() === BADGE_READY) setBadge('');
}

on('notify-response-started', () => {
  setBadge(BADGE_WORKING);
  badgeTimer = setTimeout(() => setBadge(''), BADGE_WORKING_TIMEOUT_MS);
});

// The question ended without an answer to announce — it failed.
on('notify-response-ended', () => setBadge(''));

// Spotter answers can take a while, so users switch away while one is running.
// Silent when the window already has focus — they can see it themselves.
on('notify-response-complete', () => {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isFocused()) {
    setBadge('');
    return;
  }
  setBadge(BADGE_READY);
  new Notification({ title: 'Spotter', body: 'Your answer is ready.' })
    .on('click', focusMainWindow)
    .show();
  app.dock?.bounce('informational');
});

// Open a dedicated BrowserWindow for OIDC login.
// Uses defaultSession so the resulting auth cookies are shared with the main window's embed.
// Injects a window.uploadMixpanelEvent stub on dom-ready to work around a ThoughtSpot
// staging bug where their /authorize page calls this function from a script that fails to
// load from CDNjs (the referenced axios version does not exist on that CDN).
// tsHost is read from the persisted config rather than trusted from the renderer.
handle('open-auth-window', async () => {
  const tsHost = config.read().hostUrl;
  if (!tsHost) return { success: false };
  return new Promise((resolve) => {
    let resolved = false;
    let timer = null;
    const finish = (result) => {
      if (resolved) return;
      resolved = true;
      clearTimeout(timer);
      if (authWin && !authWin.isDestroyed()) authWin.close();
      resolve(result);
    };

    const authWin = new BrowserWindow({
      width: 520,
      height: 680,
      title: 'Sign in to ThoughtSpot',
      // A child window stays above the main window. On its own it could end up
      // behind it, leaving the main window's button disabled on "Opening
      // sign-in window…" with nothing visibly open.
      parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
      // Without this the window paints its default white before the first
      // document arrives, which reads as a broken window rather than a wait.
      backgroundColor: windowBackground(),
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        // defaultSession used by default — cookies shared with the main window
      },
    });

    // Reaching the identity provider is network-bound and can take several
    // seconds, during which the window would otherwise be an empty rectangle.
    // Paint a local splash first and let the real navigation replace it when it
    // commits.
    //
    // The splash is written into the window's blank document rather than
    // navigated to. Navigating to it — as a file:// or data: URL alike — made
    // the sign-in navigation that follows stall for good whenever ThoughtSpot's
    // service worker was already registered in this session, which it is after
    // any earlier sign-in: the cluster's redirect to the identity provider was
    // received and never followed. A window that has only ever shown its
    // initial blank document does not hit this.
    const showSplash = async () => {
      const html = await fs.promises.readFile(AUTH_LOADING_HTML, 'utf8');
      await authWin.loadURL('about:blank');
      await authWin.webContents.executeJavaScript(
        `document.open(); document.write(${JSON.stringify(html)}); document.close();`
      );
    };
    showSplash()
      .catch(() => { /* a missing splash must not block signing in */ })
      .then(() => {
        if (authWin.isDestroyed()) return;
        // Rejections are handled by did-fail-load below. The promise also
        // rejects with ERR_ABORTED when the identity provider redirects from
        // script mid-load, which is part of a healthy sign-in.
        authWin.loadURL(`${tsHost}/callosum/v1/oidc/login`).catch(() => {});
      });

    // If the sign-in page cannot be reached at all, say so instead of leaving
    // the splash spinning until the timeout. Only before the first remote page
    // is on screen: after that the identity provider is showing its own UI and
    // a failed step there is its to report.
    let remotePageShown = false;
    authWin.webContents.on('did-fail-load', (_e, errorCode, _desc, _url, isMainFrame) => {
      const ERR_ABORTED = -3;
      if (!isMainFrame || errorCode === ERR_ABORTED || remotePageShown) return;
      finish({ success: false, reason: 'unreachable' });
    });

    // Paste and copy by mouse matter most here: this is where a password
    // manager's output or a one-time code gets pasted.
    attachContextMenu(authWin.webContents);

    // Some identity providers open the login step with window.open. Keep it inside
    // this window so the resulting cookies land in the shared session, instead of
    // letting it spawn an unrestricted BrowserWindow.
    authWin.webContents.setWindowOpenHandler(({ url }) => {
      if (protocolOf(url) === 'https:') authWin.loadURL(url);
      return { action: 'deny' };
    });

    // Inject the stub on every dom-ready (fires on each page in the auth flow).
    // This must run before the XHR success callback that calls uploadMixpanelEvent.
    authWin.webContents.on('dom-ready', () => {
      authWin.webContents.executeJavaScript(
        'if (typeof window.uploadMixpanelEvent === "undefined") { window.uploadMixpanelEvent = function() {}; }'
      ).catch(() => {});
    });

    // This window has no address bar, and it is where a password gets typed.
    // The title bar stands in for one: it names the site currently on screen,
    // taken from the URL rather than from anything the page says about itself.
    authWin.on('page-title-updated', (event) => event.preventDefault());
    const showSiteInTitle = (url) => {
      if (authWin.isDestroyed()) return;
      let host = '';
      try { if (protocolOf(url) === 'https:') host = new URL(url).host; } catch { /* keep the default */ }
      authWin.setTitle(host ? `Sign in — ${host}` : 'Sign in to ThoughtSpot');
    };

    // Detect auth completion: ThoughtSpot redirects back to its main app after OIDC
    authWin.webContents.on('did-navigate', (_e, url) => {
      showSiteInTitle(url);
      if (protocolOf(url) === 'https:') remotePageShown = true;
      if (
        isSameOrigin(url, tsHost) &&
        !url.includes('/authorize') &&
        !url.includes('/callosum/v1/oidc') &&
        !url.includes('/callosum/v1/saml')
      ) {
        finish({ success: true });
      }
    });

    authWin.on('closed', () => finish({ success: false }));
    timer = setTimeout(() => finish({ success: false }), 10 * 60 * 1000);
  });
});

const onUpdateReady = (info) => sendToRenderer('update-available', info);

// The renderer checks once at launch, but a dock app stays open for days and
// would otherwise sit on an old build until it is quit. Keep checking in the
// background, and again shortly after wake, since a long sleep has most likely
// skipped a check. The delay gives the network time to come back first.
const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const UPDATE_CHECK_AFTER_WAKE_MS = 30 * 1000;

// Each version is announced once. A banner the user dismissed should not come
// back every few hours for the same release.
let announcedVersion = null;

async function checkForUpdatesAndRemember() {
  const info = await updater.checkForUpdates(onUpdateReady);
  if (info?.version) announcedVersion = info.version;
  return info;
}

async function checkForUpdatesInBackground() {
  const previous = announcedVersion;
  const info = await checkForUpdatesAndRemember();
  if (info && info.version !== previous) sendToRenderer('update-available', info);
}

function scheduleUpdateChecks() {
  setInterval(checkForUpdatesInBackground, UPDATE_CHECK_INTERVAL_MS);
  let wakeTimer = null;
  powerMonitor.on('resume', () => {
    clearTimeout(wakeTimer);
    wakeTimer = setTimeout(checkForUpdatesInBackground, UPDATE_CHECK_AFTER_WAKE_MS);
  });
}

handle('check-for-updates', () => checkForUpdatesAndRemember());
handle('install-update', () => updater.quitAndInstall());

handle('open-external', (_event, url) => {
  if (typeof url === 'string' && url.startsWith(RELEASES_URL_PREFIX)) {
    shell.openExternal(url);
  }
});

// ---------- Lifecycle ----------

// One process per profile. A second launch would share this one's cookie jar
// and config file, with each writing over the other, so it hands over to the
// running instance and exits.
const isPrimaryInstance = app.requestSingleInstanceLock();
if (!isPrimaryInstance) app.quit();
app.on('second-instance', () => {
  // On macOS the app outlives its window, so there may be none to focus.
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
  else focusMainWindow();
});

app.whenReady().then(() => {
  if (!isPrimaryInstance) return;
  // Before the window exists, so its first paint already uses the saved choice.
  nativeTheme.themeSource = savedAppearance();
  configureSession();
  buildMenu({
    onSwitchInstance: () => sendToRenderer('menu-action', 'switch-instance'),
    onSignOut: () => sendToRenderer('menu-action', 'sign-out'),
    onCheckForUpdates: async () => {
      // Asked for explicitly, so always answer — even with "up to date".
      const info = await checkForUpdatesAndRemember();
      sendToRenderer('update-available', info || { mode: 'current' });
    },
    onZoom: changeZoom,
    zoomStep: ZOOM_STEP,
  });
  createWindow();
  scheduleUpdateChecks();

  // The CSS follows the appearance on its own; the native window background
  // shows through on resize and during reloads, so it has to follow too.
  nativeTheme.on('updated', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setBackgroundColor(windowBackground());
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
