// The main-process modules require('electron') at load. Outside Electron that
// resolves to the npm package, which only exports the path of the binary, so
// the pieces these modules touch are stubbed before any of them is loaded.
// Require this file first in every test that loads something from src/main.
const fs = require('fs');
const os = require('os');
const path = require('path');

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'spotter-test-'));
process.on('exit', () => fs.rmSync(userData, { recursive: true, force: true }));

const stub = {
  app: {
    getPath: () => userData,
    getVersion: () => '0.0.0',
    isPackaged: false,
  },
  session: { defaultSession: { fetch: () => Promise.reject(new Error('no network in tests')) } },
};

const id = require.resolve('electron');
require.cache[id] = { id, filename: id, loaded: true, exports: stub };

module.exports = { userData };
