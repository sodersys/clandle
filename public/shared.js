// Shared by the browser and the server: daily seeding, ratio parsing, puzzle picks.

export const EPOCH = "2026-12-05";
// Gun bases only; sword bases are left out of every mode.
export const TYPES = ["Fairzone", "Base"];

export function todayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function dayNumber(key = todayKey()) {
  return Math.round((Date.parse(key) - Date.parse(EPOCH)) / 86400000) + 1;
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function rng(seed) {
  let a = hash(seed);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(arr, rand) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

// "10v15", "1:1 (8v8)", "8v8-12v12" -> { label: "2:3", value: 1.5 }. Unknown -> null.
export function parseRatio(text) {
  const m = /(\d+)\s*[v:;]\s*(\d+)/i.exec(text || "");
  if (!m) return null;
  const att = +m[1];
  const def = +m[2];
  if (!att || !def) return null;
  const g = gcd(att, def);
  return { label: `${att / g}:${def / g}`, value: def / att };
}

// Simplified ratio choices (atk:def). Every base snaps to the nearest one.
export const RATIOS = [
  { label: "1:1", value: 1 },
  { label: "3:4", value: 4 / 3 },
  { label: "2:3", value: 1.5 },
  { label: "1:2", value: 2 },
];

export function ratioBucket(text) {
  const r = parseRatio(text);
  if (!r) return null;
  let best = RATIOS[0];
  for (const b of RATIOS) {
    if (Math.abs(Math.log(r.value / b.value)) < Math.abs(Math.log(r.value / best.value))) best = b;
  }
  return best;
}

// Bases usable in the games: known ratio and a known type.
export function playableBases(bases) {
  return bases
    .map((b) => ({ ...b, r: parseRatio(b.ratio) }))
    .filter((b) => b.r && TYPES.includes(b.type));
}

// Members mode: 3 pairs of distinct clans with different counts.
export function membersPuzzle(clans, key = todayKey()) {
  const rand = rng(`members:${key}`);
  const pool = shuffle(clans, rand);
  const rounds = [];
  for (let i = 0; i + 1 < pool.length && rounds.length < 3; i += 2) {
    if (pool[i].members === pool[i + 1].members) continue;
    rounds.push([pool[i], pool[i + 1]]);
  }
  return rounds;
}

// Base mode: 3 bases to identify.
export function basesPuzzle(bases, key = todayKey()) {
  return shuffle(playableBases(bases), rng(`bases:${key}`)).slice(0, 3);
}

// Vote mode: 3 head-to-head pairs, each between two different clans' bases.
export function votePuzzle(bases, key = todayKey()) {
  const pool = shuffle(playableBases(bases), rng(`vote:${key}`));
  const used = new Set();
  const rounds = [];
  for (const a of pool) {
    if (rounds.length === 3) break;
    if (used.has(a.base)) continue;
    const b = pool.find((x) => x !== a && !used.has(x.base) && x.clan !== a.clan);
    if (!b) continue;
    used.add(a.base).add(b.base);
    rounds.push([a, b]);
  }
  return rounds;
}
