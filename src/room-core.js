import { getContent, sanitizeContent } from './content.js';
import { FACE_IDS } from './avatars.js';
import { normName, faceForName } from './names.js';
export { normName, faceForName };

// Christian Christmas Fellowship avatars
export const EMOJIS = [
  '⭐', '🕊️', '✝️', '📖', '🌟', '🎄', '🔔', '🎁', '🎶',
  '👼', '🐑', '👑', '🍞', '❤️', '🙌', '✨', '🎵', '🌿', '💛'
];

export const personOf = (p) => ({ pid: p.pid, name: p.name, emoji: p.emoji, face: p.face || '', photo: p.photoRev || 0 });

// Visitor face cut-outs: a small JPEG (oval-masked by CSS on the clients). Hard caps keep DO storage values far below 128 KB.
const PHOTO_PREFIX = 'data:image/jpeg;base64,';
const MAX_FACE_B64 = 70000;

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
    this.hostPowers = false;           // when false the projector page cannot run host controls (admin page only)
    this.photoCache = new Map();       // pid -> { rev, b64 } (lazy; source of truth is DO storage 'photo:<pid>')
    this.reactWin = { t: 0, n: 0 };

    // In-memory rate limits
    this.lastReactAt = new Map();      // sid -> ts
    this.lastPhotoAt = new Map();      // sid -> ts
    this.lastFaceAt = new Map();       // sid -> ts (face photo uploads)
    this.authFails = new Map();        // bucket -> { count, resetAt }
    this.announce = null;              // { id, text, until } shown on the projector + phones (not persisted)
    this.undoSlot = null;              // last reversible admin change: score adjust / kick (60s window)
    this.announceSeq = 0;
    this.sidIp = new Map();            // socket sid -> client IP bucket (so reconnecting can't dodge the key rate limit)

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
    if (this.authFails.size > 200) {
      for (const [k, v] of this.authFails) {
        if (v.resetAt <= now) this.authFails.delete(k);
      }
    }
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
      phase: 'lobby', // lobby | test | intro | leader_pick | ask | reveal | board | awards | final | party
      steps: [],
      stepIndex: -1,
      round: 0,
      cur: null,
      answers: new Map(),
      reveal: null,
      deadline: null,
      timerTotal: 0,
      paused: false,
      pausedRemaining: 0,
      lastPreReveal: null,
      awards: null,
      awardIdx: 0,
      tiebreak: null,      // null = decide from the scores when Round 4 is reached, true/false = forced by the host
      tbContenders: null,  // pids tied for #1 when the tiebreaker was triggered automatically
      ansRem: {}           // pid -> ms left when the (latest) answer arrived, for the trivia speed bonus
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
      if (typeof saved.hostPowers === 'boolean') this.hostPowers = saved.hostPowers;
      this.players = new Map();
      for (const p of saved.players || []) {
        this.players.set(p.pid, {
          streak: 0,
          bestStreak: 0,
          correctCount: 0,
          r2Score: 0,
          photoRev: 0,
          rtSum: 0,
          rtN: 0,
          lastSecs: 0,
          changes: 0,
          reacts: 0,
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
      hostPowers: this.hostPowers,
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
    }
  }

  // -------------------------------------------------------------- game logic
  faceTakenBy(face, exceptPid) {
    if (!face) return null;
    for (const x of this.players.values()) {
      if (x.face === face && x.pid !== exceptPid) return x;
    }
    return null;
  }

  createPlayer(name, preferredEmoji, face) {
    const emoji = EMOJIS.includes(preferredEmoji)
      ? preferredEmoji
      : EMOJIS[this.emojiSeq++ % EMOJIS.length];
    const p = {
      pid: String(++this.pidSeq),
      token: randomHex(12),
      name,
      emoji,
      face: face || '',
      score: 0,
      roundGain: 0,
      streak: 0,
      bestStreak: 0,
      correctCount: 0,
      r2Score: 0,
      photoRev: 0,
      rtSum: 0,
      rtN: 0,
      lastSecs: 0,
      changes: 0,
      reacts: 0,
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

  // How strongly player `p` matches the spotlight leader of question `q` (lower = stronger, 99 = no match).
  //   0 locked in this question · 1 owns the leader's reserved face · 2 exact name (titles ignored) · 3 name contains it
  // Only the strongest tier actually present in the room counts, so "Mercy Grace" can never
  // take the hot seat while the real Mercy (face or exact name) is in the game.
  leaderTier(p, q) {
    if (!p || !q || q.mode !== 'leader') return 99;
    if (q.leaderPid && p.pid === q.leaderPid) return 0;
    const lf = String(q.leaderFace || '').toLowerCase();
    if (lf && p.face && p.face.toLowerCase() === lf) return 1;
    const ln = normName(q.leaderName);
    const pn = normName(p.name);
    if (!ln || !pn) return 99;
    if (pn === ln) return 2;
    if ((' ' + pn + ' ').includes(' ' + ln + ' ')) return 3;
    return 99;
  }

  bestLeaderTier(q) {
    let best = 99;
    for (const p of this.players.values()) {
      const t = this.leaderTier(p, q);
      if (t < best) best = t;
    }
    return best;
  }

  isPlayerLeaderFor(p, q) {
    if (!p || !q || q.mode !== 'leader') return false;
    const t = this.leaderTier(p, q);
    return t < 99 && t === this.bestLeaderTier(q);
  }

  leaderCandidates(q) {
    if (!q || q.mode !== 'leader') return [];
    const best = this.bestLeaderTier(q);
    if (best === 99) return [];
    return [...this.players.values()].filter((p) => this.leaderTier(p, q) === best);
  }

  findLeaderPlayer(q) {
    const c = this.leaderCandidates(q);
    if (!c.length) return null;
    return c.find((p) => p.connected) || c[0];
  }

  // Leaders (from the live content) and the face reserved for each of them.
  leaderRoster() {
    const seen = new Map();
    for (const q of this.liveContent.rounds[2].questions) {
      const name = q.leaderName;
      if (!name) continue;
      const key = normName(name);
      if (seen.has(key)) continue;
      const face = FACE_IDS.has(String(q.leaderFace || '').toLowerCase()) ? String(q.leaderFace).toLowerCase() : '';
      seen.set(key, { name, face, role: q.leaderRole || '' });
    }
    return [...seen.values()];
  }

  // Returns the leader's name if `face` is reserved for a leader and `name` is not that leader.
  faceReservedAgainst(face, name) {
    if (!face) return null;
    for (const r of this.leaderRoster()) {
      if (r.face === face && normName(name) !== normName(r.name)) return r.name;
    }
    return null;
  }

  findPreSavedLeaderAnswer(base, leaderName) {
    const ln = normName(leaderName);
    for (const slot of this.leadersData.slots || []) {
      const sn = normName(slot.name);
      if (sn && ln && (sn === ln || (' ' + sn + ' ').includes(' ' + ln + ' ')) && slot.answers && slot.answers[base.id]) {
        return { truthId: slot.answers[base.id], name: slot.name };
      }
    }
    return null;
  }

  buildSteps() {
    const steps = [{ kind: 'test' }];
    for (const r of [1, 2, 3]) {
      steps.push({ kind: 'intro', round: r });
      this.liveContent.rounds[r].questions.forEach((_, i) => steps.push({ kind: 'q', round: r, i }));
      steps.push({ kind: 'board', round: r });
      if (r === 3) {
        steps.push({ kind: 'intro', round: 4 });
        this.liveContent.rounds[4].questions.forEach((_, i) => steps.push({ kind: 'q', round: 4, i }));
        steps.push({ kind: 'awards', round: 3 }, { kind: 'final', round: 3 }, { kind: 'party', round: 3 });
      }
    }
    return steps;
  }

  shouldSkip(step) {
    if (step.round === 4) {
      if (this.game.tiebreak == null) {
        const tied = this.tiedForFirst();
        this.game.tiebreak = tied.length >= 2;
        this.game.tbContenders = tied.length >= 2 ? tied : null;
      }
      return !this.game.tiebreak;
    }
    if (step.kind === 'final' || step.kind === 'party') return false;
    if (step.kind === 'awards') return this.computeAwards().length === 0;
    if (step.round === 3 && this.players.size < 2) return true;
    return false;
  }

  buildQuestion(step) {
    const R = this.liveContent.rounds[step.round];
    const base = R.questions[step.i];
    if (!base) return null;
    const common = { i: step.i, total: R.questions.length, points: R.points, text: base.text };
    if (step.round === 1) return { ...common, mode: 'majority', options: base.options };
    if (step.round === 4) return { ...common, mode: 'trivia', options: base.options, correctId: base.correctId };
    if (step.round === 2) {
      const defNames = this.liveContent.leaderDefaultNames || [];
      let leaderName = base.leaderName || defNames[step.i % Math.max(1, defNames.length)] || 'Leader';
      const leaderFace = String(base.leaderFace || faceForName(leaderName) || '').toLowerCase();
      const leaderRole = base.leaderRole || '';
      let truthId = null;

      // Optional backup: if pre-answered at /leaders, use it and go straight to 'ask'
      const pre = this.findPreSavedLeaderAnswer(base, leaderName);
      if (pre) {
        truthId = pre.truthId;
        if (!base.leaderName && pre.name) leaderName = pre.name;
      } else if (!base.leaderName) {
        const ready = this.readyLeaders();
        if (ready.length) {
          const v = ready[step.i % ready.length];
          leaderName = v.name;
          truthId = v.answers[base.id] || null;
        }
      }

      const qObj = {
        ...common,
        mode: 'leader',
        text: base.text.split('{LEADER}').join(leaderName).split('{VIP}').join(leaderName),
        options: base.options,
        leaderName,
        leaderFace,
        leaderRole,
        leaderPid: null,
        truthId
      };
      return qObj;
    }
    const picks = this.drawPlayers(4);
    if (!picks) return null;
    return {
      ...common,
      mode: 'majority',
      options: picks.map((p) => ({ id: 'p' + p.pid, label: p.name, emoji: p.emoji, face: p.face || '', pid: p.pid, photo: p.photoRev || 0 }))
    };
  }

  async enter(step) {
    await this.clearTimer();
    this.game.paused = false;
    this.game.reveal = null;
    this.game.lastPreReveal = null;
    this.game.answers = new Map();
    this.game.ansRem = {};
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
        this.game.cur = q;
        if (q.mode === 'leader' && !q.truthId) {
          this.game.phase = 'leader_pick';
          this.game.timerTotal = 0;
        } else {
          this.game.phase = 'ask';
          this.game.timerTotal = this.S.questionSeconds * 1000;
          await this.setDeadline(Date.now() + this.game.timerTotal);
        }
        break;
      }
      case 'board':
        this.game.phase = 'board';
        break;
      case 'awards':
        this.game.phase = 'awards';
        this.game.awards = this.computeAwards();
        this.game.awardIdx = 0;
        break;
      case 'final':
        this.game.phase = 'final';
        break;
      case 'party':
        this.game.phase = 'party';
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
    if (['lobby', 'final', 'party'].includes(this.game.phase)) return;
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
      if (step.kind === 'awards' || step.kind === 'final' || (step.kind === 'intro' && step.round > curRound)) {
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
    if (!q || !Array.isArray(q.options)) return;
    const counts = this.tally(q.options);
    let winners;
    if (q.mode === 'leader') {
      winners = [q.truthId];
    } else if (q.mode === 'trivia') {
      winners = [q.correctId];
    } else {
      const max = Math.max(0, ...Object.values(counts));
      winners = max > 0 ? q.options.filter((o) => counts[o.id] === max).map((o) => o.id) : [];
    }

    this.game.lastPreReveal = [...this.players.values()].map((p) => [
      p.pid,
      {
        score: p.score,
        roundGain: p.roundGain,
        streak: p.streak || 0,
        bestStreak: p.bestStreak || 0,
        correctCount: p.correctCount || 0,
        r2Score: p.r2Score || 0
      }
    ]);

    const deltas = {};
    const bonuses = {};
    let awarded = 0;
    let totalAnswers = 0;

    for (const p of this.players.values()) {
      if (q.mode === 'leader' && this.isPlayerLeaderFor(p, q)) {
        // Spotlight leader gets base points for being in the hot seat and keeps their streak
        deltas[p.pid] = q.points;
        p.score += q.points;
        p.roundGain += q.points;
        continue;
      }
      const oid = this.game.answers.get(p.pid);
      if (oid !== undefined) totalAnswers++;
      if (q.mode === 'trivia') {
        // Sudden death: +points for a correct answer plus up to +50 for speed. In an automatic tiebreaker only the tied contenders score.
        const eligible = !this.game.tbContenders || this.game.tbContenders.includes(p.pid);
        if (eligible && oid !== undefined && winners.includes(oid)) {
          const total = Math.max(1, this.game.timerTotal || 1);
          const rem = Math.min(total, Math.max(0, Number(this.game.ansRem && this.game.ansRem[p.pid]) || 0));
          const bonus = Math.round((50 * rem) / total);
          deltas[p.pid] = q.points + bonus;
          if (bonus) bonuses[p.pid] = bonus;
          p.score += q.points + bonus;
          p.roundGain += q.points + bonus;
          awarded++;
        }
        continue;
      }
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
    this.game.deadline = null;
    this.game.timerTotal = 0;
    await this.persist();
    this.broadcast();
  }

  async maybeShortenTimer() {
    if (this.game.phase !== 'ask' || this.game.paused || !this.game.deadline) return;
    const cur = this.game.cur;
    const connected = [...this.players.values()].filter(
      (p) => p.connected && !(cur && cur.mode === 'leader' && this.isPlayerLeaderFor(p, cur))
    );
    if (connected.length && connected.every((p) => this.game.answers.has(p.pid))) {
      // If some joined players are offline right now (phone blip), give them a real chance to come back and answer.
      const offline = [...this.players.values()].filter(
        (p) => !p.connected && !(cur && cur.mode === 'leader' && this.isPlayerLeaderFor(p, cur))
      ).length;
      const grace = offline > 0 ? Math.max(this.S.allAnsweredGraceMs, 8000) : this.S.allAnsweredGraceMs;
      const target = Date.now() + grace;
      if (this.game.deadline - target > 300) {
        await this.setDeadline(target);
        return true;
      }
    }
    return false;
  }

  async reopenQuestion() {
    if (!['ask', 'reveal'].includes(this.game.phase) || !this.game.cur) return false;
    await this.clearTimer();
    if (this.game.phase === 'reveal' && Array.isArray(this.game.lastPreReveal)) {
      for (const [pid, snap] of this.game.lastPreReveal) {
        const p = this.players.get(pid);
        if (p && snap) {
          p.score = snap.score;
          p.roundGain = snap.roundGain;
          p.streak = snap.streak;
          p.bestStreak = snap.bestStreak;
          p.correctCount = snap.correctCount;
          p.r2Score = snap.r2Score;
        }
      }
    }
    this.game.reveal = null;
    this.game.lastPreReveal = null;
    this.game.answers = new Map();
    this.game.paused = false;
    if (this.game.cur.mode === 'leader' && !this.game.cur.truthId) {
      this.game.phase = 'leader_pick';
      this.game.timerTotal = 0;
    } else {
      this.game.phase = 'ask';
      this.game.timerTotal = this.S.questionSeconds * 1000;
      await this.setDeadline(Date.now() + this.game.timerTotal);
    }
    await this.persist();
    this.broadcast();
    return true;
  }

  async leaderOverride(optionId) {
    if (this.game.phase !== 'leader_pick' || !this.game.cur) return false;
    if (!this.game.cur.options.some((o) => o.id === optionId)) return false;
    this.game.cur.truthId = optionId;
    this.game.phase = 'ask';
    this.game.answers = new Map();
    this.game.paused = false;
    this.game.timerTotal = this.S.questionSeconds * 1000;
    await this.setDeadline(Date.now() + this.game.timerTotal);
    await this.persist();
    this.broadcast();
    return true;
  }

  // ---- visitor face photos (camera-first join)
  cleanFacePhoto(dataUrl) {
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith(PHOTO_PREFIX)) return null;
    const b64 = dataUrl.slice(PHOTO_PREFIX.length);
    if (b64.length < 200 || b64.length > MAX_FACE_B64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return null;
    try {
      const head = atob(b64.slice(0, 8));
      if (head.charCodeAt(0) !== 0xff || head.charCodeAt(1) !== 0xd8 || head.charCodeAt(2) !== 0xff) return null;
    } catch { return null; }
    return b64;
  }

  async setPlayerPhoto(p, dataUrl) {
    const b64 = this.cleanFacePhoto(dataUrl);
    if (!b64) return false;
    p.photoRev = (Number(p.photoRev) || 0) + 1;
    await this.ctx.storage.put('photo:' + p.pid, b64);
    this.photoCache.set(p.pid, { rev: p.photoRev, b64 });
    return true;
  }

  async getPhotoB64(pid) {
    const hit = this.photoCache.get(pid);
    if (hit) return hit.b64;
    const v = await this.ctx.storage.get('photo:' + pid);
    if (typeof v !== 'string') return null;
    if (this.photoCache.size > 120) this.photoCache.clear();
    this.photoCache.set(pid, { rev: 0, b64: v });
    return v;
  }

  async adjustScore(pid, delta) {
    const p = this.players.get(String(pid));
    const d = Number(delta);
    // Bounded so a typo / crafted request can never push a score to Infinity (JSON turns that into null).
    if (!p || !Number.isFinite(d) || d === 0 || Math.abs(d) > 100000) return false;
    const prev = p.score;
    p.score = Math.min(1000000, Math.max(0, Math.round(p.score + d)));
    if (p.score === prev) return true;
    this.undoSlot = { kind: 'score', label: `${p.name}: score ${prev} ↩`, pid: p.pid, prev, until: Date.now() + 60000 };
    await this.persist();
    this.broadcast();
    return true;
  }

  async kickPlayer(pid) {
    const p = this.players.get(String(pid));
    if (!p) return false;
    this.undoSlot = {
      kind: 'kick',
      label: `Kicked ${p.name}`,
      player: structuredClone(p),
      answer: this.game.answers.get(p.pid) || null,
      qKey: this.qKey(),
      until: Date.now() + 60000
    };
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
    return true;
  }

  qKey() {
    const c = this.game.cur;
    return `${this.game.phase}|${this.game.round}|${c ? c.i : ''}`;
  }

  async undoLast() {
    const u = this.undoSlot;
    if (!u || u.until < Date.now()) { this.undoSlot = null; return { ok: false, error: 'Nothing to undo (60 second window).' }; }
    if (u.kind === 'score') {
      const p = this.players.get(u.pid);
      if (!p) return { ok: false, error: 'That player is gone.' };
      p.score = u.prev;
    } else if (u.kind === 'kick') {
      const pl = u.player;
      if (this.players.has(pl.pid)) return { ok: false, error: 'Already restored.' };
      const clash = [...this.players.values()].find((x) => x.name.toLowerCase() === pl.name.toLowerCase());
      if (clash) return { ok: false, error: `Someone named “${pl.name}” joined since. Remove them first.` };
      const restored = { ...pl, connected: false, socketId: null };
      if (restored.face && this.faceTakenBy(restored.face, null)) restored.face = '';
      this.players.set(restored.pid, restored);
      if (u.answer && u.qKey === this.qKey() && ['ask', 'test'].includes(this.game.phase)) this.game.answers.set(restored.pid, u.answer);
    }
    this.undoSlot = null;
    await this.persist();
    this.broadcast();
    return { ok: true };
  }

  // ---- announcements (projector + phones)
  async setAnnounce(text, seconds = 15) {
    const t = String(text == null ? '' : text)
      .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff<>]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140);
    if (!t) return false;
    const sec = Math.min(120, Math.max(3, Math.round(Number(seconds) || 15)));
    this.announce = { id: ++this.announceSeq, text: t, until: Date.now() + sec * 1000 };
    this.broadcast();
    return true;
  }

  clearAnnounce() {
    this.announce = null;
    this.broadcast();
  }

  async callMissingLeaders() {
    const missing = this.leaderStatus().filter((r) => !r.online).map((r) => r.name);
    if (!missing.length) return { ok: false, error: 'All leaders are already online. 🎉' };
    const list = missing.length === 1 ? missing[0] : missing.slice(0, -1).join(', ') + ' & ' + missing[missing.length - 1];
    await this.setAnnounce(`📣 ${list}: please join the game on your phone now!`, 30);
    return { ok: true, names: missing };
  }

  // Per-leader status, computed with exactly the same matching the game uses.
  leaderStatus() {
    return this.leaderRoster().map((r) => {
      const q = { mode: 'leader', leaderName: r.name, leaderFace: r.face };
      const cands = this.leaderCandidates(q);
      const m = cands.find((p) => p.connected) || cands[0] || null;
      const ln = normName(r.name);
      const bs = this.leadersData.slots.find((sl) => {
        const sn = normName(sl.name);
        return sn && ln && (sn === ln || (' ' + sn + ' ').includes(' ' + ln + ' ')) && Object.keys(sl.answers || {}).length > 0;
      });
      return { name: r.name, face: r.face, role: r.role, joined: !!m, online: !!(m && m.connected), playerName: m ? m.name : '', backup: !!bs, backupSlot: bs ? bs.slot : 0 };
    });
  }

  async clearBackups(slot) {
    if (slot == null) this.leadersData = this.defaultLeaders();
    else {
      const i = Number(slot) - 1;
      if (!Number.isInteger(i) || i < 0 || i >= this.leadersData.slots.length) return false;
      this.leadersData.slots[i] = { slot: i + 1, name: '', answers: {} };
    }
    await this.saveLeaders();
    this.broadcast();
    return true;
  }

  // ---- full backup / restore
  async exportAll() {
    const photos = {};
    for (const p of this.players.values()) {
      if (p.photoRev) { const b = await this.getPhotoB64(p.pid); if (b) photos[p.pid] = b; }
    }
    return {
      app: 'jlbc-fellowship',
      version: 2,
      exportedAt: Date.now(),
      content: this.content,
      activeContent: this.activeContent,
      leaders: this.leadersData,
      state: {
        pidSeq: this.pidSeq,
        emojiSeq: this.emojiSeq,
        appear: this.appear,
        photoReactsEnabled: this.photoReactsEnabled,
        hostPowers: this.hostPowers,
        players: [...this.players.values()].map((p) => ({ ...p, connected: false, socketId: null })),
        game: { ...this.game, answers: [...this.game.answers.entries()] }
      },
      photos
    };
  }

  async importAll(d) {
    if (!d || d.app !== 'jlbc-fellowship' || !d.state || !Array.isArray(d.state.players)) {
      return { ok: false, error: 'This is not a game backup file.' };
    }
    if (d.state.players.length > 300) return { ok: false, error: 'Backup has too many players.' };
    const PH = new Set(['lobby', 'test', 'intro', 'leader_pick', 'ask', 'reveal', 'board', 'awards', 'final', 'party']);
    const content = sanitizeContent(d.content, this.defaultContent);
    const gamePhase = d.state.game && PH.has(d.state.game.phase) ? d.state.game.phase : 'lobby';
    const activeContent = gamePhase !== 'lobby' ? sanitizeContent(d.activeContent || d.content, this.defaultContent) : null;

    this.content = content;
    this.activeContent = activeContent;
    await this.saveContent();
    if (activeContent) await this.ctx.storage.put('activeContent', activeContent);
    else await this.ctx.storage.delete('activeContent');

    // players
    const players = new Map();
    const names = new Set();
    const faces = new Set();
    let maxPid = 0;
    for (const raw of d.state.players) {
      if (!raw || typeof raw !== 'object') continue;
      const pid = String(raw.pid || '').replace(/[^0-9]/g, '');
      const name = this.cleanName(typeof raw.name === 'string' ? raw.name : '');
      if (!pid || !name || players.has(pid) || names.has(name.toLowerCase())) continue;
      const face = typeof raw.face === 'string' && FACE_IDS.has(raw.face) && !faces.has(raw.face) ? raw.face : '';
      if (face) faces.add(face);
      names.add(name.toLowerCase());
      maxPid = Math.max(maxPid, Number(pid));
      const num = (v, max = 1000000) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(0, Math.round(Number(v)))) : 0);
      players.set(pid, {
        pid,
        token: typeof raw.token === 'string' && /^[0-9a-f]{8,64}$/.test(raw.token) ? raw.token : randomHex(12),
        name,
        emoji: EMOJIS.includes(raw.emoji) ? raw.emoji : EMOJIS[0],
        face,
        score: num(raw.score),
        roundGain: num(raw.roundGain),
        streak: num(raw.streak, 1000),
        bestStreak: num(raw.bestStreak, 1000),
        correctCount: num(raw.correctCount, 1000),
        r2Score: num(raw.r2Score),
        photoRev: 0,
        rtSum: num(raw.rtSum, 100000000),
        rtN: num(raw.rtN, 1000),
        lastSecs: num(raw.lastSecs, 1000),
        changes: num(raw.changes, 1000),
        reacts: num(raw.reacts, 10000),
        connected: false,
        socketId: null
      });
    }
    // face photos (validated again: a backup file is untrusted input)
    this.photoCache.clear();
    const ph = d.photos && typeof d.photos === 'object' ? d.photos : {};
    for (const [pid, p] of players) {
      const b64 = typeof ph[pid] === 'string' ? this.cleanFacePhoto(PHOTO_PREFIX + ph[pid]) : null;
      if (b64) {
        p.photoRev = Math.floor(Date.now() / 1000); // new revision so edge/browser caches of an older pid are never reused
        await this.ctx.storage.put('photo:' + pid, b64);
        this.photoCache.set(pid, { rev: p.photoRev, b64 });
      }
    }
    this.players = players;
    this.pidSeq = Math.max(Number(d.state.pidSeq) || 0, maxPid);
    this.emojiSeq = Number(d.state.emojiSeq) || 0;
    this.appear = d.state.appear && typeof d.state.appear === 'object' ? d.state.appear : {};
    if (typeof d.state.photoReactsEnabled === 'boolean') this.photoReactsEnabled = d.state.photoReactsEnabled;
    if (typeof d.state.hostPowers === 'boolean') this.hostPowers = d.state.hostPowers;

    // game
    await this.clearTimer();
    const g = d.state.game && typeof d.state.game === 'object' ? d.state.game : {};
    const steps = Array.isArray(g.steps) ? g.steps.filter((x) => x && typeof x.kind === 'string').slice(0, 200) : [];
    this.game = {
      ...this.newGame(),
      phase: steps.length ? gamePhase : 'lobby',
      steps,
      stepIndex: Math.min(steps.length - 1, Number.isInteger(g.stepIndex) ? g.stepIndex : -1),
      round: [0, 1, 2, 3, 4].includes(g.round) ? g.round : 0,
      cur: g.cur && typeof g.cur === 'object' && Array.isArray(g.cur.options) ? g.cur : null,
      answers: new Map((Array.isArray(g.answers) ? g.answers : []).filter((a) => Array.isArray(a) && players.has(String(a[0]))).map((a) => [String(a[0]), a[1]])),
      reveal: g.reveal && typeof g.reveal === 'object' ? g.reveal : null,
      timerTotal: Number.isFinite(g.timerTotal) ? g.timerTotal : 0,
      paused: !!g.paused,
      awards: Array.isArray(g.awards) ? g.awards.slice(0, 12).filter((a) => a && typeof a.title === 'string' && Array.isArray(a.people)).map((a) => ({ icon: String(a.icon || '🏆').slice(0, 8), title: String(a.title).slice(0, 60), tag: String(a.tag || '').slice(0, 60), detail: String(a.detail || '').slice(0, 80), winners: (Array.isArray(a.winners) ? a.winners : []).slice(0, 3).map((x) => String(x).slice(0, 40)), people: a.people.slice(0, 3).map((x) => ({ pid: String((x && x.pid) || ''), name: String((x && x.name) || '').slice(0, 24), emoji: String((x && x.emoji) || ''), face: FACE_IDS.has(x && x.face) ? x.face : '', photo: Number(x && x.photo) || 0 })), pids: (Array.isArray(a.pids) ? a.pids : []).slice(0, 3).map(String) })) : null,
      awardIdx: Number.isInteger(g.awardIdx) && g.awardIdx >= 0 ? Math.min(g.awardIdx, 12) : 0
    };
    if (['ask', 'leader_pick', 'reveal'].includes(this.game.phase) && !this.game.cur) this.game.phase = 'board';
    if (this.game.phase === 'reveal' && !this.game.reveal) this.game.phase = 'board';
    if (this.game.phase === 'awards' && !(this.game.awards && this.game.awards.length)) this.game.phase = 'final';
    if (this.game.phase === 'ask' && !this.game.paused) {
      this.game.timerTotal = this.S.questionSeconds * 1000;
      await this.setDeadline(Date.now() + this.game.timerTotal);   // restart the clock fairly after a restore
    } else if (this.game.phase !== 'ask') {
      this.game.paused = false;
    } else {
      this.game.pausedRemaining = Number.isFinite(g.pausedRemaining) ? g.pausedRemaining : this.S.questionSeconds * 1000;
    }
    // leaders
    const base = this.defaultLeaders();
    if (d.leaders && Array.isArray(d.leaders.slots)) {
      d.leaders.slots.forEach((sl) => {
        const i = Number(sl && sl.slot) - 1;
        if (i >= 0 && i < base.slots.length) base.slots[i] = { slot: i + 1, name: this.cleanLeaderName(sl.name), answers: this.validAnswers(sl.answers, this.content.rounds[2].questions) };
      });
    }
    this.leadersData = base;
    await this.saveLeaders();
    this.undoSlot = null;
    await this.persist();

    // sockets: players that still exist stay attached; others are sent back to the join screen
    for (const ws of this.ctx.getWebSockets()) {
      const att = this.getAttachment(ws);
      if (att.role !== 'player' || !att.pid) continue;
      const p = this.players.get(att.pid);
      if (p) { p.connected = true; p.socketId = att.sid; }
      else { this.setAttachment(ws, { sid: att.sid, role: 'anon', pid: null }); this.sendTo(ws, { ev: 'kicked' }); }
    }
    this.broadcast();
    return { ok: true, players: this.players.size, phase: this.game.phase };
  }

  async applyLiveContentUpdate() {
    this.activeContent = structuredClone(this.content);
    await this.ctx.storage.put('activeContent', this.activeContent);
    const curStep = this.game.steps[this.game.stepIndex];
    const newSteps = this.buildSteps();
    if (curStep) {
      const idx = newSteps.findIndex(
        (s) => s.kind === curStep.kind && (s.round || 0) === (curStep.round || 0) && (s.i ?? -1) === (curStep.i ?? -1)
      );
      if (idx !== -1) {
        this.game.steps = newSteps;
        this.game.stepIndex = idx;
      }
    }
    const cur = this.game.cur;
    if (cur) {
      if (this.game.phase === 'test') {
        cur.text = this.activeContent.test.text;
        cur.options = this.activeContent.test.options;
      } else if ([1, 2, 3, 4].includes(this.game.round)) {
        const R = this.activeContent.rounds[this.game.round];
        const base = R && R.questions[cur.i];
        if (R && base) {
          cur.total = R.questions.length;
          cur.points = R.points;
          if (this.game.round === 2) {
            const lname = base.leaderName || cur.leaderName || 'Leader';
            if (cur.leaderName !== lname) cur.leaderPid = null;
            cur.leaderName = lname;
            cur.leaderFace = String(base.leaderFace || faceForName(lname) || '').toLowerCase();
            cur.leaderRole = base.leaderRole || '';
            cur.text = base.text.split('{LEADER}').join(lname).split('{VIP}').join(lname);
            cur.options = base.options;
          } else if (this.game.round === 1) {
            cur.text = base.text;
            cur.options = base.options;
          } else {
            cur.text = base.text;
          }
        }
      }
    }
    await this.persist();
  }

  async pause() {
    if (this.game.paused || this.game.phase !== 'ask') return;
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
    this.announce = null;
    this.undoSlot = null;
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
      p.rtSum = 0; p.rtN = 0; p.lastSecs = 0; p.changes = 0; p.reacts = 0;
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
      case 'awards': {
        const n = (this.game.awards || []).length;
        if (this.game.awardIdx < n - 1) {
          this.game.awardIdx++;
          await this.persist();
          this.broadcast();
        } else {
          await this.advance();
        }
        break;
      }
      case 'reveal':
        if (this.game.round === 4 && this.game.tbContenders) {
          const r = this.tbRank();
          if (r.length >= 2 && r[0].score > r[1].score) { await this.endTiebreak(); break; } // a single #1 emerged: sudden death over
        }
        await this.advance();
        break;
      case 'test':
      case 'intro':
      case 'leader_pick':
      case 'board':
      case 'final':
        await this.advance();
        break;
      default:
        break;
    }
  }

  tiedForFirst() {
    const all = [...this.players.values()];
    if (all.length < 2) return [];
    const top = Math.max(...all.map((p) => p.score));
    return all.filter((p) => p.score === top).map((p) => p.pid);
  }

  tbRank() {
    // contenders ordered by score (only they decide the crown when the tiebreaker was automatic)
    const ids = this.game.tbContenders || [];
    return ids.map((id) => this.players.get(id)).filter(Boolean).sort((a, b) => b.score - a.score);
  }

  async endTiebreak() {
    this.game.tiebreak = false;
    this.game.tbContenders = null;
    const ai = this.game.steps.findIndex((s) => s.kind === 'awards');
    if (ai < 0) { await this.enter({ kind: 'final', round: 3 }); return; }
    this.game.stepIndex = ai - 1;
    await this.advance();
  }

  async launchTiebreak() {
    if (!['board', 'awards', 'final', 'party'].includes(this.game.phase)) return false;
    if (!this.liveContent.rounds[4] || !this.liveContent.rounds[4].questions.length) return false;
    if (!this.game.steps.length) return false;
    await this.clearTimer();
    const tied = this.tiedForFirst();
    this.game.tiebreak = true;
    this.game.tbContenders = tied.length >= 2 ? tied : null;
    const ii = this.game.steps.findIndex((s) => s.kind === 'intro' && s.round === 4);
    if (ii < 0) return false;
    this.game.stepIndex = ii;
    return this.enter(this.game.steps[ii]);
  }

  computeAwards() {
    const all = [...this.players.values()];
    if (!all.length) return [];
    const awards = [];
    // one person can win at most 2 awards, so the ceremony spreads the spotlight
    const wins = (p) => [...awards].filter((a) => a.pids.includes(p.pid)).length;
    // pick: best value among eligible players; ties share the award (max 2 winners)
    const pick = (icon, title, detail, key, min, lowest = false, tag = '') => {
      const el = all.filter((p) => Number.isFinite(key(p)) && key(p) >= min.floor && wins(p) < 2);
      if (!el.length) return;
      const best = lowest ? Math.min(...el.map(key)) : Math.max(...el.map(key));
      const w = el.filter((p) => key(p) === best).slice(0, 2);
      awards.push({
        icon, title, tag, detail: detail(best, w),
        winners: w.map((p) => `${p.emoji} ${p.name}`), people: w.map(personOf), pids: w.map((p) => p.pid)
      });
    };
    const avgSec = (p) => (p.rtN >= 3 ? Math.round((p.rtSum / p.rtN) / 100) / 10 : NaN);

    // ---- funny awards first (they open the ceremony), serious ones close it
    pick('🐢', 'Pinakamatagal Mag-isip', (v) => `${v}s average bago sumagot`, avgSec, { floor: 0 }, false, 'Take your time lang po!');
    pick('⚡', 'Pinakamabilis Sumagot', (v) => `${v}s average — flash!`, avgSec, { floor: 0 }, true, 'Lightning fast!');
    pick('⏰', 'Last-Second Hero', (v) => `${v}x sumagot sa huling segundo`, (p) => p.lastSecs || 0, { floor: 2 }, false, 'Thrill seeker!');
    pick('🔄', 'Pabago-bago ng Isip', (v) => `${v}x nagpalit ng sagot`, (p) => p.changes || 0, { floor: 2 }, false, 'Sigurado ka na ba?');
    pick('🎉', 'Hari/Reyna ng Reactions', (v) => `${v} reactions na naipadala`, (p) => p.reacts || 0, { floor: 4 }, false, 'Hindi napigilan ang kamay!');
    pick('🔥', 'On Fire', (v) => `${v}x streak`, (p) => p.bestStreak || 0, { floor: 2 }, false, 'Walang tigil!');
    pick('🎯', 'Leader Mind Reader', (v) => `${v} ⭐ sa Hot Seat`, (p) => p.r2Score || 0, { floor: 1 }, false, 'Kilalang-kilala sila!');
    pick('⭐', 'Crowd Favorite', (v) => `${v} matches`, (p) => p.correctCount || 0, { floor: 3 }, false, 'Kasama sa majority!');
    return awards;
  }

  // ----------------------------------------------------------- state fan-out
  publicState() {
    const list = [...this.players.values()].map((p) => ({
      pid: p.pid,
      name: p.name,
      emoji: p.emoji,
      face: p.face || '',
      photo: p.photoRev || 0,
      score: p.score,
      gain: p.roundGain,
      streak: p.streak || 0,
      connected: p.connected,
      answered: this.game.answers.has(p.pid),
      testPick: this.game.phase === 'test' ? (this.game.answers.get(p.pid) || '') : ''
    }));
    const cur = this.game.cur;
    const meta = this.liveContent.rounds[this.game.round] || null;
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
        ? {
            i: cur.i,
            total: cur.total,
            text: cur.text,
            options: cur.options,
            mode: cur.mode,
            points: cur.points,
            leaderName: cur.leaderName || null,
            leaderFace: cur.leaderFace || '',
            leaderRole: '', // role text is no longer shown anywhere in Round 2
            leaderConnected: cur.mode === 'leader' ? !!(this.findLeaderPlayer(cur) && this.findLeaderPlayer(cur).connected) : false,
            test: !!cur.test
          }
        : null,
      reveal: this.game.phase === 'reveal' ? this.game.reveal : null,
      awards: ['awards', 'final', 'party'].includes(this.game.phase) ? (this.game.awards || this.computeAwards()) : null,
      awardIdx: this.game.phase === 'awards' ? this.game.awardIdx || 0 : 0,
      tb: this.game.round === 4 && ['intro', 'ask', 'reveal'].includes(this.game.phase) ? { contenders: this.game.tbContenders || null } : null,
      tbReady: ['board', 'awards', 'final', 'party'].includes(this.game.phase),
      tbRound: this.game.round === 4,
      hostPowers: this.hostPowers,
      counts: this.game.phase === 'test' && cur ? this.tally(cur.options) : null,
      players: list,
      connectedCount: list.filter((p) => p.connected && !(this.game.phase === 'ask' && cur && cur.mode === 'leader' && this.isPlayerLeaderFor(p, cur))).length,
      answeredCount: list.filter((p) => p.connected && p.answered).length,
      offlineCount: list.filter((p) => !p.connected).length,
      announce: this.announce && this.announce.until > Date.now() ? { id: this.announce.id, text: this.announce.text, until: this.announce.until } : null,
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
      face: p.face || '',
      photo: p.photoRev || 0,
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

  leaderMaskRe(name) {
    const toks = String(name || '').split(/\s+/).filter((t) => t.length >= 2).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!toks.length) return null;
    return new RegExp('(?:\\b(?:pastor|ptr\\.?|ate|kuya|tita|tito|sis|sister|bro|brother|ms\\.?|mr\\.?|mrs\\.?)\\s+)?\\b(?:' + toks.join('|') + ')\\b', 'gi');
  }

  // Mystery Hot Seat (during leader_pick only): hide leader identity, question text, and options from the
  // projector and other players while the spotlight leader answers privately. Full question shows once `ask` starts.
  maskHotSeat(out, cur) {
    out.q = {
      ...out.q,
      text: '',
      options: [],
      leaderName: null,
      leaderFace: '',
      leaderRole: '',
      leaderConnected: false
    };
    out.players = out.players.map((pl) => {
      const real = this.players.get(pl.pid);
      return real && this.isPlayerLeaderFor(real, cur) ? { ...pl, answered: true } : pl;
    });
    out.mystery = true;
  }

  sendStateTo(ws, base) {
    const att = this.getAttachment(ws);
    const out = { ...base };
    const cur = this.game.cur;
    const hotSeatWait = !!(cur && cur.mode === 'leader' && this.game.phase === 'leader_pick');
    const isAdmin = att.role === 'host' && !att.scr;
    let isLeaderViewer = false;
    if (isAdmin) {
      out.leaderKey = this.leaderKey;
      out.leaderStatus = this.leaderStatus();
      out.leaders = {
        ready: this.readyLeaders().map((v) => v.name),
        pending: this.leadersData.slots.filter((v) => !this.leaderReady(v)).map((v) => v.name || `Leader ${v.slot}`)
      };
      out.undo = this.undoSlot && this.undoSlot.until > Date.now() ? { kind: this.undoSlot.kind, label: this.undoSlot.label, until: this.undoSlot.until } : null;
    } else if (att.pid) {
      const p = this.players.get(att.pid);
      if (p) {
        out.you = this.youOf(p);
        isLeaderViewer = !!(cur && cur.mode === 'leader' && this.isPlayerLeaderFor(p, cur));
        out.isSpotlightLeader = isLeaderViewer;
      }
    }
    if (hotSeatWait && !isAdmin && !isLeaderViewer && out.q) this.maskHotSeat(out, cur);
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

    // ---- Visitor face photo (public, immutable per revision: the URL carries ?r=<rev>)
    if (url.pathname.startsWith('/api/pface/') && request.method === 'GET') {
      const pid = url.pathname.slice('/api/pface/'.length);
      if (!/^[0-9]{1,6}$/.test(pid) || !this.players.has(pid)) return new Response('Not found', { status: 404 });
      const b64 = await this.getPhotoB64(pid);
      if (!b64) return new Response('Not found', { status: 404 });
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Response(bytes, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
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
        gameStatus: {
          phase: this.game.phase,
          round: this.game.round,
          paused: this.game.paused,
          leaderName: this.game.cur && this.game.cur.leaderName ? this.game.cur.leaderName : null
        },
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
      if (inGame) await this.applyLiveContentUpdate();
      else await this.revalidateLeaders();
      this.broadcast();
      return jsonResponse({ ok: true, content: this.content, inGame, appliedLive: inGame });
    }

    if (url.pathname === '/api/admin/action' && request.method === 'POST') {
      if (!this.checkRateLimit(ipBucket)) return jsonResponse({ error: 'Too many wrong attempts. Wait a few minutes.' }, 429);
      let b;
      try { b = await request.json(); } catch { return jsonResponse({ error: 'Invalid JSON' }, 400); }
      if (!this.keyOk(b && b.key)) {
        this.recordAuthFail(ipBucket);
        return jsonResponse({ error: 'Wrong key' }, 401);
      }
      this.clearAuthFail(ipBucket);
      const act = b && b.action;
      if (act === 'next') {
        // Same double-press protection as the projector's Next button, shared across host + admin devices.
        if (this.nextCooldownMs > 0 && Date.now() - this.lastNextAt < this.nextCooldownMs) {
          return jsonResponse({ error: 'Too fast — wait a second.' }, 429);
        }
        await this.hostNext();
      } else if (act === 'skipRound') {
        await this.skipRound();
      } else if (act === 'pause') {
        if (this.game.paused) await this.resume();
        else await this.pause();
        this.broadcast();
      } else if (act === 'addTime') {
        await this.addTime(10000);
      } else if (act === 'reopen') {
        const ok = await this.reopenQuestion();
        if (!ok) return jsonResponse({ error: 'Cannot re-open right now.' }, 400);
      } else if (act === 'leaderOverride') {
        const ok = await this.leaderOverride(b && b.optionId);
        if (!ok) return jsonResponse({ error: 'Cannot override leader right now.' }, 400);
      } else if (act === 'adjustScore') {
        const ok = await this.adjustScore(b && b.pid, b && b.delta);
        if (!ok) return jsonResponse({ error: 'Invalid player or score delta.' }, 400);
      } else if (act === 'kick') {
        const ok = await this.kickPlayer(b && b.pid);
        if (!ok) return jsonResponse({ error: 'Player not found.' }, 404);
      } else if (act === 'reset') {
        await this.resetGame();
      } else if (act === 'undo') {
        const r = await this.undoLast();
        if (!r.ok) return jsonResponse({ error: r.error }, 400);
      } else if (act === 'announce') {
        const ok = await this.setAnnounce(b && b.text, b && b.seconds);
        if (!ok) return jsonResponse({ error: 'Type a message first.' }, 400);
      } else if (act === 'clearAnnounce') {
        this.clearAnnounce();
      } else if (act === 'callLeaders') {
        const r = await this.callMissingLeaders();
        if (!r.ok) return jsonResponse({ error: r.error }, 400);
      } else if (act === 'launchTiebreak') {
        const ok = await this.launchTiebreak();
        if (!ok) return jsonResponse({ error: 'Tiebreaker can start after the Round 3 standings.' }, 400);
      } else if (act === 'endTiebreak') {
        if (this.game.round !== 4 || !['intro', 'ask', 'reveal'].includes(this.game.phase)) return jsonResponse({ error: 'No tiebreaker is running.' }, 400);
        await this.endTiebreak();
      } else if (act === 'hostPowers') {
        this.hostPowers = !!(b && b.on);
        await this.persist();
        this.broadcast();
      } else if (act === 'clearBackups') {
        const ok = await this.clearBackups(b && b.slot != null && b.slot !== '' ? b.slot : null);
        if (!ok) return jsonResponse({ error: 'Invalid leader slot.' }, 400);
      } else {
        return jsonResponse({ error: 'Unknown action' }, 400);
      }
      return jsonResponse({
        ok: true,
        gameStatus: {
          phase: this.game.phase,
          round: this.game.round,
          paused: this.game.paused,
          leaderName: this.game.cur && this.game.cur.leaderName ? this.game.cur.leaderName : null
        }
      });
    }

    if (url.pathname === '/api/admin/export' && request.method === 'GET') {
      if (!this.checkRateLimit(ipBucket)) return jsonResponse({ error: 'Too many wrong attempts. Wait a few minutes.' }, 429);
      if (!this.keyOk(url.searchParams.get('key'))) {
        this.recordAuthFail(ipBucket);
        return jsonResponse({ error: 'Wrong key' }, 401);
      }
      this.clearAuthFail(ipBucket);
      return jsonResponse(await this.exportAll());
    }

    if (url.pathname === '/api/admin/import' && request.method === 'POST') {
      if (!this.checkRateLimit(ipBucket)) return jsonResponse({ error: 'Too many wrong attempts. Wait a few minutes.' }, 429);
      const len = Number(request.headers.get('content-length') || 0);
      if (len > 14000000) return jsonResponse({ error: 'Backup file is too large.' }, 413);
      let b;
      try { b = await request.json(); } catch { return jsonResponse({ error: 'Invalid JSON' }, 400); }
      if (!this.keyOk(b && b.key)) {
        this.recordAuthFail(ipBucket);
        return jsonResponse({ error: 'Wrong key' }, 401);
      }
      this.clearAuthFail(ipBucket);
      const r = await this.importAll(b.data);
      return jsonResponse(r, r.ok ? 200 : 400);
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
      this.sidIp.set(sid, ipBucket);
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
        const name = this.cleanName(data && typeof data.name === 'string' ? data.name : '');
        const token = data && typeof data.token === 'string' ? data.token : null;
        const emoji = data && typeof data.emoji === 'string' ? data.emoji : null;
        const face = data && typeof data.face === 'string' && FACE_IDS.has(data.face) ? data.face : '';
        let p = token ? [...this.players.values()].find((x) => x.token === token) : null;
        let reclaimed = false;
        const photoIn = data && typeof data.photo === 'string' ? data.photo : '';
        if (photoIn && !this.cleanFacePhoto(photoIn)) return ack({ ok: false, error: 'Hindi tanggap ang picture. Subukan ulit kunan.' });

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
            if (face && this.faceTakenBy(face, null)) {
              return ack({ ok: false, code: 'face-taken', error: 'May gumagamit na ng mukha na iyan. Pumili ng iba.' });
            }
            const reservedFor = this.faceReservedAgainst(face, name);
            if (reservedFor) {
              return ack({ ok: false, code: 'face-reserved', error: `Ang mukhang iyan ay para kay ${reservedFor}. Pumili ng iba.` });
            }
            p = this.createPlayer(name, emoji, face);
          }
        }
        if (emoji && EMOJIS.includes(emoji)) p.emoji = emoji;
        // Mukha: palitan lang kung libre pa. Kung kuha na ng iba, panatilihin ang dati.
        if (face && !this.faceTakenBy(face, p.pid) && !this.faceReservedAgainst(face, p.name)) p.face = face;
        if (data && data.noFace === true) p.face = '';
        if (photoIn) {
          await this.setPlayerPhoto(p, photoIn);
          p.face = ''; // a camera face replaces any member face
        }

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

      if (ev === 'setPhoto') {
        const p = this.players.get(att.pid);
        if (!p) return ack({ ok: false, error: 'Join first.' });
        const now = Date.now();
        if (now - (this.lastFaceAt.get(att.sid) || 0) < 1500) return ack({ ok: false, error: 'Sandali lang…' });
        this.lastFaceAt.set(att.sid, now);
        if (this.lastFaceAt.size > 200) this.lastFaceAt.clear();
        const ok = await this.setPlayerPhoto(p, data && data.photo);
        if (!ok) return ack({ ok: false, error: 'Hindi tanggap ang picture.' });
        p.face = '';
        await this.persist();
        ack({ ok: true, you: this.youOf(p) });
        this.broadcast();
        return;
      }

      if (ev === 'answer') {
        const p = this.players.get(att.pid);
        if (!p) return ack({ ok: false, error: 'Join the lobby first.' });
        const id = data && data.optionId;
        if (!this.game.cur || !this.game.cur.options.some((o) => o.id === id)) {
          return ack({ ok: false, error: 'Invalid option.' });
        }

        // Live Round 2 secret answer from detected spotlight leader!
        if (this.game.phase === 'leader_pick') {
          if (!this.isPlayerLeaderFor(p, this.game.cur)) {
            return ack({ ok: false, error: 'Waiting for ' + (this.game.cur.leaderName || 'the leader') + ' to answer.' });
          }
          this.game.cur.truthId = id;
          this.game.cur.leaderPid = p.pid;
          this.game.phase = 'ask';
          this.game.answers = new Map();
          this.game.timerTotal = this.S.questionSeconds * 1000;
          await this.setDeadline(Date.now() + this.game.timerTotal);
          await this.persist();
          ack({ ok: true, leaderLocked: true });
          this.broadcast();
          return;
        }

        if (!['ask', 'test'].includes(this.game.phase)) return ack({ ok: false, error: 'Time is up!' });
        if (this.game.phase === 'ask' && this.game.cur.mode === 'leader' && this.isPlayerLeaderFor(p, this.game.cur)) {
          return ack({ ok: false, error: 'Your secret answer is already locked in!' });
        }
        if (this.game.phase === 'ask' && !this.game.paused) {
          const prev = this.game.answers.get(p.pid);
          const nowMs = Date.now();
          const startedAt = (this.game.deadline || nowMs) - (this.game.timerTotal || 0);
          const el = Math.max(0, Math.min(nowMs - startedAt, 120000));
          if (prev === undefined) {
            p.rtSum = (Number(p.rtSum) || 0) + el;
            p.rtN = (Number(p.rtN) || 0) + 1;
            if (this.game.deadline && this.game.deadline - nowMs <= 1500) p.lastSecs = (Number(p.lastSecs) || 0) + 1;
          } else if (prev !== id) {
            p.changes = Math.min(999, (Number(p.changes) || 0) + 1);
          }
        }
        if (this.game.phase === 'ask' && this.game.deadline) this.game.ansRem[p.pid] = Math.max(0, this.game.deadline - Date.now());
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
        if (this.lastReactAt.size > 200) { for (const [k, t] of this.lastReactAt) if (now - t > 60000) this.lastReactAt.delete(k); }
        if (now - this.reactWin.t > 1000) this.reactWin = { t: now, n: 0 };
        if (++this.reactWin.n > 14) return; // projector protection: at most ~14 reactions/second room-wide
        this.lastReactAt.set(att.sid, now);
        p.reacts = Math.min(9999, (Number(p.reacts) || 0) + 1);
        for (const other of this.ctx.getWebSockets()) {
          if (this.getAttachment(other).role === 'host') {
            this.sendTo(other, { ev: 'react', data: { emoji, name: p.name, avatar: p.emoji, face: p.face || '', pid: p.pid, photo: p.photoRev || 0 } });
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
        if (this.lastPhotoAt.size > 200) { for (const [k, t] of this.lastPhotoAt) if (now - t > 60000) this.lastPhotoAt.delete(k); }
        this.lastPhotoAt.set(att.sid, now);
        p.reacts = Math.min(9999, (Number(p.reacts) || 0) + 1);
        for (const other of this.ctx.getWebSockets()) {
          if (this.getAttachment(other).role === 'host') {
            this.sendTo(other, { ev: 'reactPhoto', data: { img, name: p.name, avatar: p.emoji, face: p.face || '', pid: p.pid, photo: p.photoRev || 0 } });
          }
        }
        ack({ ok: true });
        return;
      }

      if (ev === 'host:hello') {
        // Bucket by client IP, not by socket: a fresh socket per guess must not reset the counter.
        const bucket = this.sidIp.get(att.sid) || 'ws:' + att.sid;
        if (!this.checkRateLimit(bucket)) return ack({ ok: false, rateLimited: true });
        if (!this.keyOk(data && data.key)) {
          this.recordAuthFail(bucket);
          return ack({ ok: false });
        }
        this.clearAuthFail(bucket);
        const scr = !!(data && data.as === 'screen');
        this.setAttachment(ws, { sid: att.sid, role: 'host', pid: null, scr: scr ? 1 : 0 });
        ack({ ok: true, hostPowers: this.hostPowers });
        this.sendStateTo(ws, this.publicState());
        return;
      }

      if (att.role !== 'host') return;
      // The projector page only gets control powers while the admin has switched 'Host powers' on.
      if (att.scr && !this.hostPowers) return ack({ ok: false, error: 'Host controls are off. Use the admin page.' });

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
      } else if (ev === 'host:launchTiebreak') {
        await this.launchTiebreak();
      } else if (ev === 'host:endTiebreak') {
        if (this.game.round === 4 && ['intro', 'ask', 'reveal', 'leader_pick'].includes(this.game.phase)) await this.endTiebreak();
      } else if (ev === 'host:reopen') {
        await this.reopenQuestion();
      } else if (ev === 'host:leaderOverride') {
        await this.leaderOverride(data && data.optionId);
      } else if (ev === 'host:adjustScore') {
        await this.adjustScore(data && data.pid, data && data.delta);
      } else if (ev === 'host:kick') {
        await this.kickPlayer(data && data.pid);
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
    this.sidIp.delete(att.sid);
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
