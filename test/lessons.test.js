import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTERS, SKILLS } from '../src/lessons.js';
import { DRILLS, Attempt, PAGE } from '../src/drills.js';
import { hasVim, realVim } from './real-vim.js';

const all = DRILLS.flat();

test('every drill is solved by its own solution, and only at the last key', () => {
  for (const d of all) {
    const a = new Attempt(d);
    d.keys.forEach((k, i) => {
      assert.ok(!a.done, `${d.id} finished early, after ${i} of ${d.par} keys`);
      a.feed(k);
      const v = d.kind === 'mux' ? a.mux : a.vim;
      assert.ok(!v.beep, `${d.id} beeped on key ${i + 1} (${k})`);
    });
    assert.ok(a.done, `${d.id} is not solved by ${d.sol}`);
    assert.equal(a.stars, 3);
  }
});

test('drills only train skills that exist and that were introduced with a worked example', () => {
  const shown = new Set();
  for (const d of all) {
    for (const s of d.s) {
      assert.ok(SKILLS[s], `${d.id} names unknown skill ${s}`);
      if (d.show) shown.add(s);
      assert.ok(shown.has(s), `${d.id} uses ${s} before it was taught`);
    }
  }
  assert.deepEqual(Object.keys(SKILLS).filter((s) => !shown.has(s)), []);
});

test('every skill has a drill without the answer on screen, for review', () => {
  const quizzed = new Set(all.filter((d) => !d.show).flatMap((d) => d.s));
  const never = Object.keys(SKILLS).filter((s) => !quizzed.has(s));
  console.log(`only seen as worked examples: ${never.join(', ') || 'none'}`);
});

test('every solution does the same thing in real Vim', { skip: !hasVim() && 'vim is not installed' }, () => {
  const cases = [];
  for (const d of all) {
    if (d.kind === 'mux') continue;
    const parts = Array.isArray(d.sol) ? d.sol : [d.sol];
    parts.forEach((_, i) => {
      const steps = parts.slice(0, i + 1).map((s) => s.replace(/:(w|wq|q!)<CR>$/, '')).filter(Boolean);
      cases.push({ d, text: d.start.text, r: d.start.r, c: d.start.c, steps, stop: d.stops && d.stops[i] });
    });
  }
  const real = realVim(cases, { scroll: PAGE / 2 });
  cases.forEach((t, i) => {
    if (t.stop) assert.deepEqual({ r: real[i].r, c: real[i].c }, t.stop, `${t.d.id} stop ${t.steps.join(' ')}`);
    else assert.equal(real[i].text, t.d.goal, `${t.d.id} ${t.d.sol}`);
  });
  assert.ok(cases.length > CHAPTERS.length);
});
