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

// Exports from Spotter — CSV, XLSX, PNG — go straight to the Downloads folder
// instead of raising a save dialog for each one, and a notification offers to
// reveal the file, since a desktop app has no downloads shelf to show it in.
function handleDownloads(ses) {
  ses.on('will-download', (_event, item) => {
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

module.exports = { uniquePath, handleDownloads };
