// Keys in, screens out. All game flow lives here.
import { CHAPTERS } from './lessons.js';
import { Attempt, DRILLS, PAGE } from './drills.js';
import { Progress } from './progress.js';
import { reviewSession, rushDrills } from './practice.js';
import { MENU, home, cheats, play, summary, chapterStatus } from './view.js';
import { blip } from './sound.js';

const RUSH_MS = 90e3;
const app = document.getElementById('app');
const live = document.getElementById('live');

function store() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const g = { screen: 'home', at: 0, progress: new Progress(store()), attempt: null, run: null, hint: 0, top: 0, note: '', fx: '', keys: '' };
g.at = Math.max(0, CHAPTERS.findIndex((_, i) => ['blocked', 'working'].includes(chapterStatus(g.progress, i))));

const SCREENS = { home, cheats, play, summary };

function draw() {
  app.innerHTML = SCREENS[g.screen](g);
  if (g.screen === 'play' && g.run.kind === 'rush') tick();
  if (!document.hasFocus()) unfocused();
  g.fx = '';
}

const say = (text) => { live.textContent = text; };
const sound = (name) => g.progress.data.sound && blip(name);

// ---- flow -----------------------------------------------------------------------------

function goHome() {
  if (g.run && g.run.kind === 'chapter') g.at = g.run.at;
  g.run = null;
  g.screen = 'home';
}

function begin(drill) {
  g.attempt = new Attempt(drill, command);
  g.hint = 0;
  g.top = 0;
  g.note = '';
  g.screen = 'play';
  say(drill.say);
}

function openChapter(at, fromStart = false) {
  const drills = DRILLS[at];
  const first = drills.findIndex((d) => !g.progress.data.stars[d.id]);
  g.run = {
    kind: 'chapter', at, drills, i: fromStart ? 0 : Math.max(0, first), title: CHAPTERS[at].title,
    solved: new Set(fromStart ? [] : drills.filter((d) => g.progress.data.stars[d.id]).map((d) => d.id)),
  };
  begin(drills[g.run.i]);
}

function openReview() {
  const drills = reviewSession(g.progress);
  if (!drills.length) return;
  g.run = { kind: 'review', drills, i: 0, title: 'Review, from memory', solved: new Set(), clean: 0 };
  begin(drills[0]);
}

function openRush() {
  const feed = rushDrills(g.progress);
  g.run = { kind: 'rush', feed, score: 0, combo: 1, longest: 1, count: 0, left: RUSH_MS, last: null, missed: new Set() };
  begin(feed.next().value);
  g.note = 'The clock starts on your first key.';
}

function openMenu() {
  const item = MENU[g.at];
  if (g.at < CHAPTERS.length) openChapter(g.at);
  else if (item.id === 'review') openReview();
  else if (item.id === 'rush') openRush();
  else g.screen = 'cheats';
}

function next() {
  const { run } = g;
  if (run.kind === 'rush') return begin(run.feed.next().value);
  run.i++;
  if (run.i < run.drills.length) begin(run.drills[run.i]);
  else {
    g.screen = 'summary';
    sound('win');
  }
}

function onward() {
  const { run } = g;
  if (run.kind === 'rush') return openRush();
  if (run.kind === 'chapter' && run.at < CHAPTERS.length - 1) {
    g.at = run.at + 1;
    return openChapter(g.at);
  }
  goHome();
}

function retry() {
  const { drill } = g.attempt;
  begin(drill);
}

function solved() {
  const { attempt: a, run, progress } = g;
  const clean = a.stars >= 2 && !g.hint && !a.failures;
  sound('solve');
  g.fx = 'flash';
  if (run.kind === 'rush') {
    run.count++;
    run.combo = clean ? run.combo + 1 : 1;
    run.longest = Math.max(run.longest, run.combo);
    run.score += 100 * (clean ? run.combo - 1 : 1);
    if (clean) run.left = Math.min(RUSH_MS, run.left + 2000);
    else a.drill.s.forEach((s) => run.missed.add(s));
    if (a.drill.id !== 'hunt') progress.finish(a.drill, a.stars, clean);
    next();
    return;
  }
  // A retry straight after seeing the answer is practice, not proof of memory.
  const proof = run.solved.has(`seen:${a.drill.id}`) ? null : clean;
  progress.finish(a.drill, a.stars, proof);
  if (run.kind === 'review' && proof) run.clean++;
  run.solved.add(a.drill.id).add(`seen:${a.drill.id}`);
  say(`Solved. ${a.stars} of 3 stars. ${a.used.length} keys, par ${a.drill.par}. Press Enter for the next one.`);
}

function hint() {
  if (g.attempt.done) return;
  g.hint = Math.min(2, g.hint + 1);
}

function reset() {
  g.attempt.reset();
  g.top = 0;
  g.note = 'Back to the start.';
}

/** Commands typed inside a drill that belong to the game. */
function command(cmd) {
  if (cmd === 'reset') reset();
  else if (cmd === 'hint') hint();
  else if (cmd === 'skip' && g.run.kind !== 'rush') g.after = next;
  else return false;
  return true;
}

// ---- rush clock --------------------------------------------------------------------------

function tick() {
  const { run } = g;
  const bar = document.getElementById('timer');
  if (!bar) return;
  bar.style.transform = `scaleX(${Math.max(0, run.left / RUSH_MS)})`;
  document.getElementById('clock').textContent = `${Math.ceil(Math.max(0, run.left) / 1000)}s`;
}

setInterval(() => {
  const { run } = g;
  if (g.screen !== 'play' || !run || run.kind !== 'rush' || !run.last) return;
  const now = performance.now();
  if (document.hasFocus()) run.left -= now - run.last;
  run.last = now;
  if (run.left > 0) return tick();
  run.record = run.score > g.progress.data.rush;
  if (run.record) {
    g.progress.data.rush = run.score;
    g.progress.save();
  }
  run.over = now;
  g.screen = 'summary';
  sound('win');
  draw();
}, 100);

// ---- keys -----------------------------------------------------------------------------------

const PLAIN = { Escape: 'Esc', Enter: 'Enter', Backspace: 'Backspace', Tab: 'Tab' };
const CTRL = 'dufbrc[';

/** DOM event -> engine key, or null when the browser should keep it. */
function toKey(e) {
  if (e.metaKey || e.isComposing) return null;
  if (e.key.startsWith('Arrow')) return e.key;
  if (e.ctrlKey && !e.altKey) return CTRL.includes(e.key.toLowerCase()) ? `C-${e.key.toLowerCase()}` : null;
  if (e.key in PLAIN) return PLAIN[e.key];
  return e.key.length === 1 ? e.key : null;
}

function playKey(key, e) {
  const a = g.attempt;
  g.note = '';
  if (a.done) {
    if (key === 'Enter' || key === ' ') next();
    else if (key === 'r') retry();
    else if (key === 'q') goHome();
    return;
  }
  const v = a.vim || a.mux.copy;
  const writing = a.vim ? ['insert', 'cmd'].includes(v.mode) : ['pane', 'name'].includes(a.mux.mode) && a.mux.focus.input;
  if (key.startsWith('Arrow')) {
    const move = { ArrowLeft: 'h', ArrowDown: 'j', ArrowUp: 'k', ArrowRight: 'l' }[key];
    g.note = a.vim && v.mode === 'insert' ? 'No arrows tonight. Esc first, then h j k l.' : `No arrows tonight. That one is ${move}.`;
    g.fx = 'beep';
    return;
  }
  if (key === 'Tab' && !writing) return hint();
  if (a.mux && a.mux.mode === 'detached') return reset();
  const { run } = g;
  if (run.kind === 'rush' && !run.last) run.last = performance.now();
  a.feed(key);
  if (g.after) {
    const go = g.after;
    g.after = null;
    return go();
  }
  if (a.done) return solved();
  if (a.wrongEx) {
    if (a.wrongEx === 'q' || a.wrongEx === 'quit') return goHome();
    g.note = `:${a.wrongEx} works, but this drill wants something else.`;
  }
  if (e && e.getModifierState && e.getModifierState('CapsLock') && /[a-z]/i.test(key) && !writing) g.note = 'Caps Lock is on. In Vim, capitals are different commands.';
  if (a.vim) {
    if (v.r < g.top) g.top = v.r;
    if (v.r >= g.top + PAGE) g.top = v.r - PAGE + 1;
  }
  if (a.hit) sound('hit');
  else if (a.vim ? v.beep : a.mux.beep) {
    g.fx = 'beep';
    sound('no');
  }
}

function homeKey(key) {
  const last = MENU.length - 1;
  if (key === 'j' || key === 'ArrowDown') g.at = Math.min(last, g.at + 1);
  else if (key === 'k' || key === 'ArrowUp') g.at = Math.max(0, g.at - 1);
  else if (key === 'G') g.at = last;
  else if (key === 'g' && g.keys === 'g') g.at = 0;
  else if (key === 'm') act('sound');
  else if (key === 'Enter' || key === 'l') openMenu();
  g.keys = g.keys === 'g' ? '' : key;
}

function onKey(key, e) {
  if (g.screen === 'home') homeKey(key);
  else if (g.screen === 'cheats') {
    if (key === 'j') window.scrollBy(0, 80);
    else if (key === 'k') window.scrollBy(0, -80);
    else if (key === 'q' || key === 'Esc' || key === 'Enter') goHome();
  } else if (g.screen === 'summary') {
    // Ignore keys still in flight when a rush ends.
    if (g.run.over && performance.now() - g.run.over < 900) return;
    if (key === 'Enter') onward();
    else if (key === 'q' || key === 'Esc') goHome();
    else if (key === 'r' && g.run.kind === 'chapter') openChapter(g.run.at, true);
  } else playKey(key, e);
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Dead') {
    g.note = 'Your keyboard layout holds this key back. Press it, then Space.';
    if (g.screen === 'play') draw();
    return;
  }
  const key = toKey(e);
  if (!key) return;
  // Let a focused button keep Enter and Space.
  if ((key === 'Enter' || key === ' ') && document.activeElement && document.activeElement.closest('button')) return;
  e.preventDefault();
  onKey(key, e);
  draw();
});

// ---- the mouse, for people who need it ----------------------------------------------------------

function act(name) {
  const [verb, arg] = name.split(':');
  const acts = {
    menu: () => {
      goHome();
      g.at = Number(arg);
    },
    down: () => homeKey('j'),
    up: () => homeKey('k'),
    open: openMenu,
    home: goHome,
    next,
    skip: next,
    retry,
    reset,
    hint,
    onward,
    focus: () => window.focus(),
    replay: () => openChapter(g.run.at, true),
    sound: () => {
      g.progress.data.sound = !g.progress.data.sound;
      g.progress.save();
      sound('hit');
    },
  };
  acts[verb]();
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (b) act(b.dataset.act);
  else if (g.screen === 'play' && e.target.closest('.buf, .mux')) g.note = 'The mouse is dead, remember? Use the keys.';
  else return;
  draw();
});

function unfocused() {
  if (document.querySelector('.focus')) return;
  app.insertAdjacentHTML('beforeend', '<button class="focus" data-act="focus">Click here so your keys reach the game</button>');
}
addEventListener('blur', unfocused);
addEventListener('focus', draw);

draw();
