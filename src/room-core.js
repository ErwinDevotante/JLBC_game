import { getContent, sanitizeContent } from './content.js';

// Christian Christmas Fellowship avatars
export const EMOJIS = [
  '⭐', '🕊️', '✝️', '📖', '🕯️', '🌟', '🎄', '🔔', '🎁', '🎶',
  '👼', '🐑', '👑', '🍞', '❤️', '🙌', '✨', '🎵', '🌿', '💛'
];

export const REACTIONS = ['🙌', '❤️', '😂', '👏', '🔥', '✝️'];

const MAX_PHOTO_DATA_LEN = 48000; // ~35KB base64 JPEG cap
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
    this.activeContent = null; // snapshot while a game is running
    this.hostKey = this.env.HOST_KEY || 'pasko2026';
    this.isDefaultHostKey = !this.env.HOST_KEY;
    this.leaderKey = ''; // separate Leaders-only key persisted in DO storage

    const cd = Number(this.env.NEXT_COOLDOWN_MS);
    this.nextCooldownMs = Number.isFinite(cd) && cd >= 0 ? cd : 1200;
    this.lastNextAt = 0;

    this.leadersData = this.defaultLeaders();
    this.players = new Map();
    this.pidSeq = 0;
    this.emojiSeq = 0;
    this.appear = {};
    this.game = this.newGame();
    this.photoReactsEnabled = true;

    // In-memory rate limits
    this.lastReactAt = new Map();      // sid -> ts
    this.lastPhotoAt = new Map();      // sid -> ts
    this.authFails = new Map();        // bucket -> { count, resetAt }

    this.ready = this.ctx.blockConcurrencyWhile(async () => {
      await this.hydrate();
    });
  }

  get liveContent() {
    return this.activeContent || this.content;
  }

  get S() {
    return this.liveContent.settings;
  }

  get R2() {
    return this.liveContent.rounds[2];
  }

  // --------------------------------------------------------- auth & rate limit
  keyOk(k) {
    return timingSafeEqualStr(k, this.hostKey);
  }

  leaderKeyOk(k) {
    return timingSafeEqualStr(k, this.hostKey) || (!!this.leaderKey && timingSafeEqualStr(k, this.leaderKey));
  }

  checkRateLimit(bucket) {
    const now = Date.now();
    const rec = this.authFails.get(bucket);
    if (rec && rec.resetAt > now && rec.count >= 8) return false;
    if (rec && rec.resetAt <= now) this.authFails.delete(bucket);
    return true;
  }

  recordAuthFail(bucket) {
    const now = Date.now();
    const rec = this.authFails.get(bucket);
    if (!rec || rec.resetAt <= now) {
      this.authFails.set(bucket, { count: 1, resetAt: now + 5 * 60 * 1000 });
    } else {
      rec.count++;
    }
  }

  clearAuthFail(bucket) {
    this.authFails.delete(bucket);
  }

  // ------------------------------------------------------------------ helpers
  defaultLeaders() {
    const slots = this.content.settings.leaderSlots;
    return {
      slots: Array.from({ length: slots }, (_, i) => ({
        slot: i + 1,
        name: '',
        answers: {}
      }))
    };
  }

  cleanLeaderName(s) {
    return String(s || '')
      .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff<>]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 24);
  }

  cleanName(s) {
    return String(s || '')
      .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff<>]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, this.S.maxNameLength);
  }

  validAnswers(obj, questions = this.R2.questions) {
    const out = {};
    for (const q of questions) {
      const v = obj && obj[q.id];
      if (q.options.some((o) => o.id === v)) out[q.id] = v;
    }
    return out;
  }

  async revalidateLeaders() {
    const qs = this.content.rounds[2].questions;
    this.leadersData.slots = this.leadersData.slots.map((s) => ({
      slot: s.slot,
      name: s.name,
      answers: this.validAnswers(s.answers, qs)
    }));
    await this.saveLeaders();
  }

  leaderReady(v, questions = this.R2.questions) {
    return !!v.name && questions.every((q) => v.answers[q.id]);
  }

  readyLeaders(questions = this.R2.questions) {
    return this.leadersData.slots.filter((v) => this.leaderReady(v, questions));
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

    const savedActive = await this.ctx.storage.get('activeContent');
    if (savedActive) {
      this.activeContent = sanitizeContent(savedActive, this.defaultContent);
    }

    let lk = await this.ctx.storage.get('leaderKey');
    if (!lk || typeof lk !== 'string') {
      lk = randomHex(9);
      await this.ctx.storage.put('leaderKey', lk);
    }
    this.leaderKey = lk;

    // Support migrating legacy 'vip' key if present
    const savedLeaders = (await this.ctx.storage.get('leaders')) || (await this.ctx.storage.get('vip'));
    if (savedLeaders && Array.isArray(savedLeaders.slots)) {
      const base = this.defaultLeaders();
      savedLeaders.slots.forEach((s) => {
        const i = Number(s.slot) - 1;
        if (i >= 0 && i < base.slots.length) {
          base.slots[i] = {
            slot: i + 1,
            name: this.cleanLeaderName(s.name),
            answers: this.validAnswers(s.answers, this.R2.questions)
          };
        }
      });
      this.leadersData = base;
    }

    const saved = await this.ctx.storage.get('state');
    if (saved) {
      this.pidSeq = Number(saved.pidSeq) || 0;
      this.emojiSeq = Number(saved.emojiSeq) || 0;
      this.appear = saved.appear || {};
      if (typeof saved.photoReactsEnabled === 'boolean') this.photoReactsEnabled = saved.photoReactsEnabled;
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

    const activeByPid = new Map();
    for (const ws of this.ctx.getWebSockets()) {
      const att = this.getAttachment(ws);
      if (att.role === 'player' && att.pid) activeByPid.set(att.pid, att.sid);
    }
    for (const p of this.players.values()) {
      const sid = activeByPid.get(p.pid);
      p.connected = !!sid;
      p.socketId = sid || null;
    }
  }

  async saveLeaders() {
    await this.ctx.storage.put('leaders', this.leadersData);
  }

  async saveContent() {
    await this.ctx.storage.put('content', this.content);
  }

  async persist() {
    await this.ctx.storage.put('state', {
      pidSeq: this.pidSeq,
      emojiSeq: this.emojiSeq,
      appear: this.appear,
      photoReactsEnabled: this.photoReactsEnabled,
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
      // ignore closed socket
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
      this.liveContent.rounds[r].questions.forEach((_, i) => steps.push({ kind: 'q', round: r, i }));
      steps.push({ kind: r === 3 ? 'final' : 'board', round: r });
    }
    return steps;
  }

  shouldSkip(step) {
    if (step.round === 2 && this.readyLeaders().length === 0) return true;
    if (step.round === 3 && step.kind !== 'final' && this.players.size < 2) return true;
    return false;
  }

  buildQuestion(step) {
    const R = this.liveContent.rounds[step.round];
    const base = R.questions[step.i];
    if (!base) return null;
    const common = { i: step.i, total: R.questions.length, points: R.points, text: base.text };
    if (step.round === 1) return { ...common, mode: 'majority', options: base.options };
    if (step.round === 2) {
      const leaders = this.readyLeaders();
      if (!leaders.length) return null;
      const v = leaders[step.i % leaders.length];
      return {
        ...common,
        mode: 'leader',
        text: base.text.split('{LEADER}').join(v.name).split('{VIP}').join(v.name),
        options: base.options,
        leaderName: v.name,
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
          text: this.liveContent.test.text,
          options: this.liveContent.test.options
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

  async skipRound() {
    if (['lobby', 'final'].includes(this.game.phase)) return;
    await this.clearTimer();
    const curRound = this.game.round;
    for (;;) {
      this.game.stepIndex++;
      const step = this.game.steps[this.game.stepIndex];
      if (!step) {
        await this.enter({ kind: 'final', round: 3 });
        return;
      }
      if (this.shouldSkip(step)) continue;
      if (step.kind === 'final' || (step.kind === 'intro' && step.round > curRound)) {
        if (await this.enter(step)) return;
      }
    }
  }

  async addTime(extraMs = 10000) {
    if (this.game.phase !== 'ask') return;
    this.game.timerTotal += extraMs;
    if (this.game.paused) {
      this.game.pausedRemaining += extraMs;
    } else {
      const base = Math.max(Date.now(), this.game.deadline || Date.now());
      await this.setDeadline(base + extraMs);
    }
    await this.persist();
    this.broadcast();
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
    if (q.mode === 'leader') {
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
        if (q.mode === 'leader') p.r2Score = (p.r2Score || 0) + gain;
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
        return true;
      }
    }
    return false;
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
    this.activeContent = null;
    if (typeof this.ctx.storage.delete === 'function') {
      await this.ctx.storage.delete('activeContent');
    } else {
      await this.ctx.storage.put('activeContent', null);
    }
    await this.revalidateLeaders();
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
    const now = Date.now();
    if (this.nextCooldownMs > 0 && now - this.lastNextAt < this.nextCooldownMs) return;
    this.lastNextAt = now;

    switch (this.game.phase) {
      case 'lobby':
        this.activeContent = structuredClone(this.content);
        await this.ctx.storage.put('activeContent', this.activeContent);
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
      awards.push({ icon: '🔥', title: 'On Fire', detail: `${bestStreakVal}x streak`, winners: names });
    }

    const bestR2 = Math.max(0, ...all.map((p) => p.r2Score || 0));
    if (bestR2 > 0) {
      const names = all.filter((p) => (p.r2Score || 0) === bestR2).slice(0, 2).map((p) => `${p.emoji} ${p.name}`);
      awards.push({ icon: '🎯', title: 'Leader Mind Reader', detail: `${bestR2} ⭐ in Round 2`, winners: names });
    }

    const bestCorrect = Math.max(0, ...all.map((p) => p.correctCount || 0));
    if (bestCorrect >= 3) {
      const names = all.filter((p) => (p.correctCount || 0) === bestCorrect).slice(0, 2).map((p) => `${p.emoji} ${p.name}`);
      awards.push({ icon: '⭐', title: 'Crowd Favorite', detail: `${bestCorrect} matches`, winners: names });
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
    const meta = this.liveContent.rounds[this.game.round] || null;
    const leadersReady = this.readyLeaders();
    return {
      branding: this.liveContent.branding,
      phase: this.game.phase,
      serverNow: Date.now(),
      paused: this.game.paused,
      deadline: this.game.deadline,
      timerTotal: this.game.timerTotal,
      round: meta
        ? { n: this.game.round, title: meta.title, sub: meta.sub, blurb: meta.blurb, points: meta.points, total: meta.questions.length }
        : null,
      q: cur
        ? { i: cur.i, total: cur.total, text: cur.text, options: cur.options, mode: cur.mode, points: cur.points, leaderName: cur.leaderName || null, test: !!cur.test }
        : null,
      reveal: this.game.phase === 'reveal' ? this.game.reveal : null,
      awards: this.game.phase === 'final' ? this.computeAwards() : null,
      counts: this.game.phase === 'test' && cur ? this.tally(cur.options) : null,
      players: list,
      connectedCount: list.filter((p) => p.connected).length,
      answeredCount: list.filter((p) => p.connected && p.answered).length,
      leaders: {
        ready: leadersReady.map((v) => v.name),
        pending: this.leadersData.slots.filter((v) => !this.leaderReady(v)).map((v) => v.name || `Leader ${v.slot}`)
      },
      photoReactsEnabled: this.photoReactsEnabled,
      defaultKeyWarn: this.isDefaultHostKey,
      maxPlayers: this.S.maxPlayers,
      maxNameLength: this.S.maxNameLength,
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
    try { ws.send(JSON.stringify(payload)); } catch {}
  }

  sendStateTo(ws, base) {
    const att = this.getAttachment(ws);
    const out = { ...base };
    if (att.role === 'host') {
      out.leaderKey = this.leaderKey;
    } else if (att.pid) {
      const p = this.players.get(att.pid);
      if (p) out.you = this.youOf(p);
    }
    this.sendTo(ws, { ev: 'state', data: out });
  }

  broadcast(hostsOnly = false) {
    const base = this.publicState();
    for (const ws of this.ctx.getWebSockets()) {
      if (hostsOnly && this.getAttachment(ws).role !== 'host') continue;
      this.sendStateTo(ws, base);
    }
  }

  // --------------------------------------------------------------- HTTP + WS
  async fetch(request) {
    await this.ready;
    const url = new URL(request.url);
    const ipBucket = request.headers.get('cf-connecting-ip') || 'global';

    // ---- Leaders API (/api/leaders and legacy /api/vip)
    if ((url.pathname === '/api/leaders' || url.pathname === '/api/vip') && request.method === 'GET') {
      if (!this.checkRateLimit(ipBucket)) return jsonResponse({ error: 'Too many wrong attempts. Wait a few minutes.' }, 429);
      if (!this.leaderKeyOk(url.searchParams.get('key'))) {
        this.recordAuthFail(ipBucket);
        return jsonResponse({ error: 'Wrong key' }, 401);
      }
      this.clearAuthFail(ipBucket);
      const qs = this.content.rounds[2].questions;
      return jsonResponse({
        slots: this.leadersData.slots,
        defaults: this.content.leaderDefaultNames,
        questions: qs.map((q) => ({ id: q.id, text: q.text, options: q.options }))
      });
    }

    if ((url.pathname === '/api/leaders' || url.pathname === '/api/vip') && request.method === 'POST') {
      if (!this.checkRateLimit(ipBucket)) return jsonResponse({ error: 'Too many wrong attempts. Wait a few minutes.' }, 429);
      let b;
      try { b = await request.json(); } catch { return jsonResponse({ error: 'Invalid JSON' }, 400); }
      if (!this.leaderKeyOk(b && b.key)) {
        this.recordAuthFail(ipBucket);
        return jsonResponse({ error: 'Wrong key' }, 401);
      }
      this.clearAuthFail(ipBucket);
      const slot = Number(b && b.slot);
      if (!Number.isInteger(slot) || slot < 1 || slot > this.content.settings.leaderSlots) {
        return jsonResponse({ error: 'Invalid slot' }, 400);
      }
      const qs = this.content.rounds[2].questions;
      this.leadersData.slots[slot - 1] = {
        slot,
        name: this.cleanLeaderName(b.name),
        answers: this.validAnswers(b.answers, qs)
      };
      await this.saveLeaders();
      this.broadcast();
      return jsonResponse({ ok: true, ready: this.leaderReady(this.leadersData.slots[slot - 1], qs) });
    }

    // ---- Admin Live Content Editor API
    if (url.pathname === '/api/admin/content' && request.method === 'GET') {
      if (!this.checkRateLimit(ipBucket)) return jsonResponse({ error: 'Too many wrong attempts. Wait a few minutes.' }, 429);
      if (!this.keyOk(url.searchParams.get('key'))) {
        this.recordAuthFail(ipBucket);
        return jsonResponse({ error: 'Wrong key' }, 401);
      }
      this.clearAuthFail(ipBucket);
      const qs = this.content.rounds[2].questions;
      return jsonResponse({
        ok: true,
        content: this.content,
        inGame: this.game.phase !== 'lobby',
        leaderKey: this.leaderKey,
        leaders: {
          slots: this.leadersData.slots,
          readyCount: this.readyLeaders(qs).length
        }
      });
    }

    if (url.pathname === '/api/admin/content' && request.method === 'POST') {
      if (!this.checkRateLimit(ipBucket)) return jsonResponse({ error: 'Too many wrong attempts. Wait a few minutes.' }, 429);
      let b;
      try { b = await request.json(); } catch { return jsonResponse({ error: 'Invalid JSON' }, 400); }
      if (!this.keyOk(b && b.key)) {
        this.recordAuthFail(ipBucket);
        return jsonResponse({ error: 'Wrong key' }, 401);
      }
      this.clearAuthFail(ipBucket);
      this.content = sanitizeContent(b.content, this.defaultContent);
      await this.saveContent();
      const inGame = this.game.phase !== 'lobby';
      if (!inGame) await this.revalidateLeaders();
      this.broadcast();
      return jsonResponse({ ok: true, content: this.content, inGame });
    }

    if (url.pathname === '/api/admin/reset-content' && request.method === 'POST') {
      if (!this.checkRateLimit(ipBucket)) return jsonResponse({ error: 'Too many wrong attempts. Wait a few minutes.' }, 429);
      let b;
      try { b = await request.json(); } catch { return jsonResponse({ error: 'Invalid JSON' }, 400); }
      if (!this.keyOk(b && b.key)) {
        this.recordAuthFail(ipBucket);
        return jsonResponse({ error: 'Wrong key' }, 401);
      }
      this.clearAuthFail(ipBucket);
      this.content = structuredClone(this.defaultContent);
      await this.saveContent();
      if (this.game.phase === 'lobby') await this.revalidateLeaders();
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
        let reclaimed = false;

        if (!p) {
          if (!name) return ack({ ok: false, error: 'Type your name first.' });
          const existing = [...this.players.values()].find((x) => x.name.toLowerCase() === name.toLowerCase());
          if (existing) {
            if (existing.connected) {
              return ack({ ok: false, error: `“${name}” is already online. Add an initial, e.g. “${name} R.”` });
            }
            // Reclaim offline player session
            p = existing;
            p.token = randomHex(12);
            reclaimed = true;
          } else {
            if (this.players.size >= this.S.maxPlayers) return ack({ ok: false, error: 'Lobby is full.' });
            p = this.createPlayer(name, emoji);
          }
        }
        if (emoji && EMOJIS.includes(emoji)) p.emoji = emoji;

        // Notify and detach any previous tab holding this player
        if (p.socketId && p.socketId !== att.sid) {
          for (const other of this.ctx.getWebSockets()) {
            const oAtt = this.getAttachment(other);
            if (oAtt.sid === p.socketId) {
              this.setAttachment(other, { sid: oAtt.sid, role: 'anon', pid: null });
              this.sendTo(other, { ev: 'replaced' });
            }
          }
        }
        p.socketId = att.sid;
        p.connected = true;
        this.setAttachment(ws, { sid: att.sid, role: 'player', pid: p.pid });
        await this.maybeShortenTimer();
        await this.persist();
        ack({ ok: true, token: p.token, you: this.youOf(p), reclaimed });
        this.broadcast();
        return;
      }

      if (ev === 'leave') {
        if (this.game.phase !== 'lobby') return ack({ ok: false, error: 'Game already started.' });
        const p = this.players.get(att.pid);
        if (p) {
          this.players.delete(p.pid);
          this.game.answers.delete(p.pid);
        }
        this.setAttachment(ws, { sid: att.sid, role: 'anon', pid: null });
        await this.persist();
        ack({ ok: true });
        this.broadcast();
        return;
      }

      if (ev === 'answer') {
        const p = this.players.get(att.pid);
        if (!p) return ack({ ok: false, error: 'Join the lobby first.' });
        if (!['ask', 'test'].includes(this.game.phase)) return ack({ ok: false, error: 'Time is up!' });
        const id = data && data.optionId;
        if (!this.game.cur || !this.game.cur.options.some((o) => o.id === id)) {
          return ack({ ok: false, error: 'Invalid option.' });
        }
        this.game.answers.set(p.pid, id);
        const shortened = await this.maybeShortenTimer();
        await this.persist();
        ack({ ok: true });
        // During 'ask', only hosts need live answeredCount unless deadline shortened for everyone
        this.broadcast(this.game.phase === 'ask' && !shortened);
        return;
      }

      if (ev === 'react') {
        const p = this.players.get(att.pid);
        const emoji = data && data.emoji;
        if (!p || !REACTIONS.includes(emoji)) return;
        const now = Date.now();
        if (now - (this.lastReactAt.get(att.sid) || 0) < 500) return;
        this.lastReactAt.set(att.sid, now);
        for (const other of this.ctx.getWebSockets()) {
          if (this.getAttachment(other).role === 'host') {
            this.sendTo(other, { ev: 'react', data: { emoji, name: p.name, avatar: p.emoji } });
          }
        }
        return;
      }

      if (ev === 'reactPhoto') {
        if (!this.photoReactsEnabled) return ack({ ok: false, error: 'Photo reactions are paused by host.' });
        const p = this.players.get(att.pid);
        if (!p) return ack({ ok: false, error: 'Join first.' });
        const img = data && typeof data.img === 'string' ? data.img : '';
        if (!img.startsWith('data:image/jpeg;base64,') || img.length > MAX_PHOTO_DATA_LEN) {
          return ack({ ok: false, error: 'Photo too large or invalid.' });
        }
        const now = Date.now();
        if (now - (this.lastPhotoAt.get(att.sid) || 0) < 4000) {
          return ack({ ok: false, error: 'Wait a few seconds before sending another photo.' });
        }
        this.lastPhotoAt.set(att.sid, now);
        for (const other of this.ctx.getWebSockets()) {
          if (this.getAttachment(other).role === 'host') {
            this.sendTo(other, { ev: 'reactPhoto', data: { img, name: p.name, avatar: p.emoji } });
          }
        }
        ack({ ok: true });
        return;
      }

      if (ev === 'host:hello') {
        if (!this.checkRateLimit('ws:' + att.sid)) return ack({ ok: false, rateLimited: true });
        if (!this.keyOk(data && data.key)) {
          this.recordAuthFail('ws:' + att.sid);
          return ack({ ok: false });
        }
        this.clearAuthFail('ws:' + att.sid);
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
      } else if (ev === 'host:addTime') {
        await this.addTime(10000);
      } else if (ev === 'host:skipRound') {
        await this.skipRound();
      } else if (ev === 'host:togglePhotos') {
        this.photoReactsEnabled = !this.photoReactsEnabled;
        await this.persist();
        this.broadcast();
      } else if (ev === 'host:reset') {
        await this.resetGame();
      } else if (ev === 'host:kickOffline') {
        if (this.game.phase !== 'lobby') return;
        for (const [pid, p] of this.players) {
          if (!p.connected) this.players.delete(pid);
        }
        await this.persist();
        this.broadcast();
      } else if (ev === 'host:clearLobby') {
        if (this.game.phase !== 'lobby') return;
        this.players.clear();
        this.game.answers.clear();
        for (const other of this.ctx.getWebSockets()) {
          const oAtt = this.getAttachment(other);
          if (oAtt.role === 'player') {
            this.setAttachment(other, { sid: oAtt.sid, role: 'anon', pid: null });
            this.sendTo(other, { ev: 'kicked' });
          }
        }
        await this.persist();
        this.broadcast();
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
      ack({ ok: false, error: 'Server error. Try again.' });
    }
  }

  async webSocketClose(ws) {
    await this.ready;
    const att = this.getAttachment(ws);
    this.lastReactAt.delete(att.sid);
    this.lastPhotoAt.delete(att.sid);
    this.authFails.delete('ws:' + att.sid);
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
