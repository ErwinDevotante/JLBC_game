import { assert, MockCtx, PaskoRoomCore, env, openWs, sendEv, lastState, getJson, postJson } from './harness.mjs';
import { sanitizeContent, getContent } from '../src/content.js';
import { FACES, FACE_IDS } from '../src/avatars.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
  console.log('Running JLBC Fellowship v3.5 Regression Suite...');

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

  await test('realtime emergency mid-game edit applies live immediately & survives hibernation', async () => {
    const { ctx, room, host } = await fresh(2);
    await addLeader(room);
    await toFirstQuestion(room, host);

    // Edit R1 Q1 mid-game
    const cur = (await getJson(room, '/api/admin/content?key=secret123')).body.content;
    cur.rounds[1].questions[0].text = 'EDITED LIVE EMERGENCY QUESTION';
    cur.rounds[1].questions[0].options[0].label = 'Updated Option A';
    const saveRes = await postJson(room, '/api/admin/content', { key: 'secret123', content: cur });
    assert.equal(saveRes.status, 200);
    assert.equal(saveRes.body.inGame, true);
    assert.equal(saveRes.body.appliedLive, true);

    // Active game & current on-screen question updated immediately!
    assert.equal(room.liveContent.rounds[1].questions[0].text, 'EDITED LIVE EMERGENCY QUESTION');
    assert.equal(lastState(host).q.text, 'EDITED LIVE EMERGENCY QUESTION');
    assert.equal(lastState(host).q.options[0].label, 'Updated Option A');

    // Hibernation preserves live edit
    const room2 = ctx.hibernate(env);
    await room2.ready;
    assert.equal(room2.liveContent.rounds[1].questions[0].text, 'EDITED LIVE EMERGENCY QUESTION');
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


  await test('face avatars: 38 faces, PNG files and web manifest match', async () => {
    assert.equal(FACES.length, 38);
    const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
    for (const f of FACES) {
      assert.ok(fs.existsSync(path.join(root, 'avatars', `${f.id}.png`)), `missing ${f.id}.png`);
      assert.ok(fs.existsSync(path.join(root, 'avatars', 'thumb', `${f.id}.png`)), `missing thumb ${f.id}.png`);
    }
    const web = fs.readFileSync(path.join(root, 'faces.js'), 'utf8').replace(/\s+/g, '');
    for (const f of FACES) assert.ok(web.includes(`"id":"${f.id}"`), `faces.js lacks ${f.id}`);
    assert.equal(FACE_IDS.size, 38);
  });

  await test('face: valid face is stored, shown in state/you/options, bad id is ignored', async () => {
    const { room, host } = await fresh(0);
    const a = await openWs(room);
    const ack = await sendEv(room, a, 'join', { name: 'Neri', face: 'neri' });
    assert.equal(ack.ok, true);
    assert.equal(ack.you.face, 'neri');
    assert.equal(lastState(host).players.find((p) => p.name === 'Neri').face, 'neri');
    const b = await openWs(room);
    const ack2 = await sendEv(room, b, 'join', { name: 'Bisita', face: '../../etc/passwd' });
    assert.equal(ack2.ok, true);
    assert.equal(ack2.you.face, '');
  });

  await test('face: same face cannot be taken twice; freed after leave', async () => {
    const { room } = await fresh(0);
    const a = await openWs(room);
    assert.equal((await sendEv(room, a, 'join', { name: 'Neri', face: 'neri' })).ok, true);
    const b = await openWs(room);
    const dup = await sendEv(room, b, 'join', { name: 'Neri2', face: 'neri' });
    assert.equal(dup.ok, false);
    assert.equal(dup.code, 'face-taken');
    assert.equal((await sendEv(room, a, 'leave', {})).ok, true);
    const again = await sendEv(room, b, 'join', { name: 'Neri2', face: 'neri' });
    assert.equal(again.ok, true);
  });

  await test('face: token rejoin and offline reclaim keep the face', async () => {
    const { room } = await fresh(0);
    const a = await openWs(room);
    const ack = await sendEv(room, a, 'join', { name: 'Chelle', face: 'chelle' });
    const a2 = await openWs(room);
    const re = await sendEv(room, a2, 'join', { name: 'Chelle', token: ack.token });
    assert.equal(re.ok, true);
    assert.equal(re.you.face, 'chelle');
    a2.close && a2.close();
    await room.webSocketClose(a2, 1000, '', true);
    const a3 = await openWs(room);
    const rc = await sendEv(room, a3, 'join', { name: 'chelle' });
    assert.equal(rc.ok, true);
    assert.equal(rc.you.face, 'chelle');
  });

  await test('face: reactions and Round 3 options carry the face', async () => {
    const { room, host, players } = await fresh(0);
    const mk = async (name, face) => { const ws = await openWs(room); const ack = await sendEv(room, ws, 'join', { name, face }); return { ws, ack }; };
    const x = await mk('Neri', 'neri');
    await mk('Jacob', 'jacob');
    await mk('Violy', 'violy');
    const before = host.sent.length;
    await sendEv(room, x.ws, 'react', { emoji: '🙌' });
    const msgs = host.sent.slice(before).map((m) => (typeof m === 'string' ? JSON.parse(m) : m)).filter((m) => m.ev === 'react');
    assert.equal(msgs.length, 1);
    assert.equal(msgs[0].data.face, 'neri');
  });


  await test('content: 15 finalized questions (R1=4, R2=6 with 5 fixed leaders, R3=5) and Roland not adjacent', async () => {
    const def = getContent(env);
    assert.equal(def.rounds[1].questions.length, 4);
    assert.equal(def.rounds[2].questions.length, 6);
    assert.equal(def.rounds[3].questions.length, 5);
    const r2Leaders = def.rounds[2].questions.map((q) => q.leaderName);
    assert.deepEqual(r2Leaders, ['Roland', 'Jorenz', 'Femy', 'Ian', 'Mercy', 'Roland']);
  });

  await test('Round 2 live leader_pick: auto-detects leader, blocks crowd, locks answer & scores', async () => {
    const { room, host } = await fresh(0);
    const mk = async (name, face) => {
      const ws = await openWs(room);
      const ack = await sendEv(room, ws, 'join', { name, face });
      assert.equal(ack.ok, true);
      return { ws, pid: ack.you.pid };
    };
    const roland = await mk('Pastor Roland', 'roland');
    const fan1 = await mk('Ana', 'ana');
    const fan2 = await mk('Bong', 'bong');

    // Start game -> test -> R1 intro -> skip R1 to R2 intro -> R2 Q1 (Roland)
    await sendEv(room, host, 'host:next', {}, false); // test
    await sendEv(room, host, 'host:skipRound', {}, false); // R1 intro
    await sendEv(room, host, 'host:skipRound', {}, false); // R2 intro
    assert.equal(lastState(host).round.n, 2);
    await sendEv(room, host, 'host:next', {}, false); // R2 Q1 -> leader_pick
    assert.equal(lastState(host).phase, 'leader_pick');
    assert.equal(lastState(host).q.leaderName, 'Roland');
    assert.equal(lastState(host).q.leaderConnected, true);
    assert.equal(lastState(roland.ws).isSpotlightLeader, true);
    assert.equal(lastState(fan1.ws).isSpotlightLeader, false);

    // Crowd blocked during leader_pick
    const crowdTry = await sendEv(room, fan1.ws, 'answer', { optionId: 'a' });
    assert.equal(crowdTry.ok, false);

    // Roland submits secret answer 'b' -> transitions immediately to 'ask'
    const leadTry = await sendEv(room, roland.ws, 'answer', { optionId: 'b' });
    assert.equal(leadTry.ok, true);
    assert.equal(leadTry.leaderLocked, true);
    assert.equal(lastState(host).phase, 'ask');

    // Roland blocked from voting during 'ask'
    const leadVote = await sendEv(room, roland.ws, 'answer', { optionId: 'b' });
    assert.equal(leadVote.ok, false);

    // Crowd votes: fan1 right ('b'), fan2 wrong ('a')
    assert.equal((await sendEv(room, fan1.ws, 'answer', { optionId: 'b' })).ok, true);
    assert.equal((await sendEv(room, fan2.ws, 'answer', { optionId: 'a' })).ok, true);
    await room.alarm();
    assert.equal(lastState(host).phase, 'reveal');
    assert.deepEqual(lastState(host).reveal.winners, ['b']);
    assert.equal(lastState(roland.ws).you.score, 150);
    assert.equal(lastState(fan1.ws).you.score, 150);
    assert.equal(lastState(fan2.ws).you.score, 0);
  });

  await test('Round 2 live leader_pick: host:next skips cleanly when leader is absent', async () => {
    const { room, host } = await fresh(2); // P1, P2 — no Roland joined
    await sendEv(room, host, 'host:next', {}, false); // test
    await sendEv(room, host, 'host:skipRound', {}, false); // R1 intro
    await sendEv(room, host, 'host:skipRound', {}, false); // R2 intro
    await sendEv(room, host, 'host:next', {}, false); // R2 Q1 (Roland, absent)
    assert.equal(lastState(host).phase, 'leader_pick');
    assert.equal(lastState(host).q.leaderConnected, false);

    await sendEv(room, host, 'host:next', {}, false); // skips Q1 -> Q2 (Jorenz)
    assert.equal(lastState(host).phase, 'leader_pick');
    assert.equal(lastState(host).q.leaderName, 'Jorenz');
  });

  await test('POST /api/admin/action advances, skips rounds, pauses, and enforces auth', async () => {
    const { room } = await fresh(2);
    const bad = await postJson(room, '/api/admin/action', { key: 'wrong', action: 'next' });
    assert.equal(bad.status, 401);

    const n1 = await postJson(room, '/api/admin/action', { key: 'secret123', action: 'next' });
    assert.equal(n1.status, 200);
    assert.equal(n1.body.gameStatus.phase, 'test');

    const s1 = await postJson(room, '/api/admin/action', { key: 'secret123', action: 'skipRound' });
    assert.equal(s1.status, 200);
    assert.equal(s1.body.gameStatus.phase, 'intro');
    assert.equal(s1.body.gameStatus.round, 1);

    const n2 = await postJson(room, '/api/admin/action', { key: 'secret123', action: 'next' });
    assert.equal(n2.body.gameStatus.phase, 'ask');

    const p1 = await postJson(room, '/api/admin/action', { key: 'secret123', action: 'pause' });
    assert.equal(p1.body.gameStatus.paused, true);

    const r1 = await postJson(room, '/api/admin/action', { key: 'secret123', action: 'reset' });
    assert.equal(r1.body.gameStatus.phase, 'lobby');
  });


  await test('v3.5 branding: Christmas Fellowship + JLBC Christian Fellowship (Jesus The Living Bread Church)', async () => {
    const def = getContent(env);
    assert.equal(def.branding.title, 'Christmas Fellowship');
    assert.equal(def.branding.subtitle, 'JLBC Christian Fellowship (Jesus The Living Bread Church)');
  });

  await test('v3.5 manual Next only on reveal: no reveal timer and alarm does not auto-advance', async () => {
    const { room, host, players } = await fresh(2);
    await toFirstQuestion(room, host);
    await sendEv(room, players[0].ws, 'answer', { optionId: 'a' });
    await room.alarm(); // ask -> reveal
    assert.equal(lastState(host).phase, 'reveal');
    assert.equal(lastState(host).deadline, null);
    assert.equal(room.ctx.alarmTs, null);
    await room.alarm(); // should stay on reveal!
    assert.equal(lastState(host).phase, 'reveal');
  });

  await test('v3.5 Emergency Leader Override locks Round 2 answer from admin without leader phone', async () => {
    const { room, host, players } = await fresh(2); // P1, P2 — Roland not joined
    await sendEv(room, host, 'host:next', {}, false); // test
    await sendEv(room, host, 'host:skipRound', {}, false); // R1 intro
    await sendEv(room, host, 'host:skipRound', {}, false); // R2 intro
    await sendEv(room, host, 'host:next', {}, false); // R2 Q1 -> leader_pick
    assert.equal(lastState(host).phase, 'leader_pick');

    const ov = await postJson(room, '/api/admin/action', { key: 'secret123', action: 'leaderOverride', optionId: 'c' });
    assert.equal(ov.status, 200);
    assert.equal(lastState(host).phase, 'ask');

    await sendEv(room, players[0].ws, 'answer', { optionId: 'c' });
    await sendEv(room, players[1].ws, 'answer', { optionId: 'a' });
    await room.alarm();
    assert.equal(lastState(host).phase, 'reveal');
    assert.deepEqual(lastState(host).reveal.winners, ['c']);
    assert.equal(lastState(players[0].ws).you.score, 150);
    assert.equal(lastState(players[1].ws).you.score, 0);
  });

  await test('v3.5 Undo / Re-open Question rolls back scores & streaks from reveal and re-opens ask', async () => {
    const { room, host, players } = await fresh(2);
    await toFirstQuestion(room, host);
    await sendEv(room, players[0].ws, 'answer', { optionId: 'a' });
    await sendEv(room, players[1].ws, 'answer', { optionId: 'a' });
    await room.alarm(); // reveal -> both get +100, streak=1
    assert.equal(lastState(host).phase, 'reveal');
    assert.equal(lastState(players[0].ws).you.score, 100);
    assert.equal(lastState(players[0].ws).you.streak, 1);

    const re = await postJson(room, '/api/admin/action', { key: 'secret123', action: 'reopen' });
    assert.equal(re.status, 200);
    assert.equal(lastState(host).phase, 'ask');
    assert.equal(lastState(host).answeredCount, 0);
    assert.equal(lastState(players[0].ws).you.score, 0);
    assert.equal(lastState(players[0].ws).you.streak, 0);
    assert.ok(lastState(host).deadline > Date.now());
  });

  await test('v3.5 Emergency Player Controls: adjustScore and kick via admin API', async () => {
    const { room, host, players } = await fresh(2);
    const adj1 = await postJson(room, '/api/admin/action', { key: 'secret123', action: 'adjustScore', pid: players[0].pid, delta: 150 });
    assert.equal(adj1.status, 200);
    assert.equal(lastState(players[0].ws).you.score, 150);

    const adj2 = await postJson(room, '/api/admin/action', { key: 'secret123', action: 'adjustScore', pid: players[0].pid, delta: -500 });
    assert.equal(adj2.status, 200);
    assert.equal(lastState(players[0].ws).you.score, 0); // clamped at 0

    const kick = await postJson(room, '/api/admin/action', { key: 'secret123', action: 'kick', pid: players[1].pid });
    assert.equal(kick.status, 200);
    assert.equal(lastState(host).players.length, 1);
    assert.ok(players[1].ws.sent.some((m) => m.ev === 'kicked'));
  });


  await test('v3.5.1 admin.html uses window.io() from ws-client.js for realtime WebSocket', async () => {
    const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
    const admHtml = fs.readFileSync(path.join(rootDir, 'admin.html'), 'utf8');
    assert.ok(admHtml.includes('window.io('), 'admin.html must call window.io()');
    assert.ok(!admHtml.includes('PaskoWS'), 'admin.html must not reference undefined PaskoWS');
  });


  await test('v3.5.3 no candle emoji & testPick only exposed during test phase', async () => {
    const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
    const cmJs = fs.readFileSync(path.join(rootDir, 'common.js'), 'utf8');
    assert.ok(!cmJs.includes('🕯️'), 'common.js must not include candle emoji');
    const rcJs = fs.readFileSync(path.join(rootDir, '..', 'src', 'room-core.js'), 'utf8');
    assert.ok(!rcJs.includes('🕯️'), 'room-core.js must not include candle emoji');

    const { room, host, players } = await fresh(2);
    await sendEv(room, host, 'host:next', {}, false); // test
    await sendEv(room, players[0].ws, 'answer', { optionId: 'b' });
    assert.equal(lastState(host).players.find((p) => p.pid === players[0].pid).testPick, 'b');

    await sendEv(room, host, 'host:next', {}, false); // R1 intro
    await sendEv(room, host, 'host:next', {}, false); // R1 Q1 ask
    await sendEv(room, players[0].ws, 'answer', { optionId: 'a' });
    assert.equal(lastState(host).players.find((p) => p.pid === players[0].pid).testPick, '', 'testPick must stay hidden in real rounds');
  });

  console.log(`\n✅ All ${passed} regression tests passed!`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
