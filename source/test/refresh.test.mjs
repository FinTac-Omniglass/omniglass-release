import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseBuild, parseChange } from '../tools/extract/refresh.mjs';

test('build: from the Version field, then the branch name, then anywhere in the file', () => {
  assert.equal(parseBuild(JSON.stringify({ Data: { Branch: 'sc-alpha-4.10.3', Version: '4.10.3-LIVE.12999338' } })), '4.10.3');
  assert.equal(parseBuild(JSON.stringify({ Data: { Branch: 'sc-alpha-5.0.0' } })), '5.0.0');
  assert.equal(parseBuild(JSON.stringify({ Version: '5.0.0-PTU.13119881' })), '5.0.0');
  assert.equal(parseBuild('{"Data":{"Other":"x 4.10.2 y"}}'), '4.10.2');
  assert.equal(parseBuild('not json but 4.9.0-LIVE'), '4.9.0');
  assert.equal(parseBuild('{}'), ''); assert.equal(parseBuild(''), '');
});

test('changelist: read from the manifest the launcher shows it from', () => {
  assert.equal(parseChange(JSON.stringify({ Data: { RequestedP4ChangeNum: '13165946', Version: '4.10.200.58746' } })), '13165946');
  assert.equal(parseChange(JSON.stringify({ Data: { Version: '4.10.200.58746' } })), '');
  assert.equal(parseBuild(JSON.stringify({ Data: { Branch: 'sc-alpha-4.10.0', Version: '4.10.200.58746' } })), '4.10.2');
});
