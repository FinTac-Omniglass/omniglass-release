import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createParser } from '../src/parser/gamelog.js';
import { summarize } from '../src/describe.js';
import { eventsFromFiles, historyLine, parseDoneList, historyKey } from '../src/history/model.js';
import { toInboxEvent } from '../src/link/map.js';

const who = (id) => `<2026-11-18T00:00:00.000Z> [Notice] <AccountLoginCharacterStatus_Character> Character: createdAt 1 - updatedAt 2 - geid ${id} - accountId 9 - name Me - state STATE_CURRENT [x]`;
const kill = (ts, id) => `<${ts}> [Notice] <Vehicle Destroyed> Vehicle 'AEGS_Gladius_PU_AI_CRIM_1' [1] class 'AEGS_Gladius_PU_AI_CRIM' (owner player [0], driver [0]) destroyed: reason [Combat] level [0] -> [2] flags [4066] killer 'Me' [${id}] authority [0] [x]`;
const dead = (ts, id) => `<${ts}> [Notice] <[ActorState] Dead> [ACTOR STATE][CSCActorControlStateDead::PrePhysicsUpdate] Actor 'Me' [${id}] ejected from zone 'X' [1] to zone 'Y' [2] [x]`;

test('history: each file is parsed on its own, kept kinds only, oldest first', () => {
  const files = [
    { name: 'b.log', lines: [who('111'), kill('2026-11-18T02:00:00.000Z', '111'), dead('2026-11-18T03:00:00.000Z', '111')] },
    { name: 'a.log', lines: [who('111'), kill('2026-11-17T02:00:00.000Z', '111'), '<2026-11-17T02:01:00.000Z> [Notice] <SHUDEvent_OnNotification> Added notification "Entered Crusader Jurisdiction: " [1] to queue. New queue size: 1, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: [] [x]'] },
  ];
  const ev = eventsFromFiles(files, createParser);
  assert.deepEqual(ev.map((e) => e.type), ['vehicle_destroyed', 'vehicle_destroyed', 'incapacitated']);
  assert.ok(ev[0].ts < ev[1].ts);
  assert.match(historyLine('LIVE', files, ev, summarize), /2 older logs · 3 events .* 2 PvE and 0 PvP kills · 0 ships lost · 1 deaths/);
  assert.match(historyLine('LIVE', [], [], summarize), /no older logs/);
  // Same ids on a second read, so the website keeps one copy.
  assert.equal(toInboxEvent(eventsFromFiles(files, createParser)[0]).id, toInboxEvent(ev[0]).id);
  assert.deepEqual(parseDoneList('["a.log", 3]'), ['a.log']); assert.equal(historyKey('live'), 'og.history.LIVE');
});
