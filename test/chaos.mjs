import { assert, MockCtx, PaskoRoomCore, env, openWs, sendEv, lastState, getJson, postJson } from './harness.mjs';
import { EMOJIS } from '../src/room-core.js';

async function main() {
  console.log('Running Real-World Church Fellowship Chaos & Dropout Stress Test...');
  const ctx = new MockCtx();
  let room = new PaskoRoomCore(ctx, env);
  await room.ready;

  // 1. Connect Host projector + separate Admin live monitor socket
  let host = await openWs(room);
  let adminWs = await openWs(room);
  assert.equal((await sendEv(room, host, 'host:hello', { key: 'secret123' })).ok, true);
  assert.equal((await sendEv(room, adminWs, 'host:hello', { key: 'secret123' })).ok, true);

  // 2. Join 35 church members + only 2 of the 5 leaders initially (Jorenz & Ian)
  // Roland will join LATE during Round 2 Q1! Femy & Mercy are MISSING!
  const players = [];
  const joinOne = async (name, face = '') => {
    const ws = await openWs(room);
    const ack = await sendEv(room, ws, 'join', { name, face, emoji: EMOJIS[players.length % EMOJIS.length] });
    assert.equal(ack.ok, true, `Failed to join ${name}: ${ack.error}`);
    const rec = { name, face, ws, token: ack.token, pid: ack.you.pid };
    players.push(rec);
    return rec;
  };

  const jorenz = await joinOne('Jorenz', 'jorenz');
  const ian = await joinOne('Ian', 'ian');
  for (let i = 1; i <= 35; i++) await joinOne(`Member ${i}`);

  assert.equal(lastState(adminWs).players.length, 37);

  // 3. Test Round: 5 people drop out mid-test, 1 opens duplicate tab
  await sendEv(room, host, 'host:next', {}, false); // test
  assert.equal(lastState(host).phase, 'test');

  for (let i = 0; i < 5; i++) {
    await room.webSocketClose(players[i + 2].ws);
    players[i + 2].ws.close();
  }
  assert.equal(lastState(adminWs).connectedCount, 32);

  // Duplicate tab replaces old tab cleanly
  const dupTab = await openWs(room);
  const dupAck = await sendEv(room, dupTab, 'join', { name: players[10].name, token: players[10].token });
  assert.equal(dupAck.ok, true);
  assert.ok(players[10].ws.sent.some((m) => m.ev === 'replaced'));
  players[10].ws = dupTab;

  // 4. Round 1: Mid-question dropout, reconnect with token, reclaim by name, emergency live edit, and Undo/Re-open!
  await sendEv(room, host, 'host:next', {}, false); // R1 intro
  await sendEv(room, host, 'host:next', {}, false); // R1 Q1 ask
  assert.equal(lastState(host).phase, 'ask');

  // Admin performs realtime emergency typo edit mid-question
  const curContent = (await getJson(room, '/api/admin/content?key=secret123')).body.content;
  curContent.rounds[1].questions[0].text = 'LIVE FIXED: Pagdating sa Sunday service, saang upuan unang napupuno?';
  const editRes = await postJson(room, '/api/admin/content', { key: 'secret123', content: curContent });
  assert.equal(editRes.status, 200);
  assert.equal(editRes.body.appliedLive, true);
  assert.equal(lastState(host).q.text, 'LIVE FIXED: Pagdating sa Sunday service, saang upuan unang napupuno?');
  assert.equal(lastState(jorenz.ws).q.text, 'LIVE FIXED: Pagdating sa Sunday service, saang upuan unang napupuno?');

  // 20 people answer, 2 of the offline ones reconnect by token & by name (cleared storage)
  for (let i = 0; i < 20; i++) {
    const p = players[i + 7];
    assert.equal((await sendEv(room, p.ws, 'answer', { optionId: i < 12 ? 'a' : 'b' })).ok, true);
  }
  // Reconnect offline player #2 via token + immediately answer
  const recTokenWs = await openWs(room);
  const rtAck = await sendEv(room, recTokenWs, 'join', { name: players[2].name, token: players[2].token });
  assert.equal(rtAck.ok, true);
  players[2].ws = recTokenWs;
  assert.equal((await sendEv(room, players[2].ws, 'answer', { optionId: 'a' })).ok, true);

  // Reclaim offline player #3 by name without token + immediately answer
  const recNameWs = await openWs(room);
  const rnAck = await sendEv(room, recNameWs, 'join', { name: players[3].name });
  assert.equal(rnAck.ok, true);
  assert.equal(rnAck.reclaimed, true);
  players[3].ws = recNameWs;
  assert.equal((await sendEv(room, players[3].ws, 'answer', { optionId: 'a' })).ok, true);

  // Reveal (manual Next only — alarm must not auto-advance)
  await room.alarm();
  assert.equal(lastState(host).phase, 'reveal');
  assert.equal(lastState(players[2].ws).you.score, 100);
  await room.alarm();
  assert.equal(lastState(host).phase, 'reveal');

  // Wi-Fi hiccup happened! Admin clicks Undo / Re-open Question -> scores roll back to 0!
  const reopen = await postJson(room, '/api/admin/action', { key: 'secret123', action: 'reopen' });
  assert.equal(reopen.status, 200);
  assert.equal(lastState(host).phase, 'ask');
  assert.equal(lastState(players[2].ws).you.score, 0);
  assert.equal(lastState(players[2].ws).you.streak, 0);

  // Everyone re-answers, then Durable Object hibernates mid-ask!
  assert.equal((await sendEv(room, players[2].ws, 'answer', { optionId: 'b' })).ok, true);
  assert.equal((await sendEv(room, players[3].ws, 'answer', { optionId: 'b' })).ok, true);
  room = ctx.hibernate(env);
  await room.ready;
  host = await openWs(room);
  adminWs = await openWs(room);
  await sendEv(room, host, 'host:hello', { key: 'secret123' });
  await sendEv(room, adminWs, 'host:hello', { key: 'secret123' });
  assert.equal(room.game.phase, 'ask');
  await room.alarm(); // reveal survives hibernation
  assert.equal(lastState(host).phase, 'reveal');
  assert.deepEqual(lastState(host).reveal.winners, ['b']);

  // 5. Jump to Round 2: test LATE-JOINING Roland, ONLINE Jorenz, MISSING Femy (override), ONLINE Ian, MISSING Mercy (skip)!
  await postJson(room, '/api/admin/action', { key: 'secret123', action: 'skipRound' }); // R2 intro
  assert.equal(lastState(host).round.n, 2);
  await postJson(room, '/api/admin/action', { key: 'secret123', action: 'next' }); // R2 Q1 (Roland - NOT joined yet!)
  assert.equal(lastState(host).phase, 'leader_pick');
  assert.equal(lastState(host).q.leaderName, 'Roland');
  assert.equal(lastState(host).q.leaderConnected, false);

  // Roland arrives LATE and joins right during leader_pick!
  const roland = await joinOne('Pastor Roland', 'roland');
  assert.equal(lastState(host).q.leaderConnected, true);
  assert.equal(lastState(roland.ws).isSpotlightLeader, true);
  assert.equal((await sendEv(room, roland.ws, 'answer', { optionId: 'c' })).leaderLocked, true);
  assert.equal(lastState(host).phase, 'ask');
  await room.alarm(); // reveal (0 crowd answers is safe, Roland still gets +150!)
  assert.equal(lastState(host).phase, 'reveal');
  assert.equal(lastState(roland.ws).you.score, 150);

  // R2 Q2 (Jorenz — reconnect his socket after hibernation & answer)
  await postJson(room, '/api/admin/action', { key: 'secret123', action: 'next' });
  assert.equal(lastState(host).phase, 'leader_pick');
  assert.equal(lastState(host).q.leaderName, 'Jorenz');
  const jWs = await openWs(room);
  await sendEv(room, jWs, 'join', { name: jorenz.name, token: jorenz.token });
  jorenz.ws = jWs;
  assert.equal((await sendEv(room, jorenz.ws, 'answer', { optionId: 'b' })).leaderLocked, true);
  await room.alarm();
  await postJson(room, '/api/admin/action', { key: 'secret123', action: 'next' });

  // R2 Q3 (Femy — MISSING! Admin uses Emergency Leader Override!)
  assert.equal(lastState(host).phase, 'leader_pick');
  assert.equal(lastState(host).q.leaderName, 'Femy');
  assert.equal(lastState(host).q.leaderConnected, false);
  const ov = await postJson(room, '/api/admin/action', { key: 'secret123', action: 'leaderOverride', optionId: 'd' });
  assert.equal(ov.status, 200);
  assert.equal(lastState(host).phase, 'ask');
  await room.alarm();
  assert.deepEqual(lastState(host).reveal.winners, ['d']);
  await postJson(room, '/api/admin/action', { key: 'secret123', action: 'next' });

  // R2 Q4 (Ian — reconnect & answer)
  assert.equal(lastState(host).phase, 'leader_pick');
  assert.equal(lastState(host).q.leaderName, 'Ian');
  const iWs = await openWs(room);
  await sendEv(room, iWs, 'join', { name: ian.name, token: ian.token });
  ian.ws = iWs;
  assert.equal((await sendEv(room, ian.ws, 'answer', { optionId: 'c' })).leaderLocked, true);
  await room.alarm();
  await postJson(room, '/api/admin/action', { key: 'secret123', action: 'next' });

  // R2 Q5 (Mercy — MISSING! Host skips cleanly!)
  assert.equal(lastState(host).phase, 'leader_pick');
  assert.equal(lastState(host).q.leaderName, 'Mercy');
  await postJson(room, '/api/admin/action', { key: 'secret123', action: 'next' }); // skips Mercy -> Q6 Roland!
  assert.equal(lastState(host).phase, 'leader_pick');
  assert.equal(lastState(host).q.leaderName, 'Roland');
  assert.equal((await sendEv(room, roland.ws, 'answer', { optionId: 'a' })).leaderLocked, true);
  await room.alarm();
  await postJson(room, '/api/admin/action', { key: 'secret123', action: 'next' }); // board after R2
  assert.equal(lastState(host).phase, 'board');

  // 6. Drop all players except Roland, Jorenz, and Ian -> only 3 connected players remain!
  for (const p of players) {
    if (![roland.pid, jorenz.pid, ian.pid].includes(p.pid)) {
      await room.webSocketClose(p.ws);
      p.ws.close();
    }
  }
  assert.equal(lastState(host).connectedCount, 3);
  // Round 3 with only 3 connected players -> safely draws 3 options
  await postJson(room, '/api/admin/action', { key: 'secret123', action: 'next' }); // R3 intro
  assert.equal(lastState(host).round.n, 3);
  await postJson(room, '/api/admin/action', { key: 'secret123', action: 'next' }); // R3 Q1
  assert.equal(lastState(host).phase, 'ask');
  assert.equal(lastState(host).q.options.length, 3, 'Should gracefully draw only the 3 connected players');

  // Skip to final podium and verify clean scores (no NaN, no negatives)
  await postJson(room, '/api/admin/action', { key: 'secret123', action: 'skipRound' });
  const finalSt = lastState(host);
  assert.equal(finalSt.phase, 'final');
  for (const p of finalSt.players) {
    assert.ok(Number.isFinite(p.score) && p.score >= 0, `Invalid score for ${p.name}: ${p.score}`);
  }

  console.log('✅ Real-World Chaos & Dropout Stress Test PASSED (40 players, dropouts, late leader, missing leaders, hibernation, live edit, undo/re-open)!');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
