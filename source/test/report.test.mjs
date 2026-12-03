import { test } from 'node:test';
import assert from 'node:assert/strict';
import { windowsName, scaling, reportText } from '../src/report/model.js';

test('report: Windows version, scaling and a text with no personal data', () => {
  assert.equal(windowsName('15.0.0', ''), 'Windows 11'); assert.equal(windowsName('10.0.0', ''), 'Windows 10'); assert.equal(windowsName('', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'Windows 10 or 11');
  assert.equal(scaling(1.25), '125%'); assert.equal(scaling(undefined), 'not known');
  const t = reportText({ app: 'OmniGlass OS 1.1.0', windows: 'Windows 11', engine: 'Edge WebView2 131', dpr: 1.5, screen: [2560, 1440], win: [1280, 860], view: 'web', linked: true, bridge: true, overlayKeys: 'F5 F6 F7 F8', game: 'LIVE 4.10.3', when: '2026-11-21T12:00:00Z' });
  assert.match(t, /Display scaling: 150%/); assert.match(t, /View open: OmniOps web/); assert.match(t, /Screen: 2560 × 1440 · App window: 1280 × 860/);
  assert.doesNotMatch(t, /token|handle|ogd_/i);
});

test('report: says why the in-window web view could not start, only when it could not', () => {
  assert.match(reportText({ webError: 'no WebView2' }), /Web view could not start: no WebView2/);
  assert.doesNotMatch(reportText({}), /Web view could not start/);
});
