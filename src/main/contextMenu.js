const { Menu, clipboard, shell } = require('electron');
const { protocolOf } = require('./urls');

// Electron ships no context menu at all: without this a right-click does
// nothing, so there is no way to copy with the mouse or to open a link
// anywhere but in place.
//
// Builds the menu template for one right-click. Pure — everything it does to
// the outside world goes through `actions` — so the rules about what appears
// when can be tested without Electron.
function menuTemplate(params, actions) {
  const {
    linkURL = '', selectionText = '', isEditable = false, editFlags = {},
    misspelledWord = '', dictionarySuggestions = [],
  } = params;
  const groups = [];

  // Only web links. A javascript: or file: target is not something to hand to
  // the system browser.
  const linkProtocol = protocolOf(linkURL);
  if (linkProtocol === 'https:' || linkProtocol === 'http:') {
    groups.push([
      { label: 'Open Link in Browser', click: () => actions.openLink(linkURL) },
      { label: 'Copy Link', click: () => actions.copyText(linkURL) },
    ]);
  }

  if (isEditable && misspelledWord) {
    groups.push(dictionarySuggestions.length
      ? dictionarySuggestions.map((word) => ({ label: word, click: () => actions.replaceMisspelling(word) }))
      : [{ label: 'No Spelling Suggestions', enabled: false }]);
  }

  if (isEditable) {
    groups.push([
      { role: 'cut', enabled: !!editFlags.canCut },
      { role: 'copy', enabled: !!editFlags.canCopy },
      { role: 'paste', enabled: !!editFlags.canPaste },
      { role: 'selectAll', enabled: !!editFlags.canSelectAll },
    ]);
  } else if (selectionText.trim()) {
    groups.push([{ role: 'copy' }]);
  }

  // Separators between groups only, so the menu never starts or ends with one.
  return groups.flatMap((group, i) => (i ? [{ type: 'separator' }, ...group] : group));
}

// Covers every frame in the window, the embedded Spotter included.
function attachContextMenu(contents) {
  contents.on('context-menu', (_event, params) => {
    const template = menuTemplate(params, {
      openLink: (url) => shell.openExternal(url),
      copyText: (text) => clipboard.writeText(text),
      replaceMisspelling: (word) => contents.replaceMisspelling(word),
    });
    // Nothing applicable — a right-click on empty space — shows nothing,
    // rather than an empty menu.
    if (template.length) Menu.buildFromTemplate(template).popup();
  });
}

module.exports = { menuTemplate, attachContextMenu };
