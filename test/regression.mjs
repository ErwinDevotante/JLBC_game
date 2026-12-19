import { assert, MockCtx, PaskoRoomCore, env, openWs, sendEv, lastState, getJson, postJson } from './harness.mjs';
import { sanitizeContent, getContent } from '../src/content.js';

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

async function fresh(playerCount = 3, customEnv = env) {
  const ctx = new MockCtx();
  const room = new PaskoRoomCore(ctx, customEnv);
  await room.ready;
  const host = await openWs(room);
  assert.equal((await sendEv(room, host, 'host:hello', { key: customEnv.HOST_KEY || 'pasko2026' })).ok, true);
  const players = [];
  for (let i = 0; i < playerCount; i++) {
    const ws = await openWs(room);
    const ack = await sendEv(room, ws, 'join', { name: `P${i + 1}` });
    assert.equal(ack.ok, true);
    players.push({ ws, token: ack.token, pid: ack.you.pid, name: `P${i + 1}` });
  }
  return { ctx, room, host, players };
}

async function addLeader(room, key = 'secret123') {
  const meta = await getJson(room, `/api/leaders?key=${key}`);
  const answers = {};
  for (const q of meta.body.questions) answers[q.id] = q.options[0].id;
  const res = await postJson(room, '/api/leaders', { key, slot: 1, name: 'Pastor Joel', answers });
  assert.equal(res.status, 200);
}

async function toFirstQuestion(room, host) {
  await sendEv(room, host, 'host:next', {}, false); // test
  await sendEv(room, host, 'host:next', {}, false); // R1 intro
  await sendEv(room, host, 'host:next', {}, false); // R1 Q1 ask
  assert.equal(lastState(host).phase, 'ask');
}

async function main() {
  console.log('Running JTLB Fellowship v3.0 Regression Suite...');

  await test('double-press on host:next does not skip reveal', async () => {
    const cdEnv = { ...env, NEXT_COOLDOWN_MS: '1200' };
    const { room, host } = await fresh(2, cdEnv);
    room.lastNextAt = 0;
    await sendEv(room, host, 'host:next', {}, false); // test
    assert.equal(lastState(host).phase, 'test');
    // Immediate second press within cooldown should be ignored
    await sendEv(room, host, 'host:next', {}, false);
    assert.equal(lastState(host).phase, 'test');
  });

  await test('offline player can reclaim name without token; online player is protected', async () => {
    const { room, players } = await fresh(2);
    // Online duplicate rejected
    const intr = await openWs(room);
    const blocked = await sendEv(room, intr, 'join', { name: 'P1' });
    assert.equal(blocked.ok, false);
    assert.match(blocked.error, /already online/i);

    // Close P1 socket -> offline -> reclaim succeeds
    await room.webSocketClose(players[0].ws);
    players[0].ws.close();
    const recWs = await openWs(room);
    const ok = await sendEv(room, recWs, 'join', { name: 'P1' });
    assert.equal(ok.ok, true);
    assert.equal(ok.reclaimed, true);
    assert.notEqual(ok.token, players[0].token);
  });

  await test('old tab receives replaced event when same token reconnects on new tab', async () => {
    const { room, players } = await fresh(1);
    const newTab = await openWs(room);
    const ack = await sendEv(room, newTab, 'join', { token: players[0].token, name: 'P1' });
    assert.equal(ack.ok, true);
    assert.ok(players[0].ws.sent.some((m) => m.ev === 'replaced'));
  });

  await test('player can leave in lobby to rename/change icon, blocked once game starts', async () => {
    const { room, host, players } = await fresh(2);
    const leaveOk = await sendEv(room, players[0].ws, 'leave');
    assert.equal(leaveOk.ok, true);
    assert.equal(room.players.size, 1);

    await sendEv(room, host, 'host:next', {}, false); // test
    const leaveBlocked = await sendEv(room, players[1].ws, 'leave');
    assert.equal(leaveBlocked.ok, false);
  });

  await test('host:kickOffline and host:clearLobby work in lobby only', async () => {
    const { room, host, players } = await fresh(3);
    await room.webSocketClose(players[0].ws);
    players[0].ws.close();
    await sendEv(room, host, 'host:kickOffline', {}, false);
    assert.equal(room.players.size, 2);

    await sendEv(room, host, 'host:clearLobby', {}, false);
    assert.equal(room.players.size, 0);
    assert.ok(players[1].ws.sent.some((m) => m.ev === 'kicked'));
  });

  await test('invisible & bidi-override characters stripped from player names', async () => {
    const { room } = await fresh(0);
    const ws = await openWs(room);
    const blank = await sendEv(room, ws, 'join', { name: '\u200B\u202E\uFEFF   ' });
    assert.equal(blank.ok, false);

    const cleaned = await sendEv(room, ws, 'join', { name: 'A\u200Bna\u202E' });
    assert.equal(cleaned.ok, true);
    assert.equal(cleaned.you.name, 'Ana');
  });

  await test('sanitizeContent enforces unique IDs and safe option fallbacks', async () => {
    const def = getContent(env);
    const raw = structuredClone(def);
    raw.rounds[1].questions = [
      { id: 'dup', text: 'First?', options: [{ id: 'a', text: 'One' }, { id: 'b', text: 'Two' }] },
      { id: 'dup', text: 'Second?', options: [{ id: 'a', text: 'Only one' }] }
    ];
    const clean = sanitizeContent(raw, def);
    assert.notEqual(clean.rounds[1].questions[0].id, clean.rounds[1].questions[1].id);
    assert.ok(clean.rounds[1].questions[1].options.length >= 2);
  });

  await test('mid-game content edit uses snapshot, survives hibernation, and defers revalidateLeaders', async () => {
    const { ctx, room, host } = await fresh(2);
    await addLeader(room);
    await toFirstQuestion(room, host);
    const origQ = lastState(host).q.text;

    // Edit R1 Q1 & R2 questions mid-game
    const cur = (await getJson(room, '/api/admin/content?key=secret123')).body.content;
    cur.rounds[1].questions[0].text = 'EDITED MID-GAME QUESTION';
    cur.rounds[2].questions = [{ id: 'brand_new_l', text: 'New {LEADER}?', options: [{ id: 'a', text: 'X' }, { id: 'b', text: 'Y' }] }];
    const saveRes = await postJson(room, '/api/admin/content', { key: 'secret123', content: cur });
    assert.equal(saveRes.status, 200);
    assert.equal(saveRes.body.inGame, true);

    // Active game still uses snapshot & leader answers intact
    assert.equal(room.liveContent.rounds[1].questions[0].text, origQ);
    assert.ok(Object.keys(room.leadersData.slots[0].answers).length > 0);

    // Hibernation preserves snapshot
    const room2 = ctx.hibernate(env);
    await room2.ready;
    assert.equal(room2.liveContent.rounds[1].questions[0].text, origQ);

    // Reset clears snapshot and runs revalidateLeaders against new R2 questions
    const host2 = await openWs(room2);
    await sendEv(room2, host2, 'host:hello', { key: 'secret123' });
    await sendEv(room2, host2, 'host:reset', {}, false);
    assert.equal(room2.liveContent.rounds[1].questions[0].text, 'EDITED MID-GAME QUESTION');
    assert.equal(Object.keys(room2.leadersData.slots[0].answers).length, 0);
  });

  await test('rate limiting (429) on bad keys and reset on valid key + WS host:hello limit', async () => {
    const { room } = await fresh(0);
    for (let i = 0; i < 8; i++) {
      const r = await getJson(room, '/api/admin/content?key=bad');
      assert.equal(r.status, 401);
    }
    const blocked = await getJson(room, '/api/admin/content?key=bad');
    assert.equal(blocked.status, 429);

    // Separate WS brute-force bucket
    const ws = await openWs(room);
    for (let i = 0; i < 8; i++) {
      const a = await sendEv(room, ws, 'host:hello', { key: 'nope' });
      assert.equal(a.ok, false);
    }
    const wsBlocked = await sendEv(room, ws, 'host:hello', { key: 'secret123' });
    assert.equal(wsBlocked.ok, false);
    assert.equal(wsBlocked.rateLimited, true);
  });

  await test('separate leaderKey cannot access host/admin; defaultKeyWarn shown when HOST_KEY unset', async () => {
    const noKeyEnv = { QUESTION_SECONDS: '20', REVEAL_SECONDS: '8', NEXT_COOLDOWN_MS: '0' };
    const { room, host } = await fresh(0, noKeyEnv);
    assert.equal(lastState(host).defaultKeyWarn, true);

    const adm = await getJson(room, '/api/admin/content?key=pasko2026');
    const lk = adm.body.leaderKey;
    assert.ok(lk && lk !== 'pasko2026');

    // leaderKey works on /api/leaders
    assert.equal((await getJson(room, `/api/leaders?key=${lk}`)).status, 200);
    // leaderKey rejected on /api/admin/content and host:hello
    assert.equal((await getJson(room, `/api/admin/content?key=${lk}`)).status, 401);
    const badHost = await openWs(room);
    assert.equal((await sendEv(room, badHost, 'host:hello', { key: lk })).ok, false);
  });

  await test('host:addTime (+10s) works both active and paused', async () => {
    const { room, host } = await fresh(2);
    await toFirstQuestion(room, host);
    const d1 = lastState(host).deadline;
    await sendEv(room, host, 'host:addTime', {}, false);
    assert.ok(lastState(host).deadline >= d1 + 9500);

    await sendEv(room, host, 'host:pause', {}, false);
    const p1 = room.game.pausedRemaining;
    await sendEv(room, host, 'host:addTime', {}, false);
    assert.ok(room.game.pausedRemaining >= p1 + 9500);
  });

  await test('host:skipRound jumps cleanly to next round or final and clears alarm', async () => {
    const { room, host } = await fresh(3);
    await addLeader(room);
    await toFirstQuestion(room, host);
    assert.equal(lastState(host).round.n, 1);

    await sendEv(room, host, 'host:skipRound', {}, false);
    assert.equal(lastState(host).phase, 'intro');
    assert.equal(lastState(host).round.n, 2);
    assert.equal(room.ctx.alarmTs, null);

    await sendEv(room, host, 'host:next', {}, false); // R2 Q1
    await sendEv(room, host, 'host:skipRound', {}, false);
    assert.equal(lastState(host).phase, 'intro');
    assert.equal(lastState(host).round.n, 3);

    await sendEv(room, host, 'host:skipRound', {}, false);
    assert.equal(lastState(host).phase, 'final');
    assert.equal(room.ctx.alarmTs, null);
  });

  await test('reactPhoto validates JPEG/size, rate-limits, and respects host:togglePhotos', async () => {
    const { room, host, players } = await fresh(1);
    const badType = await sendEv(room, players[0].ws, 'reactPhoto', { img: 'data:image/png;base64,AAA' });
    assert.equal(badType.ok, false);

    const tooBig = await sendEv(room, players[0].ws, 'reactPhoto', { img: 'data:image/jpeg;base64,' + 'A'.repeat(50000) });
    assert.equal(tooBig.ok, false);

    const ok = await sendEv(room, players[0].ws, 'reactPhoto', { img: 'data:image/jpeg;base64,AAAA' });
    assert.equal(ok.ok, true);

    // Rate limit within 4s
    const spam = await sendEv(room, players[0].ws, 'reactPhoto', { img: 'data:image/jpeg;base64,BBBB' });
    assert.equal(spam.ok, false);

    // Host toggles photos off
    await sendEv(room, host, 'host:togglePhotos', {}, false);
    assert.equal(lastState(host).photoReactsEnabled, false);
    room.lastPhotoAt.clear();
    const paused = await sendEv(room, players[0].ws, 'reactPhoto', { img: 'data:image/jpeg;base64,CCCC' });
    assert.equal(paused.ok, false);
  });

  await test('during ask, normal answer broadcasts only to host (saves fan-out)', async () => {
    const { room, host, players } = await fresh(3);
    await toFirstQuestion(room, host);
    const p1Before = players[1].ws.sent.length;
    const hBefore = host.sent.length;
    // P1 answers (1 of 3 -> deadline not shortened)
    await sendEv(room, players[0].ws, 'answer', { optionId: lastState(host).q.options[0].id });
    assert.ok(host.sent.length > hBefore, 'host should receive updated answeredCount');
    assert.equal(players[1].ws.sent.length, p1Before, 'other players should not get redundant broadcast');
  });

  console.log(`\n✅ All ${passed} regression tests passed!`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
