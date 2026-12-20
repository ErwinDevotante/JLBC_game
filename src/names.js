import { FACES } from './avatars.js';

// Title words people put in front of a name ("Pastor Roland", "Ate Femy"). Ignored when matching names.
const HONORIFICS = new Set(['pastor', 'ptr', 'pr', 'ate', 'kuya', 'tita', 'tito', 'sis', 'bro', 'ms', 'mr', 'mrs', 'miss', 'deacon', 'dcn', 'rev', 'elder', 'sir', 'maam']);
export function normName(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !HONORIFICS.has(t))
    .join(' ');
}

// The member face whose name matches (titles ignored), e.g. "Pastor Roland" -> "roland". '' if none.
export function faceForName(name) {
  const n = normName(name);
  if (!n) return '';
  const f = FACES.find((x) => normName(x.name) === n);
  return f ? f.id : '';
}
