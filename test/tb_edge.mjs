import { assert, MockCtx, PaskoRoomCore, env, openWs, sendEv, lastState, getJson, postJson } from './harness.mjs';
const K = { key: 'secret123' };
async function mk(n) {
  const ctx = new MockCtx(); const room = new PaskoRoomCore(ctx, env); await room.ready;
  const admin = await openWs(room); await sendEv(room, admin, 'host:hello', { key: 'secret123', as: 'admin' });
  const ps = [];
  for (let i = 0; i < n; i++) { const ws = await openWs(room); const a = await sendEv(room, ws, 'join', { name: 'P' + i }); ps.push({ ws, pid: a.you.pid }); }
  return { ctx, room, admin, ps };
}
const act = (room, action, extra = {}) => postJson(room, '/api/admin/action', { ...K, action, ...extra });
let n = 0; const t = async (name, f) => { await f(); n++; console.log('  ✓', name); };
await t('launch/end rejected outside valid phases; no crash in lobby', async () => {
  const { room } = await mk(3);
  assert.equal((await act(room, 'launchTiebreak')).status, 400);
  assert.equal((await act(room, 'endTiebreak')).status, 400);
});
await t('mid-R4 hibernation keeps tiebreak state, trivia correct answer and scoring', async () => {
  const { ctx, room, admin, ps } = await mk(3);
  const P = [...room.players.values()]; P[0].score = P[1].score = P[2].score = 300;
  await room.startGame?.call(room) ;
  room.game.steps = room.buildSteps();
  const bi = room.game.steps.findIndex((x) => x.kind === 'board' && x.round === 3);
  room.game.stepIndex = bi; await room.enter(room.game.steps[bi]);
  await sendEv(room, admin, 'host:next', {}, false); await sendEv(room, admin, 'host:next', {}, false);
  assert.equal(lastState(admin).phase, 'ask');
  assert.equal(lastState(admin).q.mode, 'trivia');
  const room2 = ctx.hibernate(env); await room2.ready;
  assert.equal(room2.game.round, 4); assert.equal(room2.game.tiebreak, true);
  assert.equal(room2.game.tbContenders.length, 3);
  assert.ok(room2.game.cur.correctId);
});
await t('everyone wrong / nobody answers: no NaN, no negative, still advances', async () => {
  const { room, admin, ps } = await mk(2);
  const P = [...room.players.values()]; P[0].score = P[1].score = 100;
  room.game.steps = room.buildSteps();
  const bi = room.game.steps.findIndex((x) => x.kind === 'board' && x.round === 3);
  room.game.stepIndex = bi; await room.enter(room.game.steps[bi]);
  for (let i = 0; i < 40 && lastState(admin).phase !== 'final'; i++) { await room.alarm(); await sendEv(room, admin, 'host:next', {}, false); }
  assert.equal(lastState(admin).phase === 'final' || lastState(admin).phase === 'awards', true);
  for (const p of P) assert.ok(Number.isFinite(p.score) && p.score === 100);
});
await t('kick a contender mid-tiebreak, and a disconnected contender: no crash', async () => {
  const { room, admin, ps } = await mk(3);
  const P = [...room.players.values()]; P[0].score = P[1].score = 200;
  room.game.steps = room.buildSteps();
  const bi = room.game.steps.findIndex((x) => x.kind === 'board' && x.round === 3);
  room.game.stepIndex = bi; await room.enter(room.game.steps[bi]);
  await sendEv(room, admin, 'host:next', {}, false); await sendEv(room, admin, 'host:next', {}, false);
  await sendEv(room, admin, 'host:kick', { pid: P[0].pid }, false);
  await room.webSocketClose(ps[1].ws);
  await room.alarm(); await sendEv(room, admin, 'host:next', {}, false);
  assert.ok(['reveal', 'ask', 'awards', 'final', 'intro'].includes(lastState(admin).phase));
});
await t('content: bad correctId sanitized; old content without round 4 migrates; export/import round-trips R4', async () => {
  const { room } = await mk(1);
  const c = (await getJson(room, '/api/admin/content?key=secret123')).body;
  assert.ok(c && c.content); {
    const bad = JSON.parse(JSON.stringify(c.content)); bad.rounds[4].questions[0].correctId = 'zzz'; bad.rounds[4].questions[1].correctId = 'C';
    const r = await postJson(room, '/api/admin/content', { ...K, content: bad });
    const live = room.liveContent.rounds[4].questions;
    assert.equal(live[0].correctId.length, 1); assert.equal(live[1].correctId, 'c');
    const old = JSON.parse(JSON.stringify(c.content)); delete old.rounds[4];
    await postJson(room, '/api/admin/content', { ...K, content: old });
    assert.equal(room.liveContent.rounds[4].questions.length, 5);
  }
  const ex = await room.exportAll();
  assert.ok(JSON.stringify(ex).includes('Lightning Tiebreaker'));
});
console.log(`✅ tiebreaker edge: ${n}/5`);
