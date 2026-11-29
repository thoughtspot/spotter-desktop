const { app, Notification, shell } = require('electron');
const fs = require('fs');
const path = require('path');

// "report.csv" → "report (2).csv" when the name is taken, the way Finder and
// browsers do it. `exists` is injected so this can be tested without a disk.
function uniquePath(dir, filename, exists = fs.existsSync) {
  // The name comes from the server. Keep only its last segment so it cannot
  // climb out of the folder it is being saved to.
  const safe = path.basename(String(filename || '').replace(/\\/g, '/')) || 'download';
  const { name, ext } = path.parse(safe);
  let candidate = path.join(dir, safe);
  for (let n = 2; exists(candidate); n++) {
    candidate = path.join(dir, `${name} (${n})${ext}`);
  }
  return candidate;
}

// The file types Spotter exports. Anything else is not something this app
// expects to be handed, and is not saved without asking.
const EXPORT_EXTENSIONS = ['.csv', '.xlsx', '.png', '.pdf'];

// Whether a download may be saved without a prompt: only a known export type,
// and only when it comes from the ThoughtSpot instance itself. Every page in
// the session can start a download — chart frames on other hosts, the identity
// provider — and none of those gets to put a file on disk unasked.
//
// An export generated in the page arrives as a blob: URL, whose origin is the
// page that made it. A data: URL has no origin to check, so it is asked about.
function isTrustedExport(url, filename, trustedOrigin) {
  if (!trustedOrigin) return false;
  let origin;
  try { origin = new URL(url).origin; } catch { return false; }
  if (origin !== trustedOrigin) return false;
  const ext = path.extname(String(filename || '')).toLowerCase();
  return EXPORT_EXTENSIONS.includes(ext);
}

// Exports from Spotter — CSV, XLSX, PNG, PDF — go straight to the Downloads
// folder instead of raising a save dialog for each one, and a notification
// offers to reveal the file, since a desktop app has no downloads shelf to show
// it in. Any other download is left to Electron's default, which asks the user
// where to save it — and so lets them refuse.
//
// `getTrustedOrigin` is a function because the instance can change while the
// app is running.
function handleDownloads(ses, getTrustedOrigin) {
  ses.on('will-download', (_event, item) => {
    if (!isTrustedExport(item.getURL(), item.getFilename(), getTrustedOrigin())) return;
    const savePath = uniquePath(app.getPath('downloads'), item.getFilename());
    item.setSavePath(savePath);
    item.once('done', (_e, state) => {
      if (state === 'completed') {
        new Notification({
          title: 'Download complete',
          body: `${path.basename(savePath)} — click to show in Finder`,
        })
          .on('click', () => shell.showItemInFolder(savePath))
          .show();
      } else if (state === 'interrupted') {
        new Notification({ title: 'Download failed', body: path.basename(savePath) }).show();
      }
      // 'cancelled' is the user's own doing and needs no announcement.
    });
  });
}

module.exports = { uniquePath, isTrustedExport, handleDownloads };
