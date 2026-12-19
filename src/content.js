// ---------------------------------------------------------------------------
// Default questions & settings. Edit anytime live at /admin — no GitHub needed!
// ---------------------------------------------------------------------------
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
const nonNeg = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);

export function getContent(env = {}) {
  return {
    branding: {
      title: 'Christmas Fellowship',
      subtitle: 'Jesus the Living Bread Church · Dec 20, 2026'
    },

    settings: {
      questionSeconds: num(env.QUESTION_SECONDS, 20),
      revealSeconds: num(env.REVEAL_SECONDS, 8),
      allAnsweredGraceMs: 4000,
      maxPlayers: 80,
      maxNameLength: 16,
      leaderSlots: 4,
      streakBonus: 0 // +stars for 2+ streak (0 = off)
    },

    leaderDefaultNames: ['Pastor', 'Church Chairwoman', 'Worship Head', 'Youth Leader'],

    test: {
      text: 'Test muna! Ano ang pinaka-gusto mo sa Pasko?',
      options: [
        { id: 'a', label: 'Carols at worship' },
        { id: 'b', label: 'Pagsasama ng church family' },
        { id: 'c', label: 'Regalo at sorpresa' },
        { id: 'd', label: 'Handaan' }
      ]
    },

    rounds: {
      1: {
        title: 'In One Accord',
        sub: 'Majority Rules',
        blurb: 'Pick what most people in the room will choose. Match the majority = +100 ⭐!',
        points: 100,
        questions: [
          {
            id: 'r1q1',
            text: 'Sa tatlong regalo ng Wise Men, alin ang pinakamahirap i-regift sa Monito-Monita?',
            options: [
              { id: 'a', label: 'Gold' },
              { id: 'b', label: 'Frankincense' },
              { id: 'c', label: 'Myrrh' },
              { id: 'd', label: 'Fruitcake na lang, please' }
            ]
          },
          {
            id: 'r1q2',
            text: 'Ano ang totoong ibig sabihin ng “On the way na po!” bago mag-Sunday service?',
            options: [
              { id: 'a', label: 'Nasa banyo pa' },
              { id: 'b', label: 'Naghahanap pa ng sapatos' },
              { id: 'c', label: 'Traffic sa kanto' },
              { id: 'd', label: 'Kakagising lang' }
            ]
          },
          {
            id: 'r1q3',
            text: 'Anong handa ang unang nauubos sa church Christmas potluck?',
            options: [
              { id: 'a', label: 'Filipino Spaghetti' },
              { id: 'b', label: 'Hamon / Lechon' },
              { id: 'c', label: 'Lumpiang Shanghai' },
              { id: 'd', label: 'Fruit Salad / Buko Pandan' }
            ]
          },
          {
            id: 'r1q4',
            text: 'Kung may Nativity play ngayon, anong role ang pinaka-chill gampanan?',
            options: [
              { id: 'a', label: 'Isa sa mga Tupa' },
              { id: 'b', label: 'Bituin sa likod' },
              { id: 'c', label: 'Innkeeper (isang linya lang)' },
              { id: 'd', label: 'Angel sa choir' }
            ]
          },
          {
            id: 'r1q5',
            text: 'Ano ang ginagawa ng karamihan kapag sinabing “Turn to your neighbor and smile”?',
            options: [
              { id: 'a', label: 'Full smile with wave' },
              { id: 'b', label: 'Mahiyaing tango lang' },
              { id: 'c', label: 'Titingin muna sa katabi' },
              { id: 'd', label: '“God bless you!” sabay apir' }
            ]
          },
          {
            id: 'r1q6',
            text: 'Anong Christmas carol ang pinaka-malamang kantahin ng caroling group natin?',
            options: [
              { id: 'a', label: 'Jingle Bells' },
              { id: 'b', label: 'We Wish You a Merry Christmas' },
              { id: 'c', label: 'Silent Night' },
              { id: 'd', label: 'Sa May Bahay ang Aming Bati' }
            ]
          }
        ]
      },

      // {LEADER} (o {VIP}) ay papalitan ng pangalan ng Leader mula sa /leaders
      2: {
        title: 'Guess the Leader',
        sub: 'Leaders Spotlight',
        blurb: 'How did our church leaders answer? Guess right = +150 ⭐!',
        points: 150,
        questions: [
          {
            id: 'r2q1',
            text: 'Ano ang guilty-pleasure food ni {LEADER} sa Christmas potluck?',
            options: [
              { id: 'a', label: 'Lechon / Crispy Pata' },
              { id: 'b', label: 'Leche Flan' },
              { id: 'c', label: 'Spaghetti' },
              { id: 'd', label: 'Keso de Bola at Pandesal' }
            ]
          },
          {
            id: 'r2q2',
            text: 'Kung magre-regalo ka kay {LEADER}, ano ang pinakamatutuwa siyang matanggap?',
            options: [
              { id: 'a', label: 'Kape / Coffee shop GC' },
              { id: 'b', label: 'Bagong Bible o notebook' },
              { id: 'c', label: 'Cash / Angpao' },
              { id: 'd', label: 'Home-cooked meal' }
            ]
          },
          {
            id: 'r2q3',
            text: 'Alin sa mga ito ang pinaka-paboritong Christmas song ni {LEADER}?',
            options: [
              { id: 'a', label: 'O Holy Night' },
              { id: 'b', label: 'Joy to the World' },
              { id: 'c', label: 'Silent Night' },
              { id: 'd', label: 'Christmas in Our Hearts' }
            ]
          },
          {
            id: 'r2q4',
            text: 'Anong oras pinaka-malamang gising na si {LEADER} sa umaga ng December 25?',
            options: [
              { id: 'a', label: 'Bago mag-6:00 AM' },
              { id: 'b', label: '6:00 – 8:00 AM' },
              { id: 'c', label: '8:00 – 10:00 AM' },
              { id: 'd', label: 'Tanghali na (puyat sa Christmas Eve!)' }
            ]
          },
          {
            id: 'r2q5',
            text: 'Kung makaka-time travel si {LEADER} sa first Christmas sa Bethlehem, sino ang una niyang kakausapin?',
            options: [
              { id: 'a', label: 'Sina Mary at Joseph' },
              { id: 'b', label: 'Ang mga Pastol (Shepherds)' },
              { id: 'c', label: 'Ang mga Wise Men' },
              { id: 'd', label: 'Ang mga Anghel' }
            ]
          }
        ]
      },

      3: {
        title: 'Sino sa Room?',
        sub: 'Live Finale',
        blurb: '4 random names from the room! Vote for the top pick = DOUBLE STARS (+200 ⭐)!',
        points: 200,
        questions: [
          { id: 'r3q1', text: 'Sino sa kanila ang pinaka-malamang magpatugtog na ng Christmas songs sa September 1?' },
          { id: 'r3q2', text: 'Sino sa kanila ang pinaka-ready na mag-“Sharon” (magbalot ng pagkain) mamaya?' },
          { id: 'r3q3', text: 'Sino sa kanila ang pinaka-bagay gumanap na Wise Man sa Nativity play?' },
          { id: 'r3q4', text: 'Sino sa kanila ang pinaka-malakas mag-“Amen!” kapag nagpe-preach si Pastor?' },
          { id: 'r3q5', text: 'Sino sa kanila ang pinaka-generous na ninong o ninang sa Pasko?' },
          { id: 'r3q6', text: 'Sino sa kanila ang pinaka-malamang maubusan ng boses sa pagkanta ng worship o carols?' }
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

  for (const rn of [1, 2, 3]) {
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
        return { id, text, options: cleanOptions(q && q.options) };
      })
      .filter(Boolean);

    out.rounds[rn] = {
      title: cleanStr(rr.title, 48, fr.title),
      sub: cleanStr(rr.sub, 48, fr.sub),
      blurb: cleanStr(rr.blurb, 220, fr.blurb),
      points: Math.min(1000, Math.max(10, Math.round(num(rr.points, fr.points)))),
      questions: questions.length ? questions : structuredClone(fr.questions)
    };
  }

  return out;
}
