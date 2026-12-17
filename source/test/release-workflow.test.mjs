import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const yml = readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8');

test('release: the signing tool is pinned and its signing client is fetched and checked before the signed build', () => {
  assert.match(yml, /cargo install artifact-signing-cli --version 0\.12\.0 --locked/);
  const fetch = yml.indexOf('name: Fetch the signing client'), build = yml.indexOf('name: Build the installer (code-signed)');
  assert.ok(fetch > 0 && fetch < build, 'the fetch runs before the signed build');
  const step = yml.slice(fetch, build);
  assert.match(step, /Microsoft\.ArtifactSigning\.Client\/\$v/); assert.match(step, /\$v = '1\.0\.146'/);
  assert.match(step, /Join-Path \$HOME '\.artifact-signing-cli'/); assert.match(step, /bin\/x64\/Azure\.CodeSigning\.Dlib\.dll/);
  assert.match(step, /for \(\$i = 1; \$i -le 5; \$i\+\+\)/); assert.match(step, /throw "Could not fetch the signing client/);
  assert.match(step, /if: env\.AZURE_CLIENT_ID != '' && env\.SIGN_ACCOUNT != ''/);
});
