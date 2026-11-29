const { app, Menu, shell } = require('electron');
const { RELEASES_URL, REPO } = require('./updater');

// The default Electron menu has no way to reach app-level actions, so switching
// instances previously meant deleting spotter-config.json by hand.
function buildMenu({ onSwitchInstance, onSignOut, onCheckForUpdates, onZoom, zoomStep }) {
  const isMac = process.platform === 'darwin';

  const template = [
    ...(isMac
      ? [{
          label: app.name,
          submenu: [
            { role: 'about' },
            { label: 'Check for Updates…', click: () => onCheckForUpdates?.() },
            { type: 'separator' },
            // Registers the app bundle as a login item, so it only means
            // something in a packaged build — in development it would register
            // the bare Electron binary.
            {
              label: 'Open at Login',
              type: 'checkbox',
              enabled: app.isPackaged,
              checked: app.isPackaged && app.getLoginItemSettings().openAtLogin,
              click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }),
            },
            { type: 'separator' },
            { role: 'services' },
            { type: 'separator' },
            { role: 'hide' },
            { role: 'hideOthers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' },
          ],
        }]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'Switch Instance…', click: () => onSwitchInstance?.() },
        { label: 'Sign Out', click: () => onSignOut?.() },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    // Standard edit roles keep Cmd+C/V/A working inside the embedded chat input.
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        // Not the built-in zoom roles: those change the zoom without telling
        // anyone, so it could not be remembered across launches.
        { label: 'Actual Size', accelerator: 'CommandOrControl+0', click: () => onZoom?.(null) },
        { label: 'Zoom In', accelerator: 'CommandOrControl+Plus', click: () => onZoom?.(zoomStep) },
        { label: 'Zoom Out', accelerator: 'CommandOrControl+-', click: () => onZoom?.(-zoomStep) },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: isMac
        ? [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }]
        : [{ role: 'minimize' }, { role: 'close' }],
    },
    {
      role: 'help',
      submenu: [
        { label: 'Spotter on GitHub', click: () => shell.openExternal(`https://github.com/${REPO}`) },
        { label: 'Release Notes', click: () => shell.openExternal(RELEASES_URL) },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

module.exports = { buildMenu };
