require('./helpers/electron-stub');
const test = require('node:test');
const assert = require('node:assert/strict');
const { menuTemplate } = require('../src/main/contextMenu');

const labels = (template) => template.map((item) => item.label || item.role || item.type);

test('a right-click on nothing in particular shows no menu', () => {
  assert.deepEqual(menuTemplate({}, {}), []);
});

test('a web link offers to open it in the browser and to copy it', () => {
  const calls = [];
  const template = menuTemplate({ linkURL: 'https://example.com/a' }, {
    openLink: (url) => calls.push(['open', url]),
    copyText: (text) => calls.push(['copy', text]),
  });
  assert.deepEqual(labels(template), ['Open Link in Browser', 'Copy Link']);
  template[0].click();
  template[1].click();
  assert.deepEqual(calls, [['open', 'https://example.com/a'], ['copy', 'https://example.com/a']]);
});

test('non-web links are not offered to the browser', () => {
  assert.deepEqual(menuTemplate({ linkURL: 'javascript:void(0)' }, {}), []);
  assert.deepEqual(menuTemplate({ linkURL: 'file:///etc/passwd' }, {}), []);
});

test('selected text outside a field can be copied', () => {
  assert.deepEqual(labels(menuTemplate({ selectionText: 'Revenue by region' }, {})), ['copy']);
  assert.deepEqual(menuTemplate({ selectionText: '   ' }, {}), []);
});

test('an editable field gets the edit commands, enabled per the edit flags', () => {
  const template = menuTemplate({
    isEditable: true,
    editFlags: { canCut: false, canCopy: false, canPaste: true, canSelectAll: true },
  }, {});
  assert.deepEqual(labels(template), ['cut', 'copy', 'paste', 'selectAll']);
  assert.deepEqual(template.map((item) => item.enabled), [false, false, true, true]);
});

test('a misspelled word lists its suggestions above the edit commands', () => {
  const replaced = [];
  const template = menuTemplate({
    isEditable: true, misspelledWord: 'revnue', dictionarySuggestions: ['revenue', 'revue'],
  }, { replaceMisspelling: (word) => replaced.push(word) });
  assert.deepEqual(labels(template), ['revenue', 'revue', 'separator', 'cut', 'copy', 'paste', 'selectAll']);
  template[0].click();
  assert.deepEqual(replaced, ['revenue']);
});

test('a misspelling with no suggestions says so', () => {
  const template = menuTemplate({ isEditable: true, misspelledWord: 'xqzt' }, {});
  assert.equal(template[0].label, 'No Spelling Suggestions');
  assert.equal(template[0].enabled, false);
});

test('groups are separated, with no separator at either end', () => {
  const template = menuTemplate({ linkURL: 'https://example.com', selectionText: 'example' }, {});
  assert.deepEqual(labels(template), ['Open Link in Browser', 'Copy Link', 'separator', 'copy']);
});
