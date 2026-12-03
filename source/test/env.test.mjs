import { test } from 'node:test';
import assert from 'node:assert/strict';
import { envOf, isTestEnv, envLabel, parseSkipTest } from '../src/events/env.js';

test('the Environment header line gives the tag; other lines give nothing', () => {
  assert.equal(envOf('<2026-11-03T03:52:56.072Z> [Trace] Environment:   PTU'), 'PTU');
  assert.equal(envOf('<2026-11-16T11:32:45.665Z> [Trace] Environment:   PUB\r'), 'PUB');
  assert.equal(envOf('<2026-11-16T11:32:45.665Z> [Trace] Environment:   eptu'), 'EPTU');
  for (const x of ['', null, undefined, '<t> [Trace] @env_session:  \'pub-sc-alpha-4100-1\'', '<t> [Cmdline* ] --envtag=\'PTU\'', '<t> Environment: PTU']) assert.equal(envOf(x), null);
});

test('only a known environment other than PUB counts as a test server', () => {
  assert.equal(isTestEnv('PTU'), true); assert.equal(isTestEnv('EPTU'), true); assert.equal(isTestEnv('TECH-PREVIEW'), true);
  assert.equal(isTestEnv('PUB'), false); assert.equal(isTestEnv(null), false); assert.equal(isTestEnv(''), false);
  assert.match(envLabel('PUB'), /live/); assert.match(envLabel('PTU'), /test server/); assert.match(envLabel(null), /not known/);
});

test('the saved choice defaults to skipping test servers', () => {
  assert.equal(parseSkipTest(null), true); assert.equal(parseSkipTest('true'), true); assert.equal(parseSkipTest('junk'), true); assert.equal(parseSkipTest('false'), false);
});
