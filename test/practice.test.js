import test from 'node:test';
import assert from 'node:assert/strict';
import { SKILLS } from '../src/lessons.js';
import { DRILLS, Attempt } from '../src/drills.js';
import { Progress, GAPS } from '../src/progress.js';
import { hunt, reviewSession, rushDrills } from '../src/practice.js';

const veteran = () => {
  const p = new Progress();
  for (const id of Object.keys(SKILLS)) p.data.skills[id] = { box: 1, due: 0 };
  return p;
};
const solve = (d) => {
  const a = new Attempt(d);
  d.keys.forEach((k) => a.feed(k));
  return a;
};

test('hunts are solvable at par, for a beginner and a veteran', () => {
  for (const p of [new Progress(), veteran()]) {
    for (let i = 0; i < 40; i++) {
      const a = solve(hunt(p));
      assert.ok(a.done, JSON.stringify(a.drill));
      assert.equal(a.stars, 3);
    }
  }
});

test('rush never uses a drill with an unknown skill', () => {
  const p = new Progress();
  p.finish(DRILLS[0][0], 3, false);
  const it = rushDrills(p);
  for (let i = 0; i < 20; i++) assert.ok(it.next().value.s.every((s) => p.knows(s)));
});

test('review covers due skills without repeats', () => {
  const set = reviewSession(veteran());
  assert.equal(set.length, 8);
  assert.equal(new Set(set).size, 8);
  assert.deepEqual(reviewSession(new Progress()), []);
});

test('skills move up a box when remembered on time and drop when missed', () => {
  const p = new Progress();
  const shown = DRILLS[0][0];
  const quiz = DRILLS[0][2];
  p.finish(shown, 3, false, 1000);
  assert.equal(p.data.skills.hjkl.box, 1);
  p.finish(quiz, 3, true, 2000);
  assert.deepEqual(p.data.skills.hjkl, { box: 2, due: 2000 + GAPS[2] });
  p.finish(quiz, 3, true, 3000);
  assert.equal(p.data.skills.hjkl.box, 2, 'cramming does not promote');
  p.finish(quiz, 1, false, 4000);
  assert.deepEqual(p.data.skills.hjkl, { box: 1, due: 4000 });
});
