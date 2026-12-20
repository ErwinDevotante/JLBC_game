import { FACE_IDS } from './avatars.js';
import { faceForName } from './names.js';
// ---------------------------------------------------------------------------
// Default questions & settings. Edit anytime live at /admin — no GitHub needed!
// ---------------------------------------------------------------------------
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
const nonNeg = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);

export function getContent(env = {}) {
  return {
    branding: {
      title: 'JLBC Christmas Fellowship',
      subtitle: '(Jesus The Living Bread Church)'
    },

    settings: {
      questionSeconds: num(env.QUESTION_SECONDS, 20),
      revealSeconds: num(env.REVEAL_SECONDS, 8),
      allAnsweredGraceMs: 5000,
      maxPlayers: 80,
      maxNameLength: 16,
      leaderSlots: 5,
      streakBonus: 0 // +stars for 2+ streak (0 = off)
    },

    leaderDefaultNames: ['Roland', 'Jorenz', 'Femy', 'Ian', 'Mercy'],

    test: {
      text: 'Test muna! Kumusta ang gising mo kaninang umaga?',
      options: [
        { id: 'a', label: 'Maaga at excited! ☀️' },
        { id: 'b', label: 'Alarm × 5 bago bumangon ⏰' },
        { id: 'c', label: 'Nagmadali pero umabot! 🏃' },
        { id: 'd', label: 'Antok pa pero nandito na 😴' }
      ]
    },

    rounds: {
      1: {
        title: 'Fellowship Feud',
        sub: 'Majority Wins',
        blurb: 'Piliin ang sagot na pipiliin ng karamihan. Kapag nag-match ka sa majority = +100 ⭐!',
        points: 100,
        questions: [
          {
            id: 'r1q1',
            text: 'Pagdating sa Sunday service, saang upuan unang napupuno?',
            options: [
              { id: 'a', label: 'Pinakalikod (safe zone)' },
              { id: 'b', label: 'Gitna (sakto lang)' },
              { id: 'c', label: 'Malapit sa aircon / electric fan' },
              { id: 'd', label: 'Pinakaharap (ready sa notes!)' }
            ]
          },
          {
            id: 'r1q2',
            text: 'Kapag naghahanap ng volunteer sa stage, ano ang unang reaksyon ng congregation?',
            options: [
              { id: 'a', label: 'Sabay-sabay tinuro ang katabi' },
              { id: 'b', label: 'Biglang nag-check ng phone' },
              { id: 'c', label: 'Iwas eye contact sa pastor/emcee' },
              { id: 'd', label: 'Voluntold kahit sa malayo' }
            ]
          },
          {
            id: 'r1q3',
            text: 'Ano ang pinaka-totoong dahilan kung bakit na-late ngayong Christmas Fellowship?',
            options: [
              { id: 'a', label: 'Naghanap pa ng Red or Green na damit' },
              { id: 'b', label: 'Nagbalot pa ng exchange gift sa bahay' },
              { id: 'c', label: 'Traffic / hirap makasakay' },
              { id: 'd', label: '"On the way na" pero naliligo pa' }
            ]
          },
          {
            id: 'r1q4',
            text: 'Sa ₱200 minimum exchange gift, ano ang pinaka-sure na nasa loob ng wrapper?',
            options: [
              { id: 'a', label: 'Mug o tumbler' },
              { id: 'b', label: 'Towel / panyo' },
              { id: 'c', label: 'Chocolates o biscuits' },
              { id: 'd', label: 'Picture frame / desk organizer' }
            ]
          }
        ]
      },

      // Round 2: Auto-detects each fixed Leader right in the game (no separate website needed!)
      2: {
        title: 'Hot Seat! 🔥',
        sub: 'Live Leader Spotlight',
        blurb: 'May lider na sasagot nang palihim sa phone nila. Hulaan kung ano ang pinili niya = +150 ⭐!',
        points: 150,
        questions: [
          {
            id: 'r2q1',
            leaderName: 'Roland',
            leaderFace: 'roland',
            leaderRole: 'Church Pastor',
            text: 'Kapag naghahanda ng Sunday sermon si Pastor Roland, kailan siya pinaka-inspired?',
            options: [
              { id: 'a', label: 'Madaling-araw habang tahimik' },
              { id: 'b', label: 'Habang nagkakape' },
              { id: 'c', label: 'Saturday night clutch!' },
              { id: 'd', label: 'Habang naglalakad / nagba-byahe' }
            ]
          },
          {
            id: 'r2q2',
            leaderName: 'Jorenz',
            leaderFace: 'jorenz',
            leaderRole: 'Worship Team Head',
            text: 'Ano ang pinaka-kinakabahan si Jorenz habang nasa stage ang worship team?',
            options: [
              { id: 'a', label: 'Nakalimutan ang next lyrics' },
              { id: 'b', label: 'Biglang nag-feedback o namatay ang mic' },
              { id: 'c', label: 'Maling key o tempo ng tugtog' },
              { id: 'd', label: 'Tahimik ang crowd sa upbeat song' }
            ]
          },
          {
            id: 'r2q3',
            leaderName: 'Femy',
            leaderFace: 'femy',
            leaderRole: 'Chairwoman',
            text: 'Kailan usually bumibili ng Christmas gifts si Femy?',
            options: [
              { id: 'a', label: 'Ber months pa lang, ready na' },
              { id: 'b', label: 'Early December' },
              { id: 'c', label: 'Last-minute (Dec 23–24 rush!)' },
              { id: 'd', label: 'Online shopping / add-to-cart lahat' }
            ]
          },
          {
            id: 'r2q4',
            leaderName: 'Ian',
            leaderFace: 'ian',
            leaderRole: 'Keyboardist & Tech Head',
            text: 'Kapag may biglang problema sa sound habang nagtu-tugtog si Ian sa stage, ano ang galawan niya?',
            options: [
              { id: 'a', label: 'Kunwari walang nangyari — tuloy lang ang kanta!' },
              { id: 'b', label: 'Kalmado lang sa labas, nagpe-pray na sa loob' },
              { id: 'c', label: 'Isang kamay sa keyboard, isang kamay sa mixer' },
              { id: 'd', label: 'Mabilisang tingin at senyas sa worship team' }
            ]
          },
          {
            id: 'r2q5',
            leaderName: 'Mercy',
            leaderFace: 'mercy',
            leaderRole: 'Church Treasurer',
            text: 'Kapag nag-aaya ng "Kain tayo sa labas!" pagkatapos ng church, ano ang unang pick ni Mercy?',
            options: [
              { id: 'a', label: 'Lutong bahay / Pinoy buffet' },
              { id: 'b', label: 'Samgyupsal / grill' },
              { id: 'c', label: 'Fast food (Jollibee / chicken)' },
              { id: 'd', label: 'Coffee shop + pastries' }
            ]
          },
          {
            id: 'r2q6',
            leaderName: 'Roland',
            leaderFace: 'roland',
            leaderRole: 'Church Pastor',
            text: 'Ano ang pinaka-nakakatuwang reaction ng congregation na napapansin ni Pastor Roland habang nagpi-preach?',
            options: [
              { id: 'a', label: 'Malakas na "Amen!"' },
              { id: 'b', label: 'Todo sulat ng notes' },
              { id: 'c', label: 'Yung biglang nagising sa tawa' },
              { id: 'd', label: 'Sabay-sabay tumatango' }
            ]
          }
        ]
      },

      3: {
        title: 'Sino Kaya? 👀',
        sub: 'JLBC Awards Night',
        blurb: '4 na random na mukha mula sa room! Iboto ang top pick = DOUBLE STARS (+200 ⭐)!',
        points: 200,
        questions: [
          { id: 'r3q1', text: 'Sino ang pinaka-malakas ang "AMEN!" na dinig hanggang labas?' },
          { id: 'r3q2', text: 'Sino ang siguradong magsasabi ng "Tara, kain muna tayo!" pagkatapos ng service?' },
          { id: 'r3q3', text: 'Sino ang siguradong magbabalot ng "sharon" (take-out) bago umuwi?' },
          { id: 'r3q4', text: 'Sino ang nagsasabing "Busog na ako" pero babalik pa rin sa dessert table?' },
          { id: 'r3q5', text: 'Sino ang pinaka-laging handa ng crispy new bills sa wallet tuwing Disyembre?' }
        ]
      },

      // Round 4: optional Sudden Death tiebreaker (trivia with a fixed correct answer)
      4: {
        title: 'Sudden Death Trivia ⚡',
        sub: 'Tiebreaker',
        blurb: 'Tabla sa #1! Isang tamang sagot lang, at ang pinakamabilis ang mananalo. Tama = +250 ⭐ at hanggang +50 ⭐ speed bonus!',
        points: 250,
        questions: [
          { id: 'r4q1', text: 'Saang bayan ipinanganak si Jesus?', correctId: 'b', options: [{ id: 'a', label: 'Nazareth' }, { id: 'b', label: 'Bethlehem' }, { id: 'c', label: 'Jerusalem' }, { id: 'd', label: 'Galilee' }] },
          { id: 'r4q2', text: 'Alin sa mga ito ang HINDI kasama sa tatlong regalong dala ng mga Pantas (Wise Men) kay Jesus?', correctId: 'd', options: [{ id: 'a', label: 'Ginto (Gold)' }, { id: 'b', label: 'Kamangyan (Frankincense)' }, { id: 'c', label: 'Mira (Myrrh)' }, { id: 'd', label: 'Pilak (Silver)' }] },
          { id: 'r4q3', text: 'Sino ang anghel na nagbalita kay Maria na siya ang magsisilang kay Jesus?', correctId: 'b', options: [{ id: 'a', label: 'Michael' }, { id: 'b', label: 'Gabriel' }, { id: 'c', label: 'Raphael' }, { id: 'd', label: 'Uriel' }] },
          { id: 'r4q4', text: 'Ilang gabi ang tradisyonal na Simbang Gabi sa Pilipinas bago ang Araw ng Pasko?', correctId: 'b', options: [{ id: 'a', label: '7 gabi' }, { id: 'b', label: '9 gabi' }, { id: 'c', label: '10 gabi' }, { id: 'd', label: '12 gabi' }] },
          { id: 'r4q5', text: 'Saang aklat sa Bagong Tipan mababasa ang kuwento ng mga pastol (shepherds) at ng mga anghel na umawit nang ipanganak si Jesus?', correctId: 'b', options: [{ id: 'a', label: 'Mark' }, { id: 'b', label: 'Luke' }, { id: 'c', label: 'John' }, { id: 'd', label: 'Acts' }] }
        ]
      }
    }
  };
}

const cleanStr = (s, max = 200, fallback = '') => {
  const out = String(s == null ? '' : s)
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .trim()
    .slice(0, max);
  return out || fallback;
};

const OPT_IDS = ['a', 'b', 'c', 'd'];

function cleanOptions(opts) {
  const arr = Array.isArray(opts) ? opts : [];
  return OPT_IDS.map((id, i) => {
    const src = arr[i] || {};
    return { id, label: cleanStr(src.label, 100, `Option ${id.toUpperCase()}`) };
  });
}

export function sanitizeContent(raw, fallback) {
  const fb = fallback || getContent();
  if (!raw || typeof raw !== 'object') return structuredClone(fb);

  const b = raw.branding || {};
  const s = raw.settings || {};
  const t = raw.test || {};

  const slots = fb.settings.leaderSlots;
  const rawLeaderNames = Array.isArray(raw.leaderDefaultNames)
    ? raw.leaderDefaultNames
    : Array.isArray(raw.vipDefaultNames)
      ? raw.vipDefaultNames
      : fb.leaderDefaultNames;

  const out = {
    branding: {
      title: cleanStr(b.title, 48, fb.branding.title),
      subtitle: cleanStr(b.subtitle, 64, fb.branding.subtitle)
    },
    settings: {
      questionSeconds: Math.min(120, Math.max(5, Math.round(num(s.questionSeconds, fb.settings.questionSeconds)))),
      revealSeconds: Math.min(30, Math.max(3, Math.round(num(s.revealSeconds, fb.settings.revealSeconds)))),
      allAnsweredGraceMs: Math.min(15000, Math.max(1000, Math.round(num(s.allAnsweredGraceMs, fb.settings.allAnsweredGraceMs)))),
      maxPlayers: Math.min(200, Math.max(4, Math.round(num(s.maxPlayers, fb.settings.maxPlayers)))),
      maxNameLength: Math.min(24, Math.max(8, Math.round(num(s.maxNameLength, fb.settings.maxNameLength)))),
      leaderSlots: slots,
      streakBonus: Math.min(200, Math.max(0, Math.round(nonNeg(s.streakBonus, fb.settings.streakBonus))))
    },
    leaderDefaultNames: Array.from({ length: slots }, (_, i) =>
      cleanStr(rawLeaderNames[i], 24, fb.leaderDefaultNames[i] || `Leader ${i + 1}`)
    ),
    test: {
      text: cleanStr(t.text, 200, fb.test.text),
      options: cleanOptions(t.options)
    },
    rounds: {}
  };

  // v3.7: carry old stored defaults (a saved admin copy from v3.6 or earlier) over to the new wording;
  // anything the admin typed themselves is left alone.
  const OLD = {
    'branding.title': ['Christmas Fellowship'],
    'branding.subtitle': ['JLBC Christian Fellowship (Jesus The Living Bread Church)'],
    'r1.sub': ['Majority Rules'],
    'r1.blurb': ['Pick what most of the congregation will choose. Match the majority = +100 ⭐!'],
    'r2.title': ['Guess the Leader'],
    'r2.blurb': ['Our leaders answer live on their own phones! Guess what they picked = +150 ⭐!'],
    'r3.title': ['Sino sa Room?'],
    'r3.sub': ['Live Finale'],
    'r3.blurb': ['4 random faces from the room! Vote for the top pick = DOUBLE STARS (+200 ⭐)!']
  };
  const mig = (cur, key, now) => (OLD[key] && OLD[key].includes(cur) ? now : cur);
  out.branding.title = mig(out.branding.title, 'branding.title', fb.branding.title);
  out.branding.subtitle = mig(out.branding.subtitle, 'branding.subtitle', fb.branding.subtitle);

  for (const rn of [1, 2, 3, 4]) {
    const fr = fb.rounds[rn];
    const rr = (raw.rounds && raw.rounds[rn]) || {};
    const rawQs = Array.isArray(rr.questions) ? rr.questions : fr.questions;
    const seenIds = new Set();
    const questions = rawQs
      .slice(0, 20)
      .map((q, idx) => {
        const text = cleanStr(q && q.text, 220, '');
        if (!text) return null;
        let id = cleanStr(q && q.id, 24, `r${rn}q${idx + 1}`);
        while (seenIds.has(id)) id = `r${rn}q${idx + 1}_${seenIds.size}`;
        seenIds.add(id);
        if (rn === 3) return { id, text };
        const baseQ = { id, text, options: cleanOptions(q && q.options) };
        if (rn === 4) {
          const cid = String((q && q.correctId) || '').toLowerCase();
          baseQ.correctId = OPT_IDS.includes(cid) ? cid : ((fr.questions[idx] && fr.questions[idx].correctId) || 'a');
        }
        if (rn === 2) {
          const defQ = fr.questions[idx] || {};
          const ln = cleanStr(q && q.leaderName, 24, defQ.leaderName || '');
          // A leader's face must be a real member face. Derive it from the name when it is not given,
          // so renaming a leader in the editor can never silently break detection.
          let lf = cleanStr(q && q.leaderFace, 24, '').toLowerCase();
          if (!FACE_IDS.has(lf)) lf = faceForName(ln) || (ln && defQ.leaderName === ln ? defQ.leaderFace || '' : '');
          const lr = cleanStr(q && q.leaderRole, 40, defQ.leaderRole || '');
          if (ln) baseQ.leaderName = ln;
          if (lf) baseQ.leaderFace = lf;
          if (lr) baseQ.leaderRole = lr;
        }
        return baseQ;
      })
      .filter(Boolean);

    out.rounds[rn] = {
      title: mig(cleanStr(rr.title, 48, fr.title), `r${rn}.title`, fr.title),
      sub: mig(cleanStr(rr.sub, 48, fr.sub), `r${rn}.sub`, fr.sub),
      blurb: mig(cleanStr(rr.blurb, 220, fr.blurb), `r${rn}.blurb`, fr.blurb),
      points: Math.min(1000, Math.max(10, Math.round(num(rr.points, fr.points)))),
      questions: questions.length ? questions : structuredClone(fr.questions)
    };
  }

  return out;
}
