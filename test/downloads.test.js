require('./helpers/electron-stub');
const test = require('node:test');
const assert = require('node:assert/strict');
const { uniquePath } = require('../src/main/downloads');

const taken = (...paths) => (candidate) => paths.includes(candidate);

test('a free name is used as is', () => {
  assert.equal(uniquePath('/dl', 'report.csv', taken()), '/dl/report.csv');
});

test('a taken name is numbered from 2, before the extension', () => {
  assert.equal(uniquePath('/dl', 'report.csv', taken('/dl/report.csv')), '/dl/report (2).csv');
  assert.equal(
    uniquePath('/dl', 'report.csv', taken('/dl/report.csv', '/dl/report (2).csv')),
    '/dl/report (3).csv',
  );
});

test('a name without an extension is numbered at the end', () => {
  assert.equal(uniquePath('/dl', 'export', taken('/dl/export')), '/dl/export (2)');
});

test('a server-supplied name cannot climb out of the folder', () => {
  assert.equal(uniquePath('/dl', '../../etc/passwd', taken()), '/dl/passwd');
  assert.equal(uniquePath('/dl', '..\\..\\boot.ini', taken()), '/dl/boot.ini');
});

test('an empty name falls back to a generic one', () => {
  assert.equal(uniquePath('/dl', '', taken()), '/dl/download');
  assert.equal(uniquePath('/dl', undefined, taken()), '/dl/download');
});
