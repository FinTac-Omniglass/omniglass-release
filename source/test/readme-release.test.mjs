import test from 'node:test';
import assert from 'node:assert/strict';
import { updateReadme, renderLatest, START, END } from '../tools/release/update-readme.mjs';

const notes = '# OmniGlass OS 1.4.2\n\nThemes now match the website.\n\n## Themes\n- Thirteen themes.\n';
test('latest-release section: heading, notes demoted, markers kept', () => {
  const s = renderLatest('1.4.2', notes, '2026-11-25');
  assert.match(s, /^## Latest release: 1\.4\.2 <sub>\(2026-11-25\)<\/sub>/);
  assert.doesNotMatch(s, /^# OmniGlass OS/m); assert.match(s, /^### Themes$/m);
  const r = `top\n${START}\nold\n${END}\nbottom\n`;
  const out = updateReadme(r, '1.4.2', notes, '2026-11-25');
  assert.ok(out.startsWith('top\n' + START) && out.endsWith(END + '\nbottom\n') && !out.includes('old'));
  assert.equal(updateReadme(out, '1.4.2', notes, '2026-11-25'), out);
});
test('latest-release section: missing markers, empty notes and bad version are errors', () => {
  assert.throws(() => updateReadme('none', '1.4.2', notes), /markers/);
  assert.throws(() => renderLatest('1.4.2', '# T\n'), /empty/);
  assert.throws(() => renderLatest('x', notes), /version/);
});
