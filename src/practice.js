// Endless practice: review sessions and rush rounds built from what you already know.
import { Vim } from './vim.js';
import { DRILLS } from './drills.js';

const shuffle = (a, rand = Math.random) => {
  const out = [...a];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

/** Unaided drills whose skills have all been met. */
export const playable = (progress) => DRILLS.flat().filter((d) => !d.show && d.s.every((s) => progress.knows(s)));

/** Due skills first, then the ones coming due soonest. One drill per skill, mixed order. */
export function reviewSession(progress, size = 8) {
  const pool = shuffle(playable(progress));
  const picked = new Set();
  const covered = new Set();
  for (const id of [...new Set([...progress.due(), ...progress.known()])]) {
    if (picked.size >= size) break;
    if (covered.has(id)) continue;
    const d = pool.find((x) => x.s.includes(id) && !picked.has(x));
    if (!d) continue;
    picked.add(d);
    d.s.forEach((s) => covered.add(s));
  }
  return shuffle([...picked]);
}

const FIELDS = [
  'async function wake(agent) {\n  if (agent.idle) {\n    await agent.poke("hey");\n  }\n  return agent.status;\n}',
  'scout    working   main\nmason    blocked   fix/parser\nlocke    done      main\nhawk     idle      docs/typos',
  'def count(herd):\n    total = 0\n    for sheep in herd:\n        total += 1\n    return total',
  '[keys]\nprefix = "ctrl+b"\nzoom = "prefix+z"\n\n[theme]\nname = "pasture"\nquiet = true',
  '{\n  "name": "nightherd",\n  "agents": 9,\n  "awake": ["scout", "hawk"],\n  "mouse": null\n}',
];

function movesFor(progress, target) {
  const has = (s) => progress.knows(s);
  const moves = ['h', 'j', 'k', 'l'];
  if (has('count')) for (const m of 'hjkl') for (let n = 2; n <= 9; n++) moves.push(n + m);
  if (has('words')) moves.push('w', 'b', 'e', '2w', '3w', '2b', '3b', '2e', '3e');
  if (has('line')) moves.push('0', '^', '$');
  if (has('file')) moves.push('gg', 'G', '2G', '3G', '4G', '5G', '6G');
  if (has('find')) moves.push(`f${target}`, `t${target}`, `F${target}`, ';');
  if (has('block')) moves.push('{', '}');
  if (has('match')) moves.push('%');
  return moves;
}

/** Shortest route in keystrokes between two cells, using only the given moves. */
export function route(text, from, to, moves) {
  // j and k aim for a remembered column, so that column is part of the state.
  const id = (p) => `${p.r},${p.c},${p.want}`;
  const start = { r: from.r, c: from.c, want: from.c };
  const best = new Map([[id(start), { cost: 0, keys: '', p: start }]]);
  const closed = new Set();
  for (;;) {
    let here = null;
    for (const [k, n] of best) if (!closed.has(k) && (!here || n.cost < here.cost)) here = n;
    if (!here) return null;
    if (here.p.r === to.r && here.p.c === to.c) return here.keys;
    closed.add(id(here.p));
    for (const m of moves) {
      if (m === ';') continue; // depends on history, so it is not a plain edge
      const v = new Vim(text, here.p);
      v.want = here.p.want;
      v.feedAll(m);
      const p = { r: v.r, c: v.c, want: v.want };
      const cost = here.cost + m.length;
      const old = best.get(id(p));
      if (!old || cost < old.cost) best.set(id(p), { cost, keys: here.keys + m, p });
    }
  }
}

export function hunt(progress, rand = Math.random, maxPar = 10) {
  const text = FIELDS[Math.floor(rand() * FIELDS.length)];
  const cells = text.split('\n').flatMap((s, r) => [...s].flatMap((ch, c) => (/\S/.test(ch) ? [{ r, c, ch }] : [])));
  const pick = () => cells[Math.floor(rand() * cells.length)];
  let from;
  let to;
  let keys;
  do {
    from = pick();
    to = pick();
    const gap = Math.abs(to.r - from.r) + Math.abs(to.c - from.c);
    keys = gap < 3 || (gap > maxPar && !progress.knows('count')) ? '' : route(text, from, to, movesFor(progress, to.ch));
  } while (!keys || keys.length > maxPar);
  return {
    id: 'hunt', kind: 'reach', s: [], say: 'Catch the bug.', sol: [keys], keys: [...keys], par: keys.length,
    start: { text, r: from.r, c: from.c }, stops: [{ r: to.r, c: to.c }],
  };
}

/** Endless supply for rush: known drills mixed with random hunts. */
export function* rushDrills(progress) {
  const pool = playable(progress).filter((d) => d.par <= 16);
  let bag = [];
  for (let i = 0; ; i++) {
    if (i % 2 === 0 || !pool.length) yield hunt(progress);
    else {
      if (!bag.length) bag = shuffle(pool);
      yield bag.pop();
    }
  }
}
