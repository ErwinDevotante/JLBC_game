// ---------------------------------------------------------------------------
// Default questions & settings. Pwede mo ring i-edit nang live sa /admin!
// ---------------------------------------------------------------------------
const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
const nonNeg = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d);

export function getContent(env = {}) {
  return {
    branding: {
      title: 'Jesus the Living Bread Church',
      subtitle: 'Christmas Fellowship'
    },

    settings: {
      questionSeconds: num(env.QUESTION_SECONDS, 20), // oras bawat tanong
      revealSeconds: num(env.REVEAL_SECONDS, 8),      // tagal ng pagpapakita ng sagot
      allAnsweredGraceMs: 4000, // kapag lahat nakasagot na, ilang ms na lang ang natitirang oras
      maxPlayers: 60,
      maxNameLength: 16,
      vipSlots: 3,
      streakBonus: 0 // dagdag na ⭐ kapag 2+ sunod-sunod na tama (0 = off, patas sa lahat)
    },

    vipDefaultNames: ['Pastor', 'Elder', 'Youth Leader'],

    // Test round: walang puntos, para lang makita kung nakakonekta ang lahat.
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
        blurb: 'Hulaan kung ano ang pipiliin ng pinakamaraming tao sa room. Kapag kasama ka sa majority, may stars ka!',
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

      // {VIP} ay papalitan ng pangalan ng VIP. Sinasagutan ito ng mga VIP bago ang party sa /vip
      2: {
        title: 'Hulaan si VIP',
        sub: 'VIP Spotlight',
        blurb: 'Ano kaya ang sagot ng ating VIP? Hulaan mo! Tama ang hula, may stars ka.',
        points: 150,
        questions: [
          {
            id: 'r2q1',
            text: 'Ano ang guilty-pleasure food ni {VIP} sa Christmas potluck?',
            options: [
              { id: 'a', label: 'Lechon / Crispy Pata' },
              { id: 'b', label: 'Leche Flan' },
              { id: 'c', label: 'Spaghetti' },
              { id: 'd', label: 'Keso de Bola at Pandesal' }
            ]
          },
          {
            id: 'r2q2',
            text: 'Kung magre-regalo ka kay {VIP}, ano ang pinakamatutuwa siyang matanggap?',
            options: [
              { id: 'a', label: 'Kape / Coffee shop GC' },
              { id: 'b', label: 'Bagong Bible o notebook' },
              { id: 'c', label: 'Cash / Angpao' },
              { id: 'd', label: 'Home-cooked meal' }
            ]
          },
          {
            id: 'r2q3',
            text: 'Alin sa mga ito ang pinaka-paboritong Christmas song ni {VIP}?',
            options: [
              { id: 'a', label: 'O Holy Night' },
              { id: 'b', label: 'Joy to the World' },
              { id: 'c', label: 'Silent Night' },
              { id: 'd', label: 'Christmas in Our Hearts' }
            ]
          },
          {
            id: 'r2q4',
            text: 'Anong oras pinaka-malamang gising na si {VIP} sa umaga ng December 25?',
            options: [
              { id: 'a', label: 'Bago mag-6:00 AM' },
              { id: 'b', label: '6:00 – 8:00 AM' },
              { id: 'c', label: '8:00 – 10:00 AM' },
              { id: 'd', label: 'Tanghali na (puyat sa Christmas Eve!)' }
            ]
          },
          {
            id: 'r2q5',
            text: 'Kung makaka-time travel si {VIP} sa first Christmas sa Bethlehem, sino ang una niyang kakausapin?',
            options: [
              { id: 'a', label: 'Sina Mary at Joseph' },
              { id: 'b', label: 'Ang mga Pastol (Shepherds)' },
              { id: 'c', label: 'Ang mga Wise Men' },
              { id: 'd', label: 'Ang mga Anghel' }
            ]
          }
        ]
      },

      // Ang mga pagpipilian ay 4 na random na pangalan mula sa lobby.
      3: {
        title: 'Sino sa Room?',
        sub: 'Live Finale',
        blurb: 'Totoong mga pangalan ng kasama natin ang lalabas! Ang may pinakamaraming boto, DOUBLE STARS sa mga bumoto sa kanya.',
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
  const out = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
  return out || fallback;
};

const OPT_IDS = ['a', 'b', 'c', 'd'];

function cleanOptions(opts, fallbackOpts) {
  const arr = Array.isArray(opts) ? opts : [];
  return OPT_IDS.map((id, i) => {
    const src = arr[i] || {};
    const fb = (fallbackOpts && fallbackOpts[i]) || { id, label: `Option ${id.toUpperCase()}` };
    return { id, label: cleanStr(src.label, 100, fb.label) };
  });
}

export function sanitizeContent(raw, fallback) {
  const fb = fallback || getContent();
  if (!raw || typeof raw !== 'object') return structuredClone(fb);

  const b = raw.branding || {};
  const s = raw.settings || {};
  const t = raw.test || {};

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
      vipSlots: fb.settings.vipSlots,
      streakBonus: Math.min(200, Math.max(0, Math.round(nonNeg(s.streakBonus, fb.settings.streakBonus))))
    },
    vipDefaultNames: Array.isArray(raw.vipDefaultNames) && raw.vipDefaultNames.length
      ? raw.vipDefaultNames.slice(0, fb.settings.vipSlots).map((n, i) => cleanStr(n, 24, fb.vipDefaultNames[i] || `VIP ${i + 1}`))
      : fb.vipDefaultNames.slice(),
    test: {
      text: cleanStr(t.text, 200, fb.test.text),
      options: cleanOptions(t.options, fb.test.options)
    },
    rounds: {}
  };

  for (const rn of [1, 2, 3]) {
    const fr = fb.rounds[rn];
    const rr = (raw.rounds && raw.rounds[rn]) || {};
    const rawQs = Array.isArray(rr.questions) ? rr.questions : fr.questions;
    const questions = rawQs
      .slice(0, 20)
      .map((q, idx) => {
        const id = cleanStr(q && q.id, 24, `r${rn}q${idx + 1}`);
        const text = cleanStr(q && q.text, 220, '');
        if (!text) return null;
        if (rn === 3) return { id, text };
        return { id, text, options: cleanOptions(q && q.options, (fr.questions[idx] || fr.questions[0]).options) };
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
