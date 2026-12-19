import { getContent, sanitizeContent } from './content.js';

export const EMOJIS = [
  '🎄', '⭐', '🔔', '🎁', '🦌', '⛄', '🕊️', '🌟', '🕯️', '🎅',
  '🤶', '🧦', '🍪', '🛷', '❄️', '👼', '🐑', '🎶', '🍬', '🥁'
];

export const REACTIONS = ['🎄', '😂', '👏', '🔥', '❤️', '🙌'];

const encoder = new TextEncoder();

function randomHex(bytes = 12) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  let out = '';
  for (let i = 0; i < buf.length; i++) out += buf[i].toString(16).padStart(2, '0');
  return out;
}

function timingSafeEqualStr(aStr, bStr) {
  const a = encoder.encode(String(aStr || ''));
  const b = encoder.encode(String(bStr || ''));
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function shuffle(a) {
  const arr = a.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' }
  });
}

export class PaskoRoomCore {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env || {};
    this.defaultContent = getContent(this.env);
    this.content = structuredClone(this.defaultContent);
    this.hostKey = this.env.HOST_KEY || 'pasko2026';

    this.vipData = this.defaultVip();
    this.players = new Map();
    this.pidSeq = 0;
    this.emojiSeq = 0;
    this.appear = {};
    this.game = this.newGame();
    this.lastReactAt = new Map(); // sid -> timestamp (in-memory rate limit)

    this.ready = this.ctx.blockConcurrencyWhile(async () => {
      await this.hydrate();
    });
  }

  get S() {
    return this.content.settings;
  }

  get R2() {
    return this.content.rounds[2];
  }

  // ------------------------------------------------------------------ helpers
  keyOk(k) {
    return timingSafeEqualStr(k, this.hostKey);
  }

  defaultVip() {
    return {
      slots: Array.from({ length: this.S.vipSlots }, (_, i) => ({
        slot: i + 1,
        name: '',
        answers: {}
      }))
    };
  }

  cleanVipName(s) {
    return String(s || '')
      .replace(/[\u0000-\u001f\u007f<>]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 24);
  }

  cleanName(s) {
    return String(s || '')
      .replace(/[\u0000-\u001f\u007f<>]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, this.S.maxNameLength);
  }

  validAnswers(obj) {
    const out = {};
    for (const q of this.R2.questions) {
      const v = obj && obj[q.id];
      if (q.options.some((o) => o.id === v)) out[q.id] = v;
    }
    return out;
  }

  vipReady(v) {
    return !!v.name && this.R2.questions.every((q) => v.answers[q.id]);
  }

  readyVips() {
    return this.vipData.slots.filter((v) => this.vipReady(v));
  }

  newGame() {
    return {
      phase: 'lobby', // lobby | test | intro | ask | reveal | board | final
      steps: [],
      stepIndex: -1,
      round: 0,
      cur: null,
      answers: new Map(),
      reveal: null,
      deadline: null,
      timerTotal: 0,
      paused: false,
      pausedRemaining: 0
    };
  }

  // ------------------------------------------------------------- persistence
  async hydrate() {
    const savedContent = await this.ctx.storage.get('content');
    if (savedContent) {
      this.content = sanitizeContent(savedContent, this.defaultContent);
    }

    const savedVip = await this.ctx.storage.get('vip');
    if (savedVip && Array.isArray(savedVip.slots)) {
      const base = this.defaultVip();
      savedVip.slots.forEach((s) => {
        const i = Number(s.slot) - 1;
        if (i >= 0 && i < base.slots.length) {
          base.slots[i] = {
            slot: i + 1,
            name: this.cleanVipName(s.name),
            answers: this.validAnswers(s.answers)
          };
        }
      });
      this.vipData = base;
    }

    const saved = await this.ctx.storage.get('state');
    if (saved) {
      this.pidSeq = Number(saved.pidSeq) || 0;
      this.emojiSeq = Number(saved.emojiSeq) || 0;
      this.appear = saved.appear || {};
      this.players = new Map();
      for (const p of saved.players || []) {
        this.players.set(p.pid, {
          streak: 0,
          bestStreak: 0,
          correctCount: 0,
          r2Score: 0,
          ...p,
          connected: false,
          socketId: null
        });
      }
      if (saved.game) {
        this.game = {
          ...this.newGame(),
          ...saved.game,
          answers: new Map(saved.game.answers || [])
        };
      }
    }

    // Reconcile currently open Hibernated WebSockets after wake-up
    const activeByPid = new Map();
    for (const ws of this.ctx.getWebSockets()) {
      const att = this.getAttachment(ws);
      if (att.role === 'player' && att.pid) {
        activeByPid.set(att.pid, att.sid);
      }
    }
    for (const p of this.players.values()) {
      const sid = activeByPid.get(p.pid);
      p.connected = !!sid;
      p.socketId = sid || null;
    }
  }

  async saveVip() {
    await this.ctx.storage.put('vip', this.vipData);
  }

  async saveContent() {
    await this.ctx.storage.put('content', this.content);
  }

  async persist() {
    await this.ctx.storage.put('state', {
      pidSeq: this.pidSeq,
      emojiSeq: this.emojiSeq,
      appear: this.appear,
      players: [...this.players.values()],
      game: {
        ...this.game,
        answers: [...this.game.answers.entries()]
      }
    });
  }

  getAttachment(ws) {
    try {
      return ws.deserializeAttachment() || { sid: '', role: 'anon', pid: null };
    } catch {
      return { sid: '', role: 'anon', pid: null };
    }
  }

  setAttachment(ws, att) {
    try {
      ws.serializeAttachment(att);
    } catch {
      // ignore if socket already closed
    }
  }

  // ------------------------------------------------------------------ timers
  async clearTimer() {
    this.game.deadline = null;
    await this.ctx.storage.deleteAlarm();
  }

  async setDeadline(ts) {
    this.game.deadline = ts;
    await this.ctx.storage.setAlarm(ts);
  }

  async alarm() {
    await this.ready;
    if (this.game.paused) return;
    if (this.game.phase === 'ask') {
      await this.closeQuestion();
    } else if (this.game.phase === 'reveal') {
      await this.advance();
    }
  }

  // -------------------------------------------------------------- game logic
  createPlayer(name, preferredEmoji) {
    const emoji = EMOJIS.includes(preferredEmoji)
      ? preferredEmoji
      : EMOJIS[this.emojiSeq++ % EMOJIS.length];
    const p = {
      pid: String(++this.pidSeq),
      token: randomHex(12),
      name,
      emoji,
      score: 0,
      roundGain: 0,
      streak: 0,
      bestStreak: 0,
      correctCount: 0,
      r2Score: 0,
      connected: false,
      socketId: null
    };
    this.players.set(p.pid, p);
    return p;
  }

  drawPlayers(n) {
    let pool = [...this.players.values()].filter((p) => p.connected);
    if (pool.length < 2) pool = [...this.players.values()];
    if (pool.length < 2) return null;
    pool = shuffle(pool).sort((a, b) => (this.appear[a.pid] || 0) - (this.appear[b.pid] || 0));
    const picks = pool.slice(0, Math.min(n, pool.length));
    picks.forEach((p) => (this.appear[p.pid] = (this.appear[p.pid] || 0) + 1));
    return shuffle(picks);
  }

  buildSteps() {
    const steps = [{ kind: 'test' }];
    for (const r of [1, 2, 3]) {
      steps.push({ kind: 'intro', round: r });
      this.content.rounds[r].questions.forEach((_, i) => steps.push({ kind: 'q', round: r, i }));
      steps.push({ kind: r === 3 ? 'final' : 'board', round: r });
    }
    return steps;
  }

  shouldSkip(step) {
    if (step.round === 2 && this.readyVips().length === 0) return true;
    if (step.round === 3 && step.kind !== 'final' && this.players.size < 2) return true;
    return false;
  }

  buildQuestion(step) {
    const R = this.content.rounds[step.round];
    const base = R.questions[step.i];
    if (!base) return null;
    const common = { i: step.i, total: R.questions.length, points: R.points, text: base.text };
    if (step.round === 1) return { ...common, mode: 'majority', options: base.options };
    if (step.round === 2) {
      const vips = this.readyVips();
      if (!vips.length) return null;
      const v = vips[step.i % vips.length];
      return {
        ...common,
        mode: 'vip',
        text: base.text.split('{VIP}').join(v.name),
        options: base.options,
        vipName: v.name,
        truthId: v.answers[base.id]
      };
    }
    const picks = this.drawPlayers(4);
    if (!picks) return null;
    return {
      ...common,
      mode: 'majority',
      options: picks.map((p) => ({ id: 'p' + p.pid, label: p.name, emoji: p.emoji }))
    };
  }

  async enter(step) {
    await this.clearTimer();
    this.game.paused = false;
    this.game.reveal = null;
    this.game.answers = new Map();
    this.game.deadline = null;
    this.game.cur = null;
    this.game.round = step.round || 0;

    switch (step.kind) {
      case 'test':
        this.game.phase = 'test';
        this.game.cur = {
          mode: 'test',
          test: true,
          i: 0,
          total: 1,
          points: 0,
          text: this.content.test.text,
          options: this.content.test.options
        };
        break;
      case 'intro':
        this.game.phase = 'intro';
        this.players.forEach((p) => (p.roundGain = 0));
        break;
      case 'q': {
        const q = this.buildQuestion(step);
        if (!q) return false;
        this.game.phase = 'ask';
        this.game.cur = q;
        this.game.timerTotal = this.S.questionSeconds * 1000;
        await this.setDeadline(Date.now() + this.game.timerTotal);
        break;
      }
      case 'board':
        this.game.phase = 'board';
        break;
      case 'final':
        this.game.phase = 'final';
        break;
    }

    await this.persist();
    this.broadcast();
    return true;
  }

  async advance() {
    await this.clearTimer();
    for (;;) {
      this.game.stepIndex++;
      const step = this.game.steps[this.game.stepIndex];
      if (!step) {
        this.game.stepIndex = this.game.steps.length - 1;
        await this.persist();
        return;
      }
      if (this.shouldSkip(step)) continue;
      if (await this.enter(step)) return;
    }
  }

  tally(options) {
    const counts = {};
    options.forEach((o) => (counts[o.id] = 0));
    for (const [pid, oid] of this.game.answers) {
      if (this.players.has(pid) && counts[oid] !== undefined) counts[oid]++;
    }
    return counts;
  }

  async closeQuestion() {
    if (this.game.phase !== 'ask') return;
    await this.clearTimer();
    const q = this.game.cur;
    const counts = this.tally(q.options);
    let winners;
    if (q.mode === 'vip') {
      winners = [q.truthId];
    } else {
      const max = Math.max(0, ...Object.values(counts));
      winners = max > 0 ? q.options.filter((o) => counts[o.id] === max).map((o) => o.id) : [];
    }

    const deltas = {};
    const bonuses = {};
    let awarded = 0;
    let totalAnswers = 0;

    for (const p of this.players.values()) {
      const oid = this.game.answers.get(p.pid);
      if (oid !== undefined) totalAnswers++;
      if (oid !== undefined && winners.includes(oid)) {
        p.streak = (p.streak || 0) + 1;
        p.bestStreak = Math.max(p.bestStreak || 0, p.streak);
        p.correctCount = (p.correctCount || 0) + 1;
        const bonus = p.streak >= 2 && this.S.streakBonus > 0 ? this.S.streakBonus : 0;
        const gain = q.points + bonus;
        deltas[p.pid] = gain;
        if (bonus) bonuses[p.pid] = bonus;
        p.score += gain;
        p.roundGain += gain;
        if (q.mode === 'vip') p.r2Score = (p.r2Score || 0) + gain;
        awarded++;
      } else {
        p.streak = 0;
      }
    }

    this.game.reveal = { counts, winners, deltas, bonuses, awarded, totalAnswers };
    this.game.phase = 'reveal';
    this.game.paused = false;
    this.game.timerTotal = this.S.revealSeconds * 1000;
    await this.setDeadline(Date.now() + this.game.timerTotal);
    await this.persist();
    this.broadcast();
  }

  async maybeShortenTimer() {
    if (this.game.phase !== 'ask' || this.game.paused || !this.game.deadline) return;
    const connected = [...this.players.values()].filter((p) => p.connected);
    if (connected.length && connected.every((p) => this.game.answers.has(p.pid))) {
      const target = Date.now() + this.S.allAnsweredGraceMs;
      if (this.game.deadline - target > 300) {
        await this.setDeadline(target);
      }
    }
  }

  async pause() {
    if (this.game.paused || !['ask', 'reveal'].includes(this.game.phase)) return;
    this.game.paused = true;
    this.game.pausedRemaining = Math.max(0, (this.game.deadline || Date.now()) - Date.now());
    await this.clearTimer();
    await this.persist();
  }

  async resume() {
    if (!this.game.paused) return;
    this.game.paused = false;
    await this.setDeadline(Date.now() + this.game.pausedRemaining);
    await this.persist();
  }

  async resetGame() {
    await this.clearTimer();
    this.game = this.newGame();
    this.appear = {};
    this.players.forEach((p) => {
      p.score = 0;
      p.roundGain = 0;
      p.streak = 0;
      p.bestStreak = 0;
      p.correctCount = 0;
      p.r2Score = 0;
    });
    await this.persist();
    this.broadcast();
  }

  async hostNext() {
    switch (this.game.phase) {
      case 'lobby':
        this.game.steps = this.buildSteps();
        this.game.stepIndex = -1;
        this.appear = {};
        await this.advance();
        break;
      case 'ask':
        await this.closeQuestion();
        break;
      case 'test':
      case 'intro':
      case 'reveal':
      case 'board':
        await this.advance();
        break;
      default:
        break;
    }
  }

  computeAwards() {
    const all = [...this.players.values()];
    if (!all.length) return [];
    const awards = [];

    const bestStreakVal = Math.max(0, ...all.map((p) => p.bestStreak || 0));
    if (bestStreakVal >= 2) {
      const names = all.filter((p) => (p.bestStreak || 0) === bestStreakVal).slice(0, 2).map((p) => `${p.emoji} ${p.name}`);
      awards.push({ icon: '🔥', title: 'On Fire', detail: `${bestStreakVal}x sunod-sunod`, winners: names });
    }

    const bestR2 = Math.max(0, ...all.map((p) => p.r2Score || 0));
    if (bestR2 > 0) {
      const names = all.filter((p) => (p.r2Score || 0) === bestR2).slice(0, 2).map((p) => `${p.emoji} ${p.name}`);
      awards.push({ icon: '🎯', title: 'VIP Mind Reader', detail: `${bestR2} ⭐ sa Round 2`, winners: names });
    }

    const bestCorrect = Math.max(0, ...all.map((p) => p.correctCount || 0));
    if (bestCorrect >= 3) {
      const names = all.filter((p) => (p.correctCount || 0) === bestCorrect).slice(0, 2).map((p) => `${p.emoji} ${p.name}`);
      awards.push({ icon: '⭐', title: 'Crowd Favorite', detail: `${bestCorrect} tamang hula`, winners: names });
    }

    return awards;
  }

  // ----------------------------------------------------------- state fan-out
  publicState() {
    const list = [...this.players.values()].map((p) => ({
      pid: p.pid,
      name: p.name,
      emoji: p.emoji,
      score: p.score,
      gain: p.roundGain,
      streak: p.streak || 0,
      connected: p.connected,
      answered: this.game.answers.has(p.pid)
    }));
    const cur = this.game.cur;
    const meta = this.content.rounds[this.game.round] || null;
    return {
      branding: this.content.branding,
      phase: this.game.phase,
      serverNow: Date.now(),
      paused: this.game.paused,
      deadline: this.game.deadline,
      timerTotal: this.game.timerTotal,
      round: meta
        ? { n: this.game.round, title: meta.title, sub: meta.sub, blurb: meta.blurb, points: meta.points, total: meta.questions.length }
        : null,
      q: cur
        ? { i: cur.i, total: cur.total, text: cur.text, options: cur.options, mode: cur.mode, points: cur.points, vipName: cur.vipName || null, test: !!cur.test }
        : null,
      reveal: this.game.phase === 'reveal' ? this.game.reveal : null,
      awards: this.game.phase === 'final' ? this.computeAwards() : null,
      counts: this.game.phase === 'test' && cur ? this.tally(cur.options) : null,
      players: list,
      connectedCount: list.filter((p) => p.connected).length,
      answeredCount: list.filter((p) => p.connected && p.answered).length,
      vip: {
        ready: this.readyVips().map((v) => v.name),
        pending: this.vipData.slots.filter((v) => !this.vipReady(v)).map((v) => v.name || `VIP ${v.slot}`)
      },
      maxPlayers: this.S.maxPlayers,
      streakBonus: this.S.streakBonus
    };
  }

  youOf(p) {
    return {
      pid: p.pid,
      name: p.name,
      emoji: p.emoji,
      score: p.score,
      gain: p.roundGain,
      streak: p.streak || 0,
      answer: this.game.answers.get(p.pid) || null,
      delta: (this.game.reveal && this.game.reveal.deltas[p.pid]) || 0,
      bonus: (this.game.reveal && this.game.reveal.bonuses && this.game.reveal.bonuses[p.pid]) || 0
    };
  }

  sendTo(ws, payload) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // socket already closed
    }
  }

  sendStateTo(ws, base) {
    const att = this.getAttachment(ws);
    const out = { ...base };
    if (att.role !== 'host' && att.pid) {
      const p = this.players.get(att.pid);
      if (p) out.you = this.youOf(p);
    }
    this.sendTo(ws, { ev: 'state', data: out });
  }

  broadcast() {
    const base = this.publicState();
    for (const ws of this.ctx.getWebSockets()) {
      this.sendStateTo(ws, base);
    }
  }

  // --------------------------------------------------------------- HTTP + WS
  async fetch(request) {
    await this.ready;
    const url = new URL(request.url);

    // ---- VIP API
    if (url.pathname === '/api/vip' && request.method === 'GET') {
      if (!this.keyOk(url.searchParams.get('key'))) return jsonResponse({ error: 'Maling key' }, 401);
      return jsonResponse({
        slots: this.vipData.slots,
        defaults: this.content.vipDefaultNames,
        questions: this.R2.questions.map((q) => ({ id: q.id, text: q.text, options: q.options }))
      });
    }

    if (url.pathname === '/api/vip' && request.method === 'POST') {
      let b;
      try { b = await request.json(); } catch { return jsonResponse({ error: 'Invalid JSON' }, 400); }
      if (!this.keyOk(b && b.key)) return jsonResponse({ error: 'Maling key' }, 401);
      const slot = Number(b && b.slot);
      if (!Number.isInteger(slot) || slot < 1 || slot > this.S.vipSlots) {
        return jsonResponse({ error: 'Maling slot' }, 400);
      }
      this.vipData.slots[slot - 1] = {
        slot,
        name: this.cleanVipName(b.name),
        answers: this.validAnswers(b.answers)
      };
      await this.saveVip();
      this.broadcast();
      return jsonResponse({ ok: true, ready: this.vipReady(this.vipData.slots[slot - 1]) });
    }

    // ---- Admin Live Content Editor API
    if (url.pathname === '/api/admin/content' && request.method === 'GET') {
      if (!this.keyOk(url.searchParams.get('key'))) return jsonResponse({ error: 'Maling key' }, 401);
      return jsonResponse({
        ok: true,
        content: this.content,
        vip: {
          slots: this.vipData.slots,
          readyCount: this.readyVips().length
        }
      });
    }

    if (url.pathname === '/api/admin/content' && request.method === 'POST') {
      let b;
      try { b = await request.json(); } catch { return jsonResponse({ error: 'Invalid JSON' }, 400); }
      if (!this.keyOk(b && b.key)) return jsonResponse({ error: 'Maling key' }, 401);
      this.content = sanitizeContent(b.content, this.defaultContent);
      // Re-validate stored VIP answers against any edited Round 2 questions
      this.vipData.slots = this.vipData.slots.map((s) => ({
        slot: s.slot,
        name: s.name,
        answers: this.validAnswers(s.answers)
      }));
      await this.saveContent();
      await this.saveVip();
      this.broadcast();
      return jsonResponse({ ok: true, content: this.content });
    }

    if (url.pathname === '/api/admin/reset-content' && request.method === 'POST') {
      let b;
      try { b = await request.json(); } catch { return jsonResponse({ error: 'Invalid JSON' }, 400); }
      if (!this.keyOk(b && b.key)) return jsonResponse({ error: 'Maling key' }, 401);
      this.content = structuredClone(this.defaultContent);
      await this.saveContent();
      this.broadcast();
      return jsonResponse({ ok: true, content: this.content });
    }

    // ---- WebSocket Upgrade
    if (url.pathname === '/ws') {
      const upgrade = request.headers.get('Upgrade');
      if (!upgrade || upgrade.toLowerCase() !== 'websocket') {
        return new Response('Expected WebSocket upgrade', { status: 426 });
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      const sid = crypto.randomUUID();
      this.ctx.acceptWebSocket(server);
      this.setAttachment(server, { sid, role: 'anon', pid: null });
      this.sendStateTo(server, this.publicState());
      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('Not found', { status: 404 });
  }

  async webSocketMessage(ws, message) {
    await this.ready;
    if (message === 'ping') {
      try { ws.send('pong'); } catch {}
      return;
    }

    let msg;
    try {
      msg = JSON.parse(typeof message === 'string' ? message : new TextDecoder().decode(message));
    } catch {
      return;
    }

    const ev = msg && msg.ev;
    const data = msg && msg.data;
    const ackId = msg && msg.ackId;
    const ack = (payload) => {
      if (ackId != null) this.sendTo(ws, { ackId, data: payload });
    };

    try {
      const att = this.getAttachment(ws);

      if (ev === 'join') {
        const name = this.cleanName(data && data.name);
        const token = data && typeof data.token === 'string' ? data.token : null;
        const emoji = data && typeof data.emoji === 'string' ? data.emoji : null;
        let p = token ? [...this.players.values()].find((x) => x.token === token) : null;
        if (!p) {
          if (!name) return ack({ ok: false, error: 'Ilagay ang pangalan mo.' });
          const taken = [...this.players.values()].some((x) => x.name.toLowerCase() === name.toLowerCase());
          if (taken) return ack({ ok: false, error: `May “${name}” na sa lobby. Dagdagan ng initial, hal. “${name} R.”` });
          if (this.players.size >= this.S.maxPlayers) return ack({ ok: false, error: 'Puno na ang lobby.' });
          p = this.createPlayer(name, emoji);
        } else if (emoji && EMOJIS.includes(emoji)) {
          p.emoji = emoji;
        }
        if (p.socketId && p.socketId !== att.sid) {
          for (const other of this.ctx.getWebSockets()) {
            const oAtt = this.getAttachment(other);
            if (oAtt.sid === p.socketId) {
              this.setAttachment(other, { sid: oAtt.sid, role: 'anon', pid: null });
            }
          }
        }
        p.socketId = att.sid;
        p.connected = true;
        this.setAttachment(ws, { sid: att.sid, role: 'player', pid: p.pid });
        await this.maybeShortenTimer();
        await this.persist();
        ack({ ok: true, token: p.token, you: this.youOf(p) });
        this.broadcast();
        return;
      }

      if (ev === 'answer') {
        const p = this.players.get(att.pid);
        if (!p) return ack({ ok: false, error: 'Sumali muna sa lobby.' });
        if (!['ask', 'test'].includes(this.game.phase)) return ack({ ok: false, error: 'Sarado na ang sagutan.' });
        const id = data && data.optionId;
        if (!this.game.cur || !this.game.cur.options.some((o) => o.id === id)) {
          return ack({ ok: false, error: 'Hindi valid ang sagot.' });
        }
        this.game.answers.set(p.pid, id);
        await this.maybeShortenTimer();
        await this.persist();
        ack({ ok: true });
        this.broadcast();
        return;
      }

      if (ev === 'react') {
        const p = this.players.get(att.pid);
        const emoji = data && data.emoji;
        if (!p || !REACTIONS.includes(emoji)) return;
        const now = Date.now();
        const prev = this.lastReactAt.get(att.sid) || 0;
        if (now - prev < 600) return; // gentle spam guard
        this.lastReactAt.set(att.sid, now);
        for (const other of this.ctx.getWebSockets()) {
          const oAtt = this.getAttachment(other);
          if (oAtt.role === 'host') {
            this.sendTo(other, { ev: 'react', data: { emoji, name: p.name } });
          }
        }
        return;
      }

      if (ev === 'host:hello') {
        if (!this.keyOk(data && data.key)) return ack({ ok: false });
        this.setAttachment(ws, { sid: att.sid, role: 'host', pid: null });
        ack({ ok: true });
        this.sendStateTo(ws, this.publicState());
        return;
      }

      if (att.role !== 'host') return;

      if (ev === 'host:next') {
        await this.hostNext();
      } else if (ev === 'host:pause') {
        if (this.game.paused) await this.resume();
        else await this.pause();
        this.broadcast();
      } else if (ev === 'host:reset') {
        await this.resetGame();
      } else if (ev === 'host:kick') {
        const p = this.players.get(String(data && data.pid));
        if (!p) return;
        this.players.delete(p.pid);
        this.game.answers.delete(p.pid);
        for (const other of this.ctx.getWebSockets()) {
          const oAtt = this.getAttachment(other);
          if (oAtt.pid === p.pid) {
            this.setAttachment(other, { sid: oAtt.sid, role: 'anon', pid: null });
            this.sendTo(other, { ev: 'kicked' });
          }
        }
        await this.maybeShortenTimer();
        await this.persist();
        this.broadcast();
      }
    } catch (e) {
      console.error(`[${ev}]`, e);
      ack({ ok: false, error: 'Nagka-problema sa server. Subukan ulit.' });
    }
  }

  async webSocketClose(ws) {
    await this.ready;
    const att = this.getAttachment(ws);
    this.lastReactAt.delete(att.sid);
    if (att.role === 'player' && att.pid) {
      const p = this.players.get(att.pid);
      if (p && p.socketId === att.sid) {
        p.connected = false;
        p.socketId = null;
        await this.maybeShortenTimer();
        await this.persist();
        this.broadcast();
      }
    }
  }
}
