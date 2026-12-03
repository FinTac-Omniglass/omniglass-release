import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

// Scripts that run on import cannot be imported in a test, so check that they at least parse.
for (const file of ['tools/extract/run.mjs', 'tools/extract/refresh.mjs', 'tools/p4k/cli.mjs', 'tools/dcb/cli.mjs', 'tools/release/latest-json.mjs', 'tools/release/updater-key.mjs']) {
  test(`${file} parses`, () => {
    const r = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  });
}
