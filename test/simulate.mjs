import { webcrypto } from 'node:crypto';
if (!globalThis.crypto) globalThis.crypto = webcrypto;
import assert from 'node:assert/strict';
import { PaskoRoomCore } from '../src/room-core.js';

class MockWebSocket {
  constructor() {
    this.attachment = null;
    this.sent = [];
    this.closed = false;
  }
  serializeAttachment(v) { this.attachment = structuredClone(v); }
  deserializeAttachment() { return this.attachment ? structuredClone(this.attachment) : null; }
  send(msg) {
    if (this.closed) throw new Error('closed');
    this.sent.push(msg);
  }
  close() { this.closed = true; }
  lastEvent(evName) {
    for (let i = this.sent.length - 1; i >= 0; i--) {
      if (this.sent[i] === 'pong') continue;
      const m = JSON.parse(this.sent[i]);
      if (m.ev === evName) return m.data;
    }
    return null;
  }
  lastAck(ackId) {
    for (let i = this.sent.length - 1; i >= 0; i--) {
      if (this.sent[i] === 'pong') continue;
      const m = JSON.parse(this.sent[i]);
      if (m.ackId === ackId) return m.data;
    }
    return null;
  }
}

class MockCtx {
  constructor() {
    this.kv = new Map();
    this.sockets = new Set();
    this.alarmTs = null;
    this.storage = {
      get: async (k) => (this.kv.has(k) ? structuredClone(this.kv.get(k)) : undefined),
      put: async (k, v) => { this.kv.set(k, structuredClone(v)); },
      setAlarm: async (ts) => { this.alarmTs = ts; },
      deleteAlarm: async () => { this.alarmTs = null; }
    };
  }
  blockConcurrencyWhile(fn) { return Promise.resolve().then(fn); }
  acceptWebSocket(ws) { this.sockets.add(ws); }
  getWebSockets() { return [...this.sockets].filter((s) => !s.closed); }
  removeSocket(ws) { ws.closed = true; this.sockets.delete(ws); }
}

const OrigResponse = globalThis.Response;
globalThis.Response = class extends OrigResponse {
  constructor(body, init) {
    if (init && init.status === 101 && init.webSocket) {
      super(null, { status: 200 });
      Object.defineProperty(this, 'status', { value: 101 });
      this.webSocket = init.webSocket;
      return;
    }
    super(body, init);
  }
};

globalThis.WebSocketPair = class {
  constructor() {
    this[0] = new MockWebSocket();
    this[1] = new MockWebSocket();
  }
};

const env = { HOST_KEY: 'secret123', QUESTION_SECONDS: '20', REVEAL_SECONDS: '8' };

async function sendEv(room, ws, ev, data, ackId = null) {
  const payload = { ev };
  if (data !== undefined) payload.data = data;
  if (ackId !== null) payload.ackId = ackId;
  await room.webSocketMessage(ws, JSON.stringify(payload));
  return ackId !== null ? ws.lastAck(ackId) : null;
}

async function openWs(room, ctx) {
  const req = new Request('https://pasko.workers.dev/ws', { headers: { Upgrade: 'websocket' } });
  const before = new Set(ctx.sockets);
  const res = await room.fetch(req);
  assert.equal(res.status, 101);
  return [...ctx.sockets].find((s) => !before.has(s));
}

async function main() {
  const ctx = new MockCtx();
  let room = new PaskoRoomCore(ctx, env);
  await room.ready;

  // 1. Live Admin Content Editor API (auth + edit + persist across hibernation)
  const badAdmin = await room.fetch(new Request('https://pasko.workers.dev/api/admin/content?key=bad'));
  assert.equal(badAdmin.status, 401);

  const getAdmin = await room.fetch(new Request('https://pasko.workers.dev/api/admin/content?key=secret123'));
  assert.equal(getAdmin.status, 200);
  const adminData = await getAdmin.json();
  adminData.content.branding.title = 'Grace Fellowship Pasko 2026';
  adminData.content.settings.streakBonus = 25;

  const saveAdmin = await room.fetch(new Request('https://pasko.workers.dev/api/admin/content', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key: 'secret123', content: adminData.content })
  }));
  assert.equal((await saveAdmin.json()).ok, true);

  // 2. Host + 20 players join (Player 1 picks custom emoji 🎅)
  const hostWs = await openWs(room, ctx);
  assert.equal((await sendEv(room, hostWs, 'host:hello', { key: 'secret123' }, 1)).ok, true);
  assert.equal(hostWs.lastEvent('state').branding.title, 'Grace Fellowship Pasko 2026');

  const players = [];
  for (let i = 1; i <= 20; i++) {
    const ws = await openWs(room, ctx);
    const ack = await sendEv(room, ws, 'join', { name: `Player ${i}`, emoji: i === 1 ? '🎅' : undefined }, i);
    assert.equal(ack.ok, true);
    players.push({ ws, token: ack.token, pid: ack.you.pid, name: ack.you.name });
  }
  assert.equal(players[0].ws.lastEvent('state').you.emoji, '🎅');

  // 3. Live crowd reaction forwards to host and rate-limits rapid spam
  await sendEv(room, players[0].ws, 'react', { emoji: '🔥' });
  assert.deepEqual(hostWs.lastEvent('react'), { emoji: '🔥', name: 'Player 1' });
  const reactCountBefore = hostWs.sent.filter((m) => m.includes('"ev":"react"')).length;
  await sendEv(room, players[0].ws, 'react', { emoji: '👏' }); // within 600ms -> ignored
  const reactCountAfter = hostWs.sent.filter((m) => m.includes('"ev":"react"')).length;
  assert.equal(reactCountAfter, reactCountBefore);

  // 4. VIP setup
  const vipMeta = await (await room.fetch(new Request('https://pasko.workers.dev/api/vip?key=secret123'))).json();
  const vipAnswers = {};
  for (const q of vipMeta.questions) vipAnswers[q.id] = 'b';
  const saveVipRes = await room.fetch(new Request('https://pasko.workers.dev/api/vip', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key: 'secret123', slot: 1, name: 'Pastor Jun', answers: vipAnswers })
  }));
  assert.equal((await saveVipRes.json()).ready, true);

  // 5. Simulate hibernation & verify edited branding + streakBonus + VIP + players all survive
  room = new PaskoRoomCore(ctx, env);
  await room.ready;
  assert.equal(room.content.branding.title, 'Grace Fellowship Pasko 2026');
  assert.equal(room.S.streakBonus, 25);
  assert.equal(room.players.size, 20);
  assert.equal(room.readyVips()[0].name, 'Pastor Jun');

  // 6. Play full game -> verify streak bonus & Final Podium Awards!
  let safety = 0;
  while (hostWs.lastEvent('state').phase !== 'final' && safety++ < 70) {
    const st = hostWs.lastEvent('state');
    if (st.phase === 'ask') {
      const opt = st.round.n === 2 ? 'b' : st.q.options[0].id;
      for (let i = 0; i < 12; i++) {
        await sendEv(room, players[i].ws, 'answer', { optionId: opt }, 1000 + safety * 30 + i);
      }
      await room.alarm();
    } else if (st.phase === 'reveal') {
      await room.alarm();
    } else {
      await sendEv(room, hostWs, 'host:next');
    }
  }

  const finalSt = hostWs.lastEvent('state');
  assert.equal(finalSt.phase, 'final');
  assert.ok(Array.isArray(finalSt.awards) && finalSt.awards.length >= 2, 'Should award superlatives on final podium');
  // Player 1 won every question -> got streak bonus too!
  const p1Score = players[0].ws.lastEvent('state').you.score;
  const baseTotal = 6 * 100 + 5 * 150 + 6 * 200;
  assert.ok(p1Score > baseTotal, `Expected streak bonus to push score (${p1Score}) above base (${baseTotal})`);

  // 7. Reset content to defaults works
  const resetRes = await room.fetch(new Request('https://pasko.workers.dev/api/admin/reset-content', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ key: 'secret123' })
  }));
  const resetJson = await resetRes.json();
  assert.equal(resetJson.ok, true);
  assert.equal(resetJson.content.branding.title, 'Jesus the Living Bread Church');

  console.log('✅ All Pasko Game v2.0 Cloudflare + Live Editor + Overhaul tests passed!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
