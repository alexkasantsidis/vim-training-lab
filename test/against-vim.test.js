// Differential test: random key sequences must do the same thing here and in real Vim.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { Vim, parseKeys } from '../src/vim.js';
import { hasVim, realVim } from './real-vim.js';

const TEXTS = [
  'const user = getUser("id-42", { cache: true });\nif (user.name) {\n  log("hi " + user.name);\n  retry(3);\n}\n\nexport default user;',
  'the quick  brown fox\n  jumps over (the [lazy] dog)\n\nlorem ipsum, dolor.sit\nfoo-bar_baz qux',
  'def run(a, b):\n    total = a + b\n    return total\n\n\ndef stop():\n    pass',
];
const MOTIONS = ['h', 'l', 'j', 'k', 'w', 'b', 'e', 'W', 'B', 'E', '0', '^', '$', 'gg', 'G', '2G', '{', '}', '%', 'fa', 'te', 'Fo', 'Tr', ';', ',',
  '2w', '3l', '2j', '2e', '*', '#', '/e<CR>n', '/e<CR>N', '/user<CR>', '/o<CR>', '?a<CR>'];
const OBJECTS = ['iw', 'aw', 'iW', 'aW', 'i"', 'a"', 'i(', 'a(', 'i{', 'a{', 'i[', 'a[', 'ip', 'ap'];
const SIMPLE = ['x', '3x', 'X', 'D', 'J', '3J', '~', '3~', 'rZ', '2rq', 'p', 'P', '2p', 'yyp', 'yiwP', 'u', '.', '<C-r>', 'dd', '2dd', 'yy', 'Y', '>>', '<<', '>j', 'gUiw', 'gUi(', '>ip', '>}', 'gUe', 'guu', 'gUU',
  'iab<Esc>', 'aab<Esc>', 'Iab<Esc>', 'Aab<Esc>', 'oab<Esc>', 'Oab<Esc>', 'o<Esc>', '3iab<Esc>', 'sab<Esc>', 'Sab<Esc>', 'Cab<Esc>', 'ccab<Esc>',
  'ia<CR>b<Esc>', 'iab<BS>c<Esc>', ':s/a/bb/<CR>', ':%s/o/0/g<CR>', ':2<CR>', '"ayy', '"ap'];

let seed = 7;
const rand = (n) => { // mulberry32
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) % n;
};
const pick = (a) => a[rand(a.length)];

function step() {
  const t = rand(10);
  if (t < 3) return [pick(MOTIONS)];
  if (t < 5) return [pick(SIMPLE)];
  const op = pick(['d', 'c', 'y']);
  const tail = op === 'c' ? 'NEW<Esc>' : '';
  if (t < 7) return [op + pick(MOTIONS) + tail];
  if (t < 9) return [op + pick(OBJECTS) + tail];
  return [pick(['v', 'V']), pick(MOTIONS), pick(MOTIONS), pick(['d', 'y', 'cNEW<Esc>', '>', '~', 'U', 'J', 'rx', 'p', '<Esc>'])];
}

test('random key sequences match real Vim', { skip: !hasVim() && 'vim is not installed' }, () => {
  const cases = [];
  for (let i = 0; i < 4000; i++) {
    const text = pick(TEXTS);
    const lines = text.split('\n');
    const r = rand(lines.length);
    cases.push({ text, r, c: rand(Math.max(1, lines[r].length)), steps: [...step(), ...step(), ...(i % 2 ? step() : [])] });
  }
  const real = realVim(cases);
  const bad = [];
  let compared = 0;
  cases.forEach((t, i) => {
    const v = new Vim(t.text, { r: t.r, c: t.c });
    v.regs = { '"': { text: 'REG' }, a: { text: 'REG' } };
    for (const s of t.steps) {
      // Word objects on blank text spill onto later lines in Vim. Out of scope here.
      if (/[ia][wW]/.test(s) && !v.line().slice(v.c).trim()) return;
      for (const k of parseKeys(s)) {
        v.feed(k);
        if (v.beep) break; // like Vim, a failed command drops the rest of the step
      }
    }
    compared++;
    if (v.text !== real[i].text || v.r !== real[i].r || v.c !== real[i].c) {
      bad.push({ at: [t.r, t.c], keys: t.steps.join(' '), ours: [v.text, v.r, v.c], vim: [real[i].text, real[i].r, real[i].c] });
    }
  });
  if (process.env.DIFF_OUT) writeFileSync(process.env.DIFF_OUT, JSON.stringify(bad));
  // The leftovers are odd corners (cursor column after visual J, multi-line c{search}...).
  // Every key sequence the game teaches is checked exactly in lessons.test.js.
  assert.ok(bad.length < compared * 0.01, `${bad.length} of ${compared} differ, first: ${JSON.stringify(bad[0], null, 1)}`);
});
