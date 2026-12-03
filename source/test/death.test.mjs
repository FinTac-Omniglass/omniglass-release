import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createParser } from '../src/parser/gamelog.js';
import { describe, summarize } from '../src/describe.js';
import { toInboxEvent } from '../src/link/map.js';

// Shapes copied from the player's 4.10.3 logs (16-19 Nov 2026); handle and ids replaced.
const login = '<2026-11-19T00:29:00.766Z> [Notice] <AccountLoginCharacterStatus_Character> Character: createdAt 1 - updatedAt 2 - geid 111 - accountId 222 - name Me - state STATE_CURRENT [Team_GameServices]';
const lost = '<2026-11-19T04:09:52.175Z> [Notice] <Vehicle Destroyed> Vehicle \'DRAK_Marauder_941280221528\' [941280221528] class \'DRAK_Marauder\' (owner player [111], driver [0]) destroyed: reason [Collision] level [0] -> [2] flags [4066] killer \'unknown\' [0] authority [0] [Team_CGP4][Vehicle]';
const dead = (ts, id = '111') => `<${ts}> [Notice] <[ActorState] Dead> [ACTOR STATE][CSCActorControlStateDead::PrePhysicsUpdate] Actor 'Me' [${id}] ejected from zone 'DRAK_Marauder_941280221528' [941280221528] to zone 'OOC_Stanton_3b_Wala' [926584365797] [Team_ActorTech][Actor]`;
const emerg = (ts) => `<${ts}> [Notice] <SHUDEvent_OnNotification> Added notification "Standby, Local Emergency Services Are En Route: " [23] to queue. [Team_CoreGameplayFeatures][Comms]`;
const incap = (ts) => `<${ts}> [Notice] <SHUDEvent_OnNotification> Added notification "Incapacitated: While incapacitated, ask others in your party, in chat, or to call for help: " [24] to queue. [Team_CoreGameplayFeatures][Comms]`;

const run = (lines) => { const p = createParser(); return lines.flatMap((l) => p.feed(l)); };

test('dying with your ship counts as a death (no Incapacitated notice in the log)', () => {
  const out = run([login, lost, dead('2026-11-19T04:09:52.311Z')]);
  const d = out.filter((e) => e.type === 'incapacitated');
  assert.equal(d.length, 1); assert.equal(d[0].dead, true);
  assert.deepEqual(describe(d[0]), { label: 'You died', detail: '', tone: 'bad' });
  assert.equal(summarize(out).deaths, 1);
  assert.deepEqual(toInboxEvent(d[0]).data, { dead: true });
});

test('one death is counted once when both the actor death and the incapacitation are logged', () => {
  assert.equal(run([login, dead('2026-11-18T04:17:24.640Z'), emerg('2026-11-18T04:17:25.000Z'), incap('2026-11-18T04:17:25.291Z')]).filter((e) => e.type === 'incapacitated').length, 1);
  assert.equal(run([login, emerg('2026-11-14T04:12:03.173Z'), incap('2026-11-14T04:12:03.960Z'), dead('2026-11-14T04:12:30.000Z')]).filter((e) => e.type === 'incapacitated').length, 1);
  // Two deaths far apart are two.
  assert.equal(run([login, dead('2026-11-18T04:17:24.640Z'), dead('2026-11-18T04:44:52.024Z')]).filter((e) => e.type === 'incapacitated').length, 2);
});

test('other players dying is not your death', () => {
  assert.equal(run([login, dead('2026-11-19T04:09:52.311Z', '999')]).filter((e) => e.type === 'incapacitated').length, 0);
  assert.equal(run([dead('2026-11-19T04:09:52.311Z')]).length, 0, 'before we know who you are');
});

test('money the game awards is read and sent as an amount only', () => {
  const p = createParser();
  const out = p.feed('<2026-11-18T12:00:00.000Z> [Notice] <SHUDEvent_OnNotification> Added notification "Awarded 1,500 aUEC: " [82] to queue. New queue size: 1, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]');
  assert.deepEqual(out, [{ type: 'awarded', ts: '2026-11-18T12:00:00.000Z', auec: 1500 }]);
  assert.deepEqual(toInboxEvent(out[0]).data, { auec: 1500 });
  assert.deepEqual(describe(out[0]), { label: 'Awarded', detail: '1,500 aUEC', tone: 'good' });
});
