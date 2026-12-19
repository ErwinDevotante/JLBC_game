import { assert, MockCtx, PaskoRoomCore, env, openWs, sendEv, lastState, getJson, postJson } from './harness.mjs';
import { EMOJIS } from '../src/room-core.js';

async function main() {
  const ctx = new MockCtx();
  let room = new PaskoRoomCore(ctx, env);
  await room.ready;

  // 1. Admin Live Editor API + persistence across hibernation
  const unauth = await getJson(room, '/api/admin/content?key=wrong');
  assert.equal(unauth.status, 401);

  const adminGet = await getJson(room, '/api/admin/content?key=secret123');
  assert.equal(adminGet.status, 200);
  assert.ok(adminGet.body.leaderKey, 'should issue separate leaderKey');
  const leaderKey = adminGet.body.leaderKey;

  const edited = structuredClone(adminGet.body.content);
  edited.branding.title = 'JTLB Christmas Fellowship Live';
  edited.settings.questionSeconds = 18;
  const saved = await postJson(room, '/api/admin/content', { key: 'secret123', content: edited });
  assert.equal(saved.status, 200);

  // Hibernation test
  room = ctx.hibernate(env);
  await room.ready;
  assert.equal(room.content.branding.title, 'JTLB Christmas Fellowship Live');
  assert.equal(room.leaderKey, leaderKey);

  // 2. Leaders API using separate leaderKey (and legacy /api/vip alias)
  const leadMeta = await getJson(room, `/api/leaders?key=${leaderKey}`);
  assert.equal(leadMeta.status, 200);
  assert.equal(leadMeta.body.slots.length, 5);

  const answers = {};
  for (const q of leadMeta.body.questions) answers[q.id] = q.options[0].id;
  const saveL1 = await postJson(room, '/api/leaders', {
    key: leaderKey,
    slot: 1,
    name: 'Pastor Joel',
    answers
  });
  assert.equal(saveL1.status, 200);
  assert.equal(saveL1.body.ok, true);

  const vipAlias = await getJson(room, `/api/vip?key=${leaderKey}`);
  assert.equal(vipAlias.status, 200);
  assert.equal(vipAlias.body.slots[0].name, 'Pastor Joel');

  // 3. Connect Host + 20 Players
  const host = await openWs(room);
  const hAck = await sendEv(room, host, 'host:hello', { key: 'secret123' });
  assert.equal(hAck.ok, true);

  const players = [];
  for (let i = 0; i < 20; i++) {
    const ws = await openWs(room);
    const ack = await sendEv(room, ws, 'join', {
      name: ['Roland', 'Jorenz', 'Femy', 'Ian', 'Mercy'][i] || `Member ${i + 1}`,
      emoji: EMOJIS[i % EMOJIS.length]
    });
    assert.equal(ack.ok, true);
    players.push({ ws, token: ack.token, pid: ack.you.pid });
  }
  assert.equal(lastState(host).players.length, 20);

  // 4. Emoji + Photo Reactions
  await sendEv(room, players[0].ws, 'react', { emoji: '🙌' }, false);
  assert.ok(host.sent.some((m) => m.ev === 'react' && m.data.emoji === '🙌'));

  const fakeJpeg = 'data:image/jpeg;base64,' + 'A'.repeat(200);
  const photoAck = await sendEv(room, players[0].ws, 'reactPhoto', { img: fakeJpeg });
  assert.equal(photoAck.ok, true);
  assert.ok(host.sent.some((m) => m.ev === 'reactPhoto' && m.data.img === fakeJpeg));

  // 5. Run through Practice -> Round 1 -> Round 2 (Guess the Leader) -> Round 3 -> Final
  await sendEv(room, host, 'host:next', {}, false); // practice test
  assert.equal(lastState(host).phase, 'test');
  for (const p of players) await sendEv(room, p.ws, 'answer', { optionId: 'a' });

  await sendEv(room, host, 'host:next', {}, false); // R1 intro
  assert.equal(lastState(host).phase, 'intro');
  assert.equal(lastState(host).round.n, 1);

  // Play all questions until final
  let steps = 0;
  let leaderPicksSeen = 0;
  while (lastState(host).phase !== 'final' && steps < 120) {
    steps++;
    const st = lastState(host);
    if (st.phase === 'leader_pick') {
      leaderPicksSeen++;
      const leaderP = players.find((p) => {
        const ps = lastState(p.ws);
        return ps && ps.isSpotlightLeader;
      });
      assert.ok(leaderP, `Expected a detected spotlight leader for ${st.q.leaderName}`);
      const lAck = await sendEv(room, leaderP.ws, 'answer', { optionId: st.q.options[0].id });
      assert.equal(lAck.ok, true);
      assert.equal(lAck.leaderLocked, true);
      assert.equal(lastState(host).phase, 'ask');
    } else if (st.phase === 'ask') {
      // Simulate crowd answering (first 5 always pick option 0 for streak test)
      const opts = st.q.options;
      for (let i = 0; i < players.length; i++) {
        const ps = lastState(players[i].ws);
        if (st.q.mode === 'leader' && ps && ps.isSpotlightLeader) continue;
        const pick = opts[i < 5 ? 0 : i % opts.length].id;
        await sendEv(room, players[i].ws, 'answer', { optionId: pick });
      }
      // Trigger alarm to reveal
      await room.alarm();
      assert.equal(lastState(host).phase, 'reveal');
      await sendEv(room, host, 'host:next', {}, false);
    } else {
      await sendEv(room, host, 'host:next', {}, false);
    }
  }
  assert.equal(leaderPicksSeen, 6, 'All 6 Round 2 questions should prompt detected leaders live');

  const finalSt = lastState(host);
  assert.equal(finalSt.phase, 'final');
  assert.equal(finalSt.players.length, 20);
  assert.ok(Array.isArray(finalSt.awards) && finalSt.awards.length > 0, 'should award fun titles');

  // Verify hibernation survives at final screen
  room = ctx.hibernate(env);
  await room.ready;
  assert.equal(room.game.phase, 'final');
  assert.equal(room.players.size, 20);

  console.log('✅ All JTLB Christmas Fellowship v3.4 simulation tests passed!');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
