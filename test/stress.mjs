// Seeded random-walk stress test. Fires thousands of random player / host / admin / lifecycle
// operations at the room core and checks invariants after EVERY step.
// Usage: node test/stress.mjs [seeds=25] [steps=1500]
import { assert, MockCtx, PaskoRoomCore, env, openWs, sendEv, postJson, getJson } from './harness.mjs';
import { FACES } from '../src/avatars.js';

const SEEDS = Number(process.argv[2] || 25);
const STEPS = Number(process.argv[3] || 1500);
const PHASES = new Set(['lobby', 'test', 'intro', 'leader_pick', 'ask', 'reveal', 'board', 'awards', 'final', 'party']);

function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const errors = [];
const origErr = console.error;
console.error = (...a) => { errors.push(a.map(String).join(' ').slice(0, 300)); };

function checkInvariants(room, ctx, ctxLabel) {
  const g = room.game; if (g.round === 4) globalThis.__r4 = (globalThis.__r4 || 0) + 1;
  assert.ok(PHASES.has(g.phase), `${ctxLabel}: bad phase ${g.phase}`);
  for (const p of room.players.values()) {
    assert.ok(Number.isFinite(p.score) && p.score >= 0, `${ctxLabel}: bad score ${p.score} for ${p.name}`);
    assert.ok(Number.isFinite(p.roundGain), `${ctxLabel}: bad roundGain ${p.roundGain}`);
    assert.ok(typeof p.name === 'string' && p.name.length > 0 && p.name.length <= 24, `${ctxLabel}: bad name ${JSON.stringify(p.name)}`);
  }
  for (const pid of g.answers.keys()) assert.ok(room.players.has(pid), `${ctxLabel}: answer from unknown pid ${pid}`);
  if (g.tbContenders) for (const id of g.tbContenders) assert.ok(typeof id === 'string', `${ctxLabel}: bad tbContender`);
  if (g.phase === 'ask' && g.round === 4) assert.ok(g.cur && g.cur.mode === 'trivia' && g.cur.correctId, `${ctxLabel}: R4 question not trivia`);
  if (g.paused) assert.equal(g.phase, 'ask', `${ctxLabel}: paused outside ask (${g.phase})`);
  const timerShouldRun = g.phase === 'ask' && !g.paused;
  assert.equal(!!g.deadline, timerShouldRun, `${ctxLabel}: deadline=${g.deadline} phase=${g.phase} paused=${g.paused}`);
  assert.equal(ctx.alarmTs !== null, timerShouldRun, `${ctxLabel}: alarm=${ctx.alarmTs} phase=${g.phase} paused=${g.paused}`);
  if (g.phase !== 'lobby') assert.ok(g.stepIndex >= 0 && g.stepIndex < g.steps.length, `${ctxLabel}: stepIndex ${g.stepIndex}/${g.steps.length}`);
  if (g.phase === 'reveal') assert.ok(g.reveal && g.cur, `${ctxLabel}: reveal without data`);
  if (g.phase === 'ask' || g.phase === 'leader_pick') assert.ok(g.cur && Array.isArray(g.cur.options) && g.cur.options.length >= 2, `${ctxLabel}: ${g.phase} without question`);
  if (g.phase === 'ask' && g.cur.mode === 'leader') assert.ok(g.cur.truthId && g.cur.options.some((o) => o.id === g.cur.truthId), `${ctxLabel}: leader ask w/o valid truthId`);
  const faces = [...room.players.values()].map((p) => p.face).filter(Boolean);
  assert.equal(new Set(faces).size, faces.length, `${ctxLabel}: duplicate face in use`);
  const names = [...room.players.values()].map((p) => p.name.toLowerCase());
  assert.equal(new Set(names).size, names.length, `${ctxLabel}: duplicate player name`);
  const json = JSON.stringify(room.publicState());
  assert.ok(!/NaN|Infinity/.test(json), `${ctxLabel}: NaN/Infinity in public state`);
  for (const p of JSON.parse(json).players) assert.ok(typeof p.score === 'number', `${ctxLabel}: score serialised as ${p.score}`);
}

async function runSeed(seed) {
  const R = rng(seed);
  const pick = (arr) => arr[Math.floor(R() * arr.length)];
  const ctx = new MockCtx();
  let room = new PaskoRoomCore(ctx, env);
  await room.ready;
  const host = await openWs(room);
  await sendEv(room, host, 'host:hello', { key: env.HOST_KEY });
  const clients = []; // { ws, name, token, pid, face }
  const leaderNames = ['Roland', 'Jorenz', 'Femy', 'Ian', 'Mercy'];
  const namePool = [...leaderNames, ...FACES.map((f) => f.name), 'Guest A', 'Guest B', 'Ate Maria', 'Mercy Grace', '😀', 'x'];
  const log = [];
  const sock = async () => openWs(room);

  const ops = {
    async tbLaunch() { await postJson(room, '/api/admin/action', { key: 'secret123', action: 'launchTiebreak' }); },
    async tbEnd() { await postJson(room, '/api/admin/action', { key: 'secret123', action: 'endTiebreak' }); },
    async tbScoreTie() { const ps = [...room.players.values()]; if (ps.length >= 2) { const v = 400 + Math.floor(R() * 3) * 50; ps[0].score = v; ps[1].score = v; } },
    async join() {
      const name = pick(namePool); const face = R() < 0.6 ? pick(FACES).id : '';
      const ws = await sock(); const ack = await sendEv(room, ws, 'join', { name, face });
      if (ack && ack.ok) clients.push({ ws, name, token: ack.token, pid: ack.you.pid });
      else ws.close();
    },
    async rejoinToken() {
      const c = pick(clients); if (!c) return;
      const ws = await sock(); const ack = await sendEv(room, ws, 'join', { name: c.name, token: c.token });
      if (ack && ack.ok) { c.ws = ws; c.token = ack.token; c.pid = ack.you.pid; }
    },
    async dropSocket() { const c = pick(clients); if (!c || c.ws.closed) return; await room.webSocketClose(c.ws); c.ws.close(); },
    async errorSocket() { const c = pick(clients); if (!c || c.ws.closed) return; await room.webSocketClose(c.ws); },
    async leave() { const c = pick(clients); if (!c) return; await sendEv(room, c.ws, 'leave'); },
    async answer() {
      const c = pick(clients); if (!c || c.ws.closed) return;
      const opts = room.game.cur && room.game.cur.options ? room.game.cur.options : [{ id: 'a' }];
      const id = R() < 0.1 ? 'zzz' : pick(opts).id;
      await sendEv(room, c.ws, 'answer', { optionId: id });
    },
    async answerAll() {
      for (const c of clients) { if (c.ws.closed) continue; const opts = room.game.cur && room.game.cur.options ? room.game.cur.options : [{ id: 'a' }]; await sendEv(room, c.ws, 'answer', { optionId: pick(opts).id }); }
    },
    async react() { const c = pick(clients); if (c && !c.ws.closed) await sendEv(room, c.ws, 'react', { emoji: '🙌' }, false); },
    async photo() { const c = pick(clients); if (c && !c.ws.closed) await sendEv(room, c.ws, 'reactPhoto', { img: 'data:image/jpeg;base64,AAAA' }); },
    async hostNext() { await sendEv(room, host, 'host:next', {}, false); },
    async hostNext2() { await sendEv(room, host, 'host:next', {}, false); await sendEv(room, host, 'host:next', {}, false); },
    async pause() { await sendEv(room, host, 'host:pause', {}, false); },
    async addTime() { await sendEv(room, host, 'host:addTime', {}, false); },
    async skipRound() { await sendEv(room, host, 'host:skipRound', {}, false); },
    async reopen() { await sendEv(room, host, 'host:reopen', {}, false); },
    async override() { const o = room.game.cur && room.game.cur.options ? pick(room.game.cur.options).id : 'a'; await sendEv(room, host, 'host:leaderOverride', { optionId: o }, false); },
    async adjust() { const c = pick(clients); if (c) await sendEv(room, host, 'host:adjustScore', { pid: c.pid, delta: pick([-500, -50, 50, 100, 1e308, -1e308]) }, false); },
    async kick() { const c = pick(clients); if (c) await sendEv(room, host, 'host:kick', { pid: c.pid }, false); },
    async kickOffline() { await sendEv(room, host, 'host:kickOffline', {}, false); },
    async clearLobby() { if (R() < 0.3) await sendEv(room, host, 'host:clearLobby', {}, false); },
    async reset() { if (R() < 0.35) await sendEv(room, host, 'host:reset', {}, false); },
    async togglePhotos() { await sendEv(room, host, 'host:togglePhotos', {}, false); },
    async alarm() { if (ctx.alarmTs !== null) { ctx.alarmTs = null; await room.alarm(); } },
    async hibernate() { room = ctx.hibernate(env); await room.ready; },
    async editContent() {
      const c = structuredClone(room.content);
      const rn = pick([1, 2, 3]);
      const mode = pick(['drop', 'shrink', 'rename', 'empty', 'garbage', 'timer']);
      if (mode === 'drop') c.rounds[rn].questions.splice(Math.floor(R() * c.rounds[rn].questions.length), 1);
      if (mode === 'shrink') c.rounds[rn].questions = c.rounds[rn].questions.slice(0, 1);
      if (mode === 'rename' && rn === 2) c.rounds[2].questions.forEach((q) => { q.leaderName = pick(namePool); q.leaderFace = q.leaderName.toLowerCase(); });
      if (mode === 'empty') c.rounds[rn].questions = [];
      if (mode === 'timer') c.settings.questionSeconds = pick([5, 20, 120]);
      const body = mode === 'garbage' ? pick([null, [], 'x', { rounds: 5 }, { rounds: { 1: { questions: [null, 5, 'x', { text: 'ok' }] } } }]) : c;
      await postJson(room, '/api/admin/content', { key: env.HOST_KEY, content: body });
    },
    async adminAction() {
      const a = pick(['next', 'pause', 'addTime', 'skipRound', 'reopen', 'reset', 'leaderOverride']);
      const o = room.game.cur && room.game.cur.options ? pick(room.game.cur.options).id : 'a';
      await postJson(room, '/api/admin/action', { key: env.HOST_KEY, action: a, optionId: o });
    },
    async announce() { await postJson(room, '/api/admin/action', { key: env.HOST_KEY, action: pick(['announce', 'announce', 'clearAnnounce', 'callLeaders']), text: pick(['Hi', '<b>x</b>', '', 'a'.repeat(500)]), seconds: pick([1, 15, 9999, -3, 'x']) }); },
    async undo() { await postJson(room, '/api/admin/action', { key: env.HOST_KEY, action: 'undo' }); },
    async clearBackups() { await postJson(room, '/api/admin/action', { key: env.HOST_KEY, action: 'clearBackups', slot: pick([null, 1, 3, 9, 'x']) }); },
    async roundTrip() {
      const exp = await getJson(room, `/api/admin/export?key=${env.HOST_KEY}`);
      assert.equal(exp.status, 200);
      const r = await postJson(room, '/api/admin/import', { key: env.HOST_KEY, data: JSON.parse(JSON.stringify(exp.body)) });
      assert.equal(r.status, 200, 'round-trip import failed: ' + JSON.stringify(r.body));
    },
    async leaderSave() { await postJson(room, '/api/leaders', { key: env.HOST_KEY, slot: 1 + Math.floor(R() * 5), name: pick(leaderNames), answers: Object.fromEntries(room.content.rounds[2].questions.map((q) => [q.id, pick(q.options).id])) }); },
  };
  // weights: lots of joins + answers + host:next so we traverse the whole game repeatedly
  const weighted = [
    ['join', 8], ['rejoinToken', 4], ['dropSocket', 5], ['errorSocket', 1], ['leave', 2], ['answer', 14], ['answerAll', 5], ['react', 2], ['photo', 1],
    ['hostNext', 14], ['hostNext2', 2], ['pause', 3], ['addTime', 2], ['skipRound', 1], ['reopen', 2], ['override', 3], ['adjust', 2], ['kick', 2],
    ['kickOffline', 1], ['clearLobby', 1], ['reset', 1], ['togglePhotos', 1], ['alarm', 7], ['hibernate', 3], ['editContent', 3], ['adminAction', 3], ['leaderSave', 2], ['announce', 2], ['undo', 2], ['clearBackups', 1], ['roundTrip', 2],
  ];
  const bag = weighted.flatMap(([k, w]) => Array(w).fill(k));
  const phasesSeen = new Set();
  for (let i = 0; i < STEPS; i++) {
    const op = pick(bag);
    log.push(op); if (log.length > 12) log.shift();
    try {
      await ops[op]();
      checkInvariants(room, ctx, `seed ${seed} step ${i} after ${op} [${log.join('>')}]`);
    } catch (e) {
      e.message = `seed ${seed} step ${i} op ${op}\nlast ops: ${log.join(' > ')}\n${e.message}`;
      throw e;
    }
    phasesSeen.add(room.game.phase);
    if (errors.length) throw new Error(`seed ${seed} step ${i} op ${op}: server logged error: ${errors[0]}\nlast ops: ${log.join(' > ')}`);
  }
  return phasesSeen;
}

let allPhases = new Set();
for (let s = 1; s <= SEEDS; s++) {
  const ph = await runSeed(s * 7919);
  ph.forEach((p) => allPhases.add(p));
}
console.error = origErr;
console.log('R4 checks:', globalThis.__r4 || 0); console.log(`✅ stress: ${SEEDS} seeds × ${STEPS} random ops OK (phases reached: ${[...allPhases].sort().join(', ')})`);
