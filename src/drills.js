// Turns lesson data into playable drills: works out goals, checks them, grades them.
import { Vim, parseKeys } from './vim.js';
import { Mux } from './mux.js';
import { CHAPTERS } from './lessons.js';

export const PAGE = 14; // visible rows in the editor

const SAME_EX = {
  w: ['w', 'w!', 'write', 'up', 'update'],
  wq: ['wq', 'wq!', 'x', 'x!'],
  'q!': ['q!', 'quit!'],
};

export function splitCursor(marked) {
  const at = marked.indexOf('¦');
  const head = marked.slice(0, at);
  return {
    text: head + marked.slice(at + 1),
    r: head.split('\n').length - 1,
    c: at - head.lastIndexOf('\n') - 1,
  };
}

/** Group raw keys for display: typed text becomes one chunk. [{ label, typed, from, to }] */
export function segments(drill, keys) {
  const a = new Attempt(drill);
  const out = [];
  keys.forEach((key, i) => {
    const v = drill.kind === 'mux' ? a.mux.copy : a.vim;
    const typing = key.length === 1 && (drill.kind === 'mux'
      ? a.mux.mode === 'name' || a.mux.mode === 'pane' || (a.mux.mode === 'copy' && v.mode === 'cmd')
      : v.mode === 'insert' || v.mode === 'cmd');
    const last = out[out.length - 1];
    if (typing && last && last.typed) {
      last.label += key;
      last.to = i + 1;
    } else out.push({ label: key, typed: typing, from: i, to: i + 1 });
    a.feed(key);
  });
  return out;
}

export const keysOf = (sol) => parseKeys(Array.isArray(sol) ? sol.join('') : sol);

function prepare(def, id, chapter) {
  const drill = { ...def, id, chapter, kind: def.kind || (Array.isArray(def.sol) ? 'reach' : 'edit') };
  drill.keys = keysOf(def.sol);
  drill.par = drill.keys.length;
  if (drill.kind === 'mux') return drill;
  drill.start = splitCursor(def.text);
  const v = new Vim(drill.start.text, { ...drill.start, page: PAGE, onEx: () => /^(w|x|q)/.test(v.lastEx) });
  if (drill.kind === 'reach') {
    drill.stops = def.sol.map((s) => {
      v.feedAll(s);
      return { r: v.r, c: v.c };
    });
  } else {
    v.feedAll(drill.keys);
    drill.goal = v.text;
  }
  return drill;
}

export const DRILLS = CHAPTERS.map((ch) => ch.drills.map((d, i) => prepare(d, `${ch.id}-${i + 1}`, ch.id)));
export const drillsFor = (chapterId) => DRILLS[CHAPTERS.findIndex((c) => c.id === chapterId)];

/** One attempt at a drill. Feed it keys until `done`. */
export class Attempt {
  /** `command` gets ex commands the drill does not handle, and returns true if it used one. */
  constructor(drill, command = () => false) {
    this.drill = drill;
    this.command = command;
    this.reset();
  }

  reset() {
    const { drill } = this;
    this.used = [];
    this.stop = 0;
    this.ran = null;
    this.done = false;
    this.failures = (this.failures ?? -1) + 1;
    if (drill.kind === 'mux') {
      this.mux = new Mux(drill.setup);
      return;
    }
    this.vim = new Vim(drill.start.text, {
      ...drill.start,
      page: PAGE,
      onEx: (cmd) => {
        this.ran = cmd;
        const known = /^(w|w!|write|up|update|wq|wq!|x|x!|q|q!|quit|quit!)$/.test(cmd);
        if (known && !(drill.ex && SAME_EX[drill.ex].includes(cmd))) this.wrongEx = cmd;
        return known || this.command(cmd);
      },
    });
  }

  get target() { return this.drill.kind === 'reach' ? this.drill.stops[this.stop] : null; }

  /** The text is right but the player is still in insert mode. */
  get needsEsc() {
    return this.drill.kind === 'edit' && this.vim.mode === 'insert' && this.vim.text === this.drill.goal;
  }

  feed(key) {
    if (this.done) return this;
    const { drill } = this;
    this.used.push(key);
    this.hit = false;
    this.wrongEx = null;
    if (drill.kind === 'mux') {
      const typed = this.mux.mode === 'pane' ? this.mux.focus.input : '';
      if (key === 'Enter' && typed.startsWith(':')) {
        this.mux.focus.input = '';
        if (/^:(q|quit)!?$/.test(typed)) this.wrongEx = 'q';
        else this.command(typed.slice(1));
        return this;
      }
      this.mux.feed(key);
      this.done = drill.goal(this.mux);
      return this;
    }
    const v = this.vim;
    v.feed(key);
    if (drill.kind === 'reach') {
      const t = this.target;
      if (v.idle && v.r === t.r && v.c === t.c) {
        this.hit = true;
        this.stop++;
        this.done = this.stop === drill.stops.length;
      }
    } else if (v.idle && v.text === drill.goal) {
      const ranIt = !drill.ex || (this.ran && SAME_EX[drill.ex].includes(this.ran) && key === 'Enter');
      this.done = ranIt && (drill.uses || []).every((k) => this.used.includes(k));
    }
    return this;
  }

  /** 3 = at or under par, 2 = close, 1 = got there. */
  get stars() {
    const { par } = this.drill;
    const n = this.used.length;
    return n <= par ? 3 : n <= Math.ceil(par * 1.5) + 1 ? 2 : 1;
  }
}
