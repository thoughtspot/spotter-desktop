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

const { isTrustedExport } = require('../src/main/downloads');
const TS = 'https://acme.thoughtspot.cloud';

test('an export from the ThoughtSpot origin is trusted, by URL or by blob', () => {
  assert.equal(isTrustedExport(`${TS}/callosum/v1/export?x=1`, 'Revenue.csv', TS), true);
  assert.equal(isTrustedExport(`blob:${TS}/0b1c-4d`, 'chart.PNG', TS), true);
  assert.equal(isTrustedExport(`${TS}/x`, 'report.xlsx', TS), true);
  assert.equal(isTrustedExport(`${TS}/x`, 'report.pdf', TS), true);
});

test('the same file from any other origin is not', () => {
  assert.equal(isTrustedExport('https://evil.example/Revenue.csv', 'Revenue.csv', TS), false);
  assert.equal(isTrustedExport('blob:https://evil.example/0b1c', 'Revenue.csv', TS), false);
  assert.equal(isTrustedExport(`${TS}.evil.example/x`, 'Revenue.csv', TS), false);
  assert.equal(isTrustedExport('data:text/csv,a', 'Revenue.csv', TS), false);
});

test('an unexpected file type is not, even from the ThoughtSpot origin', () => {
  assert.equal(isTrustedExport(`${TS}/x`, 'installer.dmg', TS), false);
  assert.equal(isTrustedExport(`${TS}/x`, 'run.command', TS), false);
  assert.equal(isTrustedExport(`${TS}/x`, 'report.csv.app', TS), false);
  assert.equal(isTrustedExport(`${TS}/x`, 'noextension', TS), false);
});

test('nothing is trusted before an instance is configured, or for a junk URL', () => {
  assert.equal(isTrustedExport(`${TS}/x`, 'a.csv', null), false);
  assert.equal(isTrustedExport('not a url', 'a.csv', TS), false);
});
