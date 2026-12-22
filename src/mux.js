// A tiny model of herdr: tabs of split panes, a prefix key, a goto picker and
// copy mode. Keys follow the defaults in https://herdr.dev/docs/keyboard/
import { Vim } from './vim.js';

const agent = (name, status, lines) => ({ agent: name, status, lines, input: '' });
const pane = (p) => ({ pane: p });
const row = (a, b) => ({ split: 'row', a, b }); // side by side
const col = (a, b) => ({ split: 'col', a, b }); // stacked

const scout = () => agent('scout', 'working', ['> map the repo', '  reading src/', '  reading test/']);
const ranger = () => agent('ranger', 'idle', ['> update the docs', '  finished 4 files', '  waiting for work']);
const mason = () => agent('mason', 'blocked', ['> patch the parser', '  parser.js changed', '  Run the tests? (y/n)']);

const SETUPS = {
  solo: () => [{ name: 'main', root: pane(scout()) }],
  pair: () => [{ name: 'main', root: row(pane({ ...scout(), status: 'done' }), pane(mason())) }],
  three: () => [{ name: 'main', root: row(pane(scout()), col(pane(ranger()), pane(mason()))) }],
  farm: () => [
    { name: 'main', root: row(pane(scout()), pane(ranger())) },
    { name: 'api', root: col(pane(agent('locke', 'working', ['> tidy the config', '  12 files left'])), pane(agent('hawk', 'done', ['> find the leak', '  found it: cache.js']))) },
    { name: 'ops', root: row(pane(agent('warden', 'working', ['> watch the deploy', '  all green'])), pane(agent('porter', 'blocked', ['> move the assets', '  214 files to copy', '  Overwrite old ones? (y/n)']))) },
  ],
  error: () => [{ name: 'main', root: pane(agent('hawk', 'blocked', ['> run the suite', '  38 passed', '  1 failed', '  code: E4012 (timeout)', '  look it up, then retry'])) }],
  session: () => [{ name: 'main', root: row(pane(scout()), pane(agent('ranger', 'idle', ['> update the docs', '  finished 4 files', '  session: hx7', '  resume any time']))) }],
};

export class Mux {
  constructor(setup) {
    this.tabs = SETUPS[setup]();
    this.tab = 0;
    this.mode = 'pane'; // pane | prefix | goto | copy | name | detached
    this.clipboard = '';
    this.log = [];
    this.message = '';
    this.beep = false;
    this.goto = null;
    this.copy = null;
    this.naming = '';
    for (const t of this.tabs) t.focus = this.leaves(t.root)[0];
  }

  leaves(node) { return node.pane ? [node.pane] : [...this.leaves(node.a), ...this.leaves(node.b)]; }
  get current() { return this.tabs[this.tab]; }
  get focus() { return this.current.focus; }
  get panes() { return this.leaves(this.current.root); }
  get all() { return this.tabs.flatMap((t) => this.leaves(t.root)); }

  /** Layout as text: (1|2) is side by side, (1/2) is stacked. */
  get shape() {
    let n = 0;
    const walk = (x) => (x.pane ? String(++n) : `(${walk(x.a)}${x.split === 'row' ? '|' : '/'}${walk(x.b)})`);
    return walk(this.current.root);
  }

  /** Every pane of the current tab with its place in a 1 x 1 box. */
  rects(node = this.current.root, x = 0, y = 0, w = 1, h = 1) {
    if (node.pane) return [{ pane: node.pane, x, y, w, h }];
    if (node.split === 'row') return [...this.rects(node.a, x, y, w / 2, h), ...this.rects(node.b, x + w / 2, y, w / 2, h)];
    return [...this.rects(node.a, x, y, w, h / 2), ...this.rects(node.b, x, y + h / 2, w, h / 2)];
  }

  gotoRows() {
    return this.tabs
      .flatMap((t, tab) => this.leaves(t.root).map((p) => ({ tab, name: t.name, pane: p })))
      .filter((r) => !this.goto.filter || r.pane.status === this.goto.filter);
  }

  feed(key) {
    this.message = '';
    this.beep = false;
    this[`in_${this.mode}`](key);
    return this;
  }

  in_detached() { this.beep = true; }

  in_pane(key) {
    if (key === 'C-b') {
      this.mode = 'prefix';
      return;
    }
    const p = this.focus;
    if (key === 'Backspace') p.input = p.input.slice(0, -1);
    else if (key === 'Enter') {
      if (!p.input) return;
      p.lines.push(`> ${p.input}`);
      if (p.status === 'blocked') {
        p.status = 'working';
        p.lines.push('  on it');
      }
      p.input = '';
    } else if (key.length === 1) p.input += key;
  }

  in_prefix(key) {
    this.mode = 'pane';
    const t = this.current;
    if ('hjkl'.includes(key)) return this.move(key);
    if (key === 'v' || key === '-') {
      const fresh = agent('shell', 'idle', ['$']);
      this.replace(t.focus, (old) => (key === 'v' ? row(old, pane(fresh)) : col(old, pane(fresh))));
      t.focus = fresh;
      t.zoom = false;
      this.log.push('split');
    } else if (key === 'z') {
      if (this.panes.length < 2) return void (this.message = 'Only one pane here');
      t.zoom = !t.zoom;
      this.log.push(t.zoom ? 'zoom' : 'unzoom');
    } else if (key === 'x') {
      if (this.panes.length < 2) return void (this.message = 'This is the last pane');
      this.replace(t.focus, () => null);
      t.focus = this.panes[0];
      t.zoom = false;
      this.log.push('close');
    } else if (key === 'c') {
      this.mode = 'name';
      this.naming = '';
    } else if (key === 'n' || key === 'p') {
      this.tab = (this.tab + (key === 'n' ? 1 : -1) + this.tabs.length) % this.tabs.length;
    } else if (key >= '1' && key <= '9' && this.tabs[key - 1]) this.tab = key - 1;
    else if (key === 'g') {
      this.mode = 'goto';
      this.goto = { at: 0, filter: null };
    } else if (key === '[') {
      const { lines } = this.focus;
      this.mode = 'copy';
      this.copy = new Vim(lines.join('\n'), { r: lines.length - 1, c: 0, readonly: true });
    } else if (key === 'q') this.mode = 'detached';
    else if (key !== 'Esc') {
      this.beep = true;
      this.message = `No action on Ctrl+b ${key}`;
    }
  }

  in_name(key) {
    if (key === 'Esc') this.mode = 'pane';
    else if (key === 'Backspace') this.naming = this.naming.slice(0, -1);
    else if (key === 'Enter') {
      const p = agent('shell', 'idle', ['$']);
      this.tabs.push({ name: this.naming || String(this.tabs.length + 1), root: pane(p), focus: p });
      this.tab = this.tabs.length - 1;
      this.mode = 'pane';
    } else if (key.length === 1) this.naming += key;
  }

  in_goto(key) {
    const g = this.goto;
    const rows = this.gotoRows();
    const filters = { b: 'blocked', w: 'working', i: 'idle', d: 'done', a: null };
    if (key === 'j') g.at = Math.min(rows.length - 1, g.at + 1);
    else if (key === 'k') g.at = Math.max(0, g.at - 1);
    else if (key in filters) Object.assign(g, { filter: filters[key], at: 0 });
    else if (key === 'Esc') this.mode = 'pane';
    else if (key === 'Enter' && rows[g.at]) {
      this.tab = rows[g.at].tab;
      this.current.focus = rows[g.at].pane;
      this.current.zoom = false;
      this.mode = 'pane';
    } else this.beep = true;
  }

  in_copy(key) {
    const v = this.copy;
    if (v.idle && (key === 'q' || key === 'Esc')) {
      this.mode = 'pane';
      return;
    }
    if (v.mode === 'visual' && key === 'Enter') key = 'y';
    v.feed(key);
    this.beep = v.beep;
    this.message = v.message;
    if (key === 'y' && v.idle && v.regs['"']) {
      this.clipboard = v.regs['"'].text;
      this.message = `Copied: ${this.clipboard}`;
      this.mode = 'pane';
    }
  }

  move(key) {
    const all = this.rects();
    const me = all.find((r) => r.pane === this.focus);
    const eps = 1e-6;
    const near = (a, b) => Math.abs(a - b) < eps;
    const rowsMeet = (r) => r.y < me.y + me.h - eps && r.y + r.h > me.y + eps;
    const colsMeet = (r) => r.x < me.x + me.w - eps && r.x + r.w > me.x + eps;
    const next = all.find((r) => ({
      h: near(r.x + r.w, me.x) && rowsMeet(r),
      l: near(r.x, me.x + me.w) && rowsMeet(r),
      k: near(r.y + r.h, me.y) && colsMeet(r),
      j: near(r.y, me.y + me.h) && colsMeet(r),
    })[key]);
    if (!next) return void (this.beep = true);
    this.current.focus = next.pane;
    this.current.zoom = false;
  }

  /** Swap the leaf holding `target` for fn(leaf). null removes it. */
  replace(target, fn) {
    const walk = (node) => {
      if (node.pane) return node.pane === target ? fn(node) : node;
      const a = walk(node.a);
      const b = walk(node.b);
      return a && b ? { ...node, a, b } : a || b;
    };
    this.current.root = walk(this.current.root);
  }
}
