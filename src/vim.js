// A small, dependency-free Vim engine: text in, keys in, state out. No DOM.
// Behaviour is checked against real Vim by test/against-vim.test.js.

const NAMED = { esc: 'Esc', cr: 'Enter', enter: 'Enter', bs: 'Backspace', tab: 'Tab', space: ' ', lt: '<' };

/** '<Esc>dw' -> ['Esc','d','w'].  '<C-d>' -> 'C-d'. */
export function parseKeys(str) {
  const out = [];
  const re = /<(C-.|[A-Za-z]+)>|([\s\S])/g;
  for (let m; (m = re.exec(str)); ) {
    if (m[2] !== undefined) out.push(m[2]);
    else if (m[1].startsWith('C-')) out.push(m[1]);
    else if (NAMED[m[1].toLowerCase()]) out.push(NAMED[m[1].toLowerCase()]);
    else out.push(...m[0]);
  }
  return out;
}

const SHIFT = 2;
const OPEN = { '(': ')', '[': ']', '{': '}', '<': '>' };
const BLOCK = { '(': '(', ')': '(', b: '(', '[': '[', ']': '[', '{': '{', '}': '{', B: '{', '<': '<', '>': '<' };
const MORE = 'more';
const BAD = 'bad';

const isDigit = (k) => k.length === 1 && k >= '0' && k <= '9';
const indentOf = (s) => s.match(/^\s*/)[0];
const firstNonBlank = (s) => {
  const i = s.search(/\S/);
  return i < 0 ? Math.max(0, s.length - 1) : i;
};
const before = (a, b) => a.r < b.r || (a.r === b.r && a.c < b.c);

/** Vim's default ("magic") regex syntax -> JS RegExp. */
export function vimRegex(pat, flags = 'g') {
  let out = '';
  for (let i = 0; i < pat.length; i++) {
    const ch = pat[i];
    if (ch === '\\' && i + 1 < pat.length) {
      const n = pat[++i];
      if ('(){}+?|='.includes(n)) out += n === '=' ? '?' : n;
      else if (n === '<' || n === '>') out += '\\b';
      else out += '\\' + n;
    } else if ('(){}+?|'.includes(ch)) out += '\\' + ch;
    else out += ch;
  }
  try {
    return new RegExp(out, flags);
  } catch {
    return new RegExp(pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
  }
}

export class Vim {
  constructor(text = '', { r = 0, c = 0, page = 14, readonly = false, onEx = null } = {}) {
    this.lines = text.split('\n');
    this.r = r;
    this.c = c;
    this.want = c;
    this.page = page;
    this.readonly = readonly;
    this.onEx = onEx;
    this.mode = 'normal'; // normal | insert | visual | vline | cmd
    this.anchor = null;
    this.pending = [];
    this.cmd = null; // { type: ':' | '/' | '?', text, from }
    this.regs = {};
    this.undoStack = [];
    this.redoStack = [];
    this.lastFind = null;
    this.lastSearch = null;
    this.lastChange = null;
    this.rec = [];
    this.recVisual = null;
    this.changed = false;
    this.replaying = false;
    this.insert = null;
    this.message = '';
    this.beep = false; // the last key made an impossible command
    this.lastEx = null;
    this.clamp();
  }

  get text() { return this.lines.join('\n'); }
  get visual() { return this.mode === 'visual' || this.mode === 'vline'; }
  /** True when no command is half typed. */
  get idle() { return this.mode === 'normal' && this.pending.length === 0; }
  line(r = this.r) { return this.lines[r]; }

  feedAll(keys) {
    for (const k of typeof keys === 'string' ? parseKeys(keys) : keys) this.feed(k);
    return this;
  }

  feed(key) {
    if (key === 'C-[' || key === 'C-c') key = 'Esc';
    this.message = '';
    this.beep = false;
    if (this.idle) {
      this.rec = [];
      this.recVisual = null;
      this.changed = false;
    }
    this.rec.push(key);
    if (this.mode === 'insert') this.feedInsert(key);
    else if (this.mode === 'cmd') this.feedCmd(key);
    else this.feedNormal(key);
    if (this.idle && this.changed && !this.replaying) {
      this.lastChange = { keys: this.rec.slice(), visual: this.recVisual };
      this.changed = false;
    }
    return this;
  }

  // ---- cursor -------------------------------------------------------------

  clamp() {
    this.r = Math.max(0, Math.min(this.r, this.lines.length - 1));
    const len = this.line().length;
    let max = this.mode === 'insert' ? len : Math.max(0, len - 1);
    if (this.visual && this.want === Infinity) max = len;
    this.c = Math.max(0, Math.min(this.c, max));
  }

  moveTo(r, c, want = c) {
    this.r = r;
    this.c = c;
    this.want = want;
    this.clamp();
    if (want !== Infinity && want === c) this.want = this.c;
  }

  // ---- undo ---------------------------------------------------------------

  snapshot() {
    return { lines: this.lines.slice(), r: this.r, c: this.c };
  }

  beginChange() {
    if (this.insert) return;
    this.undoStack.push(this.snapshot());
    this.redoStack = [];
    this.changed = true;
  }

  restore(from, to) {
    if (!from.length) {
      this.message = from === this.undoStack ? 'Already at oldest change' : 'Already at newest change';
      return;
    }
    const s = from.pop();
    const old = this.lines;
    to.push({ lines: old.slice(), r: s.r, c: s.c });
    this.lines = s.lines.slice();
    let top = 0;
    while (top < this.lines.length && top < old.length && this.lines[top] === old[top]) top++;
    top = Math.min(top, this.lines.length - 1);
    if (top === s.r && from === this.undoStack) this.moveTo(s.r, s.c);
    else this.moveTo(top, firstNonBlank(this.lines[top]));
  }

  // ---- insert mode ----------------------------------------------------------

  startInsert(r, c, { count = 1, auto = false } = {}) {
    this.mode = 'insert';
    this.insert = { count, typed: [], auto };
    this.r = r;
    this.c = c;
    this.clamp();
  }

  dropAutoIndent() {
    if (this.insert.auto && /^\s*$/.test(this.line())) {
      this.lines[this.r] = '';
      this.c = 0;
    }
  }

  insertKey(key) {
    const s = this.line();
    if (key === 'Enter') {
      const indent = indentOf(s).slice(0, this.c);
      const tail = s.slice(this.c).replace(/^\s+/, '');
      this.lines[this.r] = s.slice(0, this.c);
      this.dropAutoIndent();
      this.lines.splice(this.r + 1, 0, indent + tail);
      this.r++;
      this.c = indent.length;
      this.insert.auto = true;
    } else if (key === 'Backspace') {
      if (this.c > 0) {
        this.lines[this.r] = s.slice(0, this.c - 1) + s.slice(this.c);
        this.c--;
      } else if (this.r > 0) {
        this.c = this.line(this.r - 1).length;
        this.lines.splice(this.r - 1, 2, this.line(this.r - 1) + s);
        this.r--;
      }
    } else {
      const ch = key === 'Tab' ? ' '.repeat(SHIFT - (this.c % SHIFT)) : key;
      if (key !== 'Tab' && key.length !== 1) return;
      this.lines[this.r] = s.slice(0, this.c) + ch + s.slice(this.c);
      this.c += ch.length;
      this.insert.auto = false;
    }
  }

  feedInsert(key) {
    if (key !== 'Esc') {
      this.insert.typed.push(key);
      this.insertKey(key);
      return;
    }
    const { count, typed } = this.insert;
    for (let i = 1; i < count; i++) typed.forEach((k) => this.insertKey(k));
    this.dropAutoIndent();
    this.insert = null;
    this.mode = 'normal';
    this.moveTo(this.r, this.c - 1);
  }

  // ---- command line -----------------------------------------------------------

  openCmd(type, text = '') {
    this.cmd = { type, text, from: this.mode };
    this.mode = 'cmd';
  }

  closeCmd() {
    const { from } = this.cmd;
    this.cmd = null;
    this.mode = from;
  }

  feedCmd(key) {
    const cmd = this.cmd;
    if (key === 'Esc' || (key === 'Backspace' && cmd.text === '')) {
      this.closeCmd();
      this.pending = [];
      if (this.visual && cmd.type === ':') this.mode = 'normal';
    } else if (key === 'Backspace') cmd.text = cmd.text.slice(0, -1);
    else if (key === 'Enter') {
      this.closeCmd();
      if (cmd.type === ':') {
        const from = this.visual ? this.visualRange() : null;
        this.mode = 'normal';
        this.runEx(cmd.text.trim(), from);
      } else {
        const pat = cmd.text || (this.lastSearch && this.lastSearch.pat) || '';
        this.lastSearch = { pat, dir: cmd.type === '/' ? 1 : -1 };
        this.pending.push('search!');
        this.run();
      }
    } else if (key.length === 1) cmd.text += key;
  }

  runEx(src, vis) {
    this.lastEx = src;
    const cmd = src.replace(/^:+/, '');
    if (!cmd) return;
    if (this.onEx && this.onEx(cmd)) return;
    const m = cmd.match(/^(%|'<,'>|(?:\d+|\.|\$)(?:,(?:\d+|\.|\$))?)?\s*(.*)$/);
    const at = (t) => (t === '.' ? this.r : t === '$' ? this.lines.length - 1 : Number(t) - 1);
    let a = this.r;
    let b = this.r;
    if (m[1] === '%') [a, b] = [0, this.lines.length - 1];
    else if (m[1] === "'<,'>") {
      if (!vis) return void (this.message = 'E20: Mark not set');
      [a, b] = [vis.s.r, vis.e.r];
    } else if (m[1]) {
      const p = m[1].split(',');
      [a, b] = [at(p[0]), at(p[1] ?? p[0])];
    }
    a = Math.max(0, Math.min(a, this.lines.length - 1));
    b = Math.max(a, Math.min(b, this.lines.length - 1));
    const rest = m[2];
    if (!rest) return this.moveTo(b, firstNonBlank(this.line(b)));
    if (/^noh/.test(rest)) return void (this.lastSearch = null);
    if (rest === 'd' && !this.readonly) return this.applyOp('d', { s: { r: a, c: 0 }, e: { r: b, c: 0 }, linewise: true });
    const s = rest.match(/^s([^\w\s])((?:\\.|(?!\1).)*)(?:\1((?:\\.|(?!\1).)*)(?:\1([gi]*))?)?$/);
    if (s && !this.readonly) {
      const re = vimRegex(s[2], (s[4] || '').includes('g') ? 'g' : '');
      const rep = (s[3] || '').replace(/\$/g, '$$$$').replace(/\\(\d)/g, '$$$1').replace(/(^|[^\\])&/g, '$1$$&').replace(/\\([^\d])/g, '$1');
      let last = -1;
      for (let i = a; i <= b; i++) if (this.line(i).search(re) >= 0) last = i;
      if (last < 0) return void (this.message = `E486: Pattern not found: ${s[2]}`);
      this.beginChange();
      this.changed = false;
      this.lastSearch = { pat: s[2], dir: 1 };
      for (let i = a; i <= last; i++) this.lines[i] = this.lines[i].replace(re, rep);
      return this.moveTo(last, firstNonBlank(this.line(last)));
    }
    this.message = `E492: Not an editor command: ${cmd}`;
  }

  // ---- normal and visual mode -----------------------------------------------------

  feedNormal(key) {
    if (key === 'Esc') {
      this.pending = [];
      if (this.visual) {
        this.mode = 'normal';
        this.want = Math.min(this.want, this.c);
        this.clamp();
      }
      return;
    }
    this.pending.push(key);
    this.run();
  }

  run() {
    const res = this.parse(this.pending);
    if (res === MORE) return;
    this.pending = [];
    if (res === BAD) this.beep = true;
    else res();
  }

  /** Read [count][register][count], then dispatch. Returns MORE, BAD or a thunk. */
  parse(k) {
    let i = 0;
    let count = 0;
    let reg = null;
    const num = () => {
      let n = 0;
      while (i < k.length && isDigit(k[i]) && !(n === 0 && k[i] === '0')) n = n * 10 + Number(k[i++]);
      return n;
    };
    count = num();
    if (k[i] === '"') {
      if (k.length < i + 2) return MORE;
      reg = k[i + 1];
      i += 2;
      count = num() || count;
    }
    if (i >= k.length) return MORE;

    let op = null;
    if ('dcy<>'.includes(k[i])) op = k[i++];
    else if (k[i] === 'g' && 'uU~'.includes(k[i + 1] ?? '?')) {
      op = 'g' + k[i + 1];
      i += 2;
    }

    if (this.visual) return this.parseVisual(k, i, op, count, reg);
    if (!op) return this.parseSimple(k, i, count, reg);

    const c2 = num();
    const total = count && c2 ? count * c2 : count || c2;
    if (i >= k.length) return MORE;
    const same = k[i] === op || k[i] === op[1] || (op[0] === 'g' && k[i] === 'g' && k[i + 1] === op[1]);
    if (same) {
      if (total > 1 && this.r === this.lines.length - 1) return BAD;
      return () => {
        const end = Math.min(this.r + (total || 1) - 1, this.lines.length - 1);
        this.applyOp(op, { s: { r: this.r, c: this.c }, e: { r: end, c: this.c }, linewise: true, stay: true }, reg);
      };
    }
    if (k[i] === 'i' || k[i] === 'a') {
      if (k.length < i + 2) return MORE;
      const range = this.textObject(k[i], k[i + 1], total || 1);
      return range ? () => this.applyOp(op, range, reg) : BAD;
    }
    const m = this.motion(k, i, total, op);
    if (m === MORE || m === BAD) return m;
    return () => {
      const here = { r: this.r, c: this.c };
      const there = { r: m.r, c: m.c };
      const [s, e] = before(there, here) ? [there, here] : [here, there];
      if (m.linewise) return this.applyOp(op, { s, e, linewise: true }, reg);
      this.applyOp(op, { s, e: m.inclusive ? { r: e.r, c: e.c + 1 } : e, adjust: !m.inclusive }, reg);
    };
  }

  /** Resolve the motion that starts at k[i]. */
  motion(k, i, count, op = null) {
    const n = count || 1;
    const { r, c } = this;
    const last = this.lines.length - 1;
    const len = this.line().length;
    const key = k[i];
    const vertical = (row) => (
      { r: row, c: this.want === Infinity ? Math.max(0, this.line(row).length - 1) : this.want, linewise: true, want: this.want }
    );
    const repeat = (fn) => {
      let p = { r, c };
      for (let j = 0; j < n; j++) p = fn(p, j);
      return p;
    };
    switch (key) {
      case 'h': case 'Backspace': return c === 0 && !op ? BAD : { r, c: Math.max(0, c - n) };
      case 'l': case ' ':
        if (!op && c >= len - 1) return BAD;
        return { r, c: Math.min(op ? len : len - 1, c + n) };
      case 'j': return r === last ? BAD : vertical(Math.min(last, r + n));
      case 'k': return r === 0 ? BAD : vertical(Math.max(0, r - n));
      case 'Enter': case '+': return r === last ? BAD : { r: Math.min(last, r + n), c: firstNonBlank(this.line(Math.min(last, r + n))), linewise: true };
      case '-': return r === 0 ? BAD : { r: Math.max(0, r - n), c: firstNonBlank(this.line(Math.max(0, r - n))), linewise: true };
      case '0': return { r, c: 0 };
      case '^': return { r, c: firstNonBlank(this.line()) };
      case '$': {
        const row = Math.min(last, r + n - 1);
        return { r: row, c: Math.max(0, this.line(row).length - 1), inclusive: this.line(row).length > 0, want: Infinity };
      }
      case 'w': case 'W': {
        const big = key === 'W';
        if (op === 'c' && this.cls(r, c, big) !== 0) {
          return { ...repeat((p, j) => this.wordEnd(p, big, j === 0)), inclusive: true };
        }
        return repeat((p, j) => this.wordNext(p, big, op && j === n - 1));
      }
      case 'e': case 'E': return { ...repeat((p) => this.wordEnd(p, key === 'E', false)), inclusive: true };
      case 'b': case 'B': return !r && !c ? BAD : repeat((p) => this.wordPrev(p, key === 'B'));
      case 'G': {
        const row = count ? Math.min(last, count - 1) : last;
        return { r: row, c: firstNonBlank(this.line(row)), linewise: true };
      }
      case 'g': {
        if (k.length < i + 2) return MORE;
        const row = Math.min(last, count ? count - 1 : 0);
        return k[i + 1] === 'g' ? { r: row, c: firstNonBlank(this.line(row)), linewise: true } : BAD;
      }
      case 'f': case 't': case 'F': case 'T': {
        if (k.length < i + 2) return MORE;
        if (k[i + 1].length !== 1) return BAD;
        this.lastFind = { kind: key, ch: k[i + 1] };
        return this.find(key, k[i + 1], n, false);
      }
      case ';': case ',': {
        if (!this.lastFind) return BAD;
        const { kind, ch } = this.lastFind;
        const flip = { f: 'F', F: 'f', t: 'T', T: 't' };
        return this.find(key === ';' ? kind : flip[kind], ch, n, true);
      }
      case '}': case '{': return this.paragraph(key === '}' ? 1 : -1, n);
      case '%': return this.matchBracket();
      case '/': case '?':
        if (k[i + 1] === 'search!') return this.search(this.lastSearch.dir, n);
        this.openCmd(key);
        return MORE;
      case 'n': return this.lastSearch ? this.search(this.lastSearch.dir, n) : BAD;
      case 'N': return this.lastSearch ? this.search(-this.lastSearch.dir, n) : BAD;
      case '*': case '#': {
        const s = this.line();
        let a = c;
        while (a < s.length && !/\w/.test(s[a])) a++;
        const word = a < s.length; // else fall back to the punctuation under the cursor
        if (!word) for (a = c; a < s.length && /\s/.test(s[a]); ) a++;
        if (a >= s.length) return BAD;
        const part = word ? /\w/ : /[^\w\s]/;
        let b = a;
        while (a > 0 && part.test(s[a - 1])) a--;
        while (b < s.length && part.test(s[b])) b++;
        const text = s.slice(a, b).replace(/[\\.*[\]^$/~]/g, '\\$&');
        this.lastSearch = { pat: word ? `\\<${text}\\>` : text, dir: key === '*' ? 1 : -1 };
        return this.search(this.lastSearch.dir, n, { r, c: a });
      }
      case 'C-d': case 'C-u': case 'C-f': case 'C-b': {
        const step = key === 'C-d' || key === 'C-u' ? Math.floor(this.page / 2) : this.page - 2;
        const down = key === 'C-d' || key === 'C-f';
        if (op || r === (down ? last : 0)) return BAD;
        const row = Math.max(0, Math.min(last, r + (down ? step : -step) * n));
        return { r: row, c: firstNonBlank(this.line(row)), linewise: true };
      }
      default: return BAD;
    }
  }

  cls(r, c, big = false) {
    const ch = this.lines[r][c];
    if (ch === undefined || /\s/.test(ch)) return 0;
    return big || /\w/.test(ch) || ch > '\u00ff' ? 1 : 2;
  }

  wordNext({ r, c }, big, stopAtEol) {
    if (!this.lines[r].length) stopAtEol = false;
    const cls = this.cls(r, c, big);
    if (cls) while (c < this.lines[r].length && this.cls(r, c, big) === cls) c++;
    for (;;) {
      if (c >= this.lines[r].length) {
        if (r === this.lines.length - 1 || stopAtEol) return { r, c: this.lines[r].length };
        r++;
        c = 0;
        if (!this.lines[r].length) return { r, c };
      } else if (this.cls(r, c, big)) return { r, c };
      else c++;
    }
  }

  wordEnd({ r, c }, big, stay) {
    const cls = this.cls(r, c, big);
    if (!(cls && this.cls(r, c + 1, big) === cls)) {
      if (stay && cls) return { r, c };
      c++;
      for (;;) {
        if (c >= this.lines[r].length) {
          if (r === this.lines.length - 1) return { r, c: Math.max(0, this.lines[r].length - 1) };
          r++;
          c = 0;
        } else if (this.cls(r, c, big)) break;
        else c++;
      }
    }
    const now = this.cls(r, c, big);
    while (this.cls(r, c + 1, big) === now) c++;
    return { r, c };
  }

  wordPrev({ r, c }, big) {
    c--;
    for (;;) {
      if (c < 0) {
        if (r === 0) return { r, c: 0 };
        r--;
        c = this.lines[r].length - 1;
        if (c < 0) return { r, c: 0 };
      } else if (this.cls(r, c, big)) break;
      else c--;
    }
    const cls = this.cls(r, c, big);
    while (c > 0 && this.cls(r, c - 1, big) === cls) c--;
    return { r, c };
  }

  find(kind, ch, n, repeated) {
    const s = this.line();
    const dir = kind === 'f' || kind === 't' ? 1 : -1;
    const till = kind === 't' || kind === 'T';
    let c = this.c;
    if (till && repeated && n === 1 && s[c + dir] === ch) c += dir;
    for (let j = 0; j < n; j++) {
      c += dir;
      while (c >= 0 && c < s.length && s[c] !== ch) c += dir;
      if (c < 0 || c >= s.length) return BAD;
    }
    return { r: this.r, c: till ? c - dir : c, inclusive: dir === 1 };
  }

  paragraph(dir, n) {
    const last = this.lines.length - 1;
    let r = this.r;
    for (let j = 0; j < n; j++) {
      while (r >= 0 && r <= last && this.lines[r] === '') r += dir;
      while (r >= 0 && r <= last && this.lines[r] !== '') r += dir;
      if (r < 0) return { r: 0, c: 0 };
      if (r > last) return { r: last, c: this.lines[last].length };
    }
    return { r, c: 0 };
  }

  matchBracket() {
    const s = this.line();
    let c = this.c;
    while (c < s.length && !'()[]{}'.includes(s[c])) c++;
    if (c >= s.length) return BAD;
    const p = this.pairOf(this.r, c);
    return p ? { ...p, inclusive: true } : BAD;
  }

  pairOf(r, c) {
    const ch = this.lines[r][c];
    const fwd = ch in OPEN;
    const other = fwd ? OPEN[ch] : Object.keys(OPEN).find((o) => OPEN[o] === ch);
    let depth = 0;
    for (; r >= 0 && r < this.lines.length; r += fwd ? 1 : -1, c = fwd ? 0 : (this.lines[r] ?? '').length - 1) {
      for (; c >= 0 && c < this.lines[r].length; c += fwd ? 1 : -1) {
        if (this.lines[r][c] === ch) depth++;
        else if (this.lines[r][c] === other && --depth === 0) return { r, c };
      }
    }
    return null;
  }

  matches() {
    if (!this.lastSearch || !this.lastSearch.pat) return [];
    return this.findMatches(this.lastSearch.pat);
  }

  findMatches(pat) {
    const re = vimRegex(pat);
    const out = [];
    this.lines.forEach((s, r) => {
      for (const m of s.matchAll(re)) if (m[0]) out.push({ r, c: m.index, len: m[0].length });
    });
    return out;
  }

  search(dir, n, from = { r: this.r, c: this.c }) {
    const all = this.matches();
    if (!all.length) {
      this.message = `E486: Pattern not found: ${this.lastSearch.pat}`;
      return BAD;
    }
    let p = from;
    for (let j = 0; j < n; j++) {
      const hit = dir > 0 ? all.find((m) => before(p, m)) : all.findLast((m) => before(m, p));
      p = hit || (dir > 0 ? all[0] : all[all.length - 1]);
      if (!hit) this.message = dir > 0 ? 'search hit BOTTOM, continuing at TOP' : 'search hit TOP, continuing at BOTTOM';
    }
    return { r: p.r, c: p.c };
  }

  // ---- text objects ---------------------------------------------------------------

  /** Returns { s, e, linewise?, adjust? } with e exclusive, or null. */
  textObject(kind, obj, n) {
    const { r, c } = this;
    const s = this.line();
    const inner = kind === 'i';
    if (obj === 'w' || obj === 'W') {
      const big = obj === 'W';
      const run = (from) => {
        let to = from;
        const cls = this.cls(r, from, big);
        while (to < s.length && this.cls(r, to, big) === cls) to++;
        return to;
      };
      if (!s.length) return null;
      let a = c;
      while (a > 0 && this.cls(r, a - 1, big) === this.cls(r, c, big)) a--;
      let b = a;
      for (let j = 0; j < n && b < s.length; j++) {
        const onSpace = this.cls(r, b, big) === 0;
        b = run(b);
        if (inner) continue;
        if (onSpace) {
          if (b < s.length) b = run(b);
        } else if (b < s.length && this.cls(r, b, big) === 0) b = run(b);
        else if (j === n - 1 && s.slice(0, a).trim()) while (this.cls(r, a - 1, big) === 0) a--;
      }
      return { s: { r, c: a }, e: { r, c: b } };
    }
    if (obj === '"' || obj === "'" || obj === '`') {
      const quotes = [];
      for (let j = 0; j < s.length; j++) {
        if (s[j] === '\\') j++;
        else if (s[j] === obj) quotes.push(j);
      }
      let a;
      if (s[c] === obj) a = quotes[quotes.indexOf(c) & ~1];
      else a = quotes.findLast((q) => q < c) ?? quotes[0];
      const b = quotes.find((q) => q > a);
      if (a === undefined || b === undefined) return null;
      if (inner) return { s: { r, c: a + 1 }, e: { r, c: b } };
      let from = a;
      let to = b + 1;
      while (/\s/.test(s[to] ?? '')) to++;
      if (to === b + 1) while (/\s/.test(s[from - 1] ?? '')) from--;
      return { s: { r, c: from }, e: { r, c: to } };
    }
    if (obj in BLOCK) {
      const o = BLOCK[obj];
      const cl = OPEN[o];
      let open = null;
      if (s[c] === cl) open = this.pairOf(r, c);
      else {
        let depth = 1;
        for (let y = r, x = c; y >= 0 && !open; y--, x = (this.lines[y] ?? '').length - 1) {
          for (; x >= 0; x--) {
            const ch = this.lines[y][x];
            if (ch === cl) depth++;
            else if (ch === o && --depth === 0) {
              open = { r: y, c: x };
              break;
            }
          }
        }
      }
      // Not inside a pair: like Vim 9.1, look ahead for the next one.
      for (let y = r, x = c; y < this.lines.length && !open; y++, x = 0) {
        const at = this.lines[y].indexOf(o, x);
        if (at >= 0) open = { r: y, c: at };
      }
      const close = open && this.pairOf(open.r, open.c);
      if (!close) return null;
      if (!inner) return { s: open, e: { r: close.r, c: close.c + 1 } };
      let st = { r: open.r, c: open.c + 1 };
      if (st.r < close.r && st.c >= this.lines[st.r].length) st = { r: st.r + 1, c: 0 };
      const ownLine = close.r > open.r && /^\s*$/.test(this.lines[close.r].slice(0, close.c));
      if (ownLine) return { s: st, e: { r: close.r, c: 0 }, adjust: true };
      return { s: st, e: close };
    }
    if (obj === 'p') {
      const blank = (y) => this.lines[y] === '';
      const last = this.lines.length - 1;
      let a = r;
      let b = r;
      while (a > 0 && blank(a - 1) === blank(r)) a--;
      while (b < last && blank(b + 1) === blank(r)) b++;
      if (!inner) {
        if (b < last) {
          const kindNext = blank(b + 1);
          while (b < last && blank(b + 1) === kindNext) b++;
        } else while (a > 0 && blank(a - 1) !== blank(r)) a--;
      }
      return { s: { r: a, c: 0 }, e: { r: b, c: 0 }, linewise: true };
    }
    return null;
  }

  // ---- operators ----------------------------------------------------------------------

  slice(s, e) {
    if (s.r === e.r) return this.lines[s.r].slice(s.c, e.c);
    return [this.lines[s.r].slice(s.c), ...this.lines.slice(s.r + 1, e.r), this.lines[e.r].slice(0, e.c)].join('\n');
  }

  cut(s, e) {
    this.lines.splice(s.r, e.r - s.r + 1, this.lines[s.r].slice(0, s.c) + this.lines[e.r].slice(e.c));
  }

  store(reg, text, linewise, yank) {
    if (reg === '_') return;
    const v = { text, linewise };
    this.regs['"'] = v;
    if (reg) this.regs[reg] = v;
    else if (yank) this.regs['0'] = v;
  }

  applyOp(op, range, reg = null, fromVisual = false) {
    let { s, e, linewise } = range;
    if (this.readonly && op !== 'y') return void (this.message = 'E21: this pane is read-only');
    if (range.adjust && e.r > s.r && e.c === 0) {
      e = { r: e.r - 1, c: this.lines[e.r - 1].length };
      if (/^\s*$/.test(this.lines[s.r].slice(0, s.c))) linewise = true;
    }
    if (op === 'd' && !linewise && !fromVisual && e.r > s.r
      && /^\s*$/.test(this.lines[s.r].slice(0, s.c)) && /^\s*$/.test(this.lines[e.r].slice(e.c))) linewise = true;

    if (!linewise && op !== 'c' && s.r === e.r && s.c === e.c) return this.moveTo(s.r, s.c);
    const text = linewise ? this.lines.slice(s.r, e.r + 1).join('\n') : this.slice(s, e);

    if (op === 'y') {
      this.store(reg, text, !!linewise, true);
      const n = e.r - s.r + 1;
      if (n > 2) this.message = `${n} lines yanked`;
      if (range.stay) return;
      return this.moveTo(s.r, s.c);
    }

    this.beginChange();
    if (op === 'd' || op === 'c') {
      this.store(reg, text, !!linewise, false);
      if (!linewise) {
        this.cut(s, e);
        if (op === 'c') return this.startInsert(s.r, s.c);
        return this.moveTo(s.r, s.c);
      }
      if (op === 'c') {
        const indent = indentOf(this.lines[s.r]);
        this.lines.splice(s.r, e.r - s.r + 1, indent);
        return this.startInsert(s.r, indent.length, { auto: true });
      }
      this.lines.splice(s.r, e.r - s.r + 1);
      if (!this.lines.length) this.lines = [''];
      const row = Math.min(s.r, this.lines.length - 1);
      return this.moveTo(row, firstNonBlank(this.lines[row]));
    }
    if (op === '>' || op === '<') {
      for (let y = s.r; y <= e.r; y++) {
        const line = this.lines[y];
        if (op === '>') this.lines[y] = line && ' '.repeat(SHIFT) + line;
        else this.lines[y] = line.slice(Math.min(SHIFT, indentOf(line).length));
      }
      return this.moveTo(s.r, firstNonBlank(this.lines[s.r]));
    }
    const fn = {
      gu: (t) => t.toLowerCase(),
      gU: (t) => t.toUpperCase(),
      'g~': (t) => t.replace(/./g, (ch) => (ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase())),
    }[op];
    for (let y = s.r; y <= e.r; y++) {
      const from = linewise || y > s.r ? 0 : s.c;
      const to = linewise || y < e.r ? this.lines[y].length : e.c;
      const l = this.lines[y];
      this.lines[y] = l.slice(0, from) + fn(l.slice(from, to)) + l.slice(to);
    }
    this.moveTo(s.r, range.stay ? Math.min(this.c, firstNonBlank(this.lines[s.r])) : s.c);
  }

  put(reg, n, after) {
    const v = this.regs[reg || '"'];
    if (!v) return void (this.message = 'E353: Nothing in register');
    this.beginChange();
    if (v.linewise) {
      const block = v.text.split('\n');
      const all = Array.from({ length: n }, () => block).flat();
      const at = after ? this.r + 1 : this.r;
      this.lines.splice(at, 0, ...all);
      return this.moveTo(at, firstNonBlank(this.lines[at]));
    }
    const text = v.text.repeat(n);
    const s = this.line();
    const at = after && s.length ? this.c + 1 : this.c;
    const parts = (s.slice(0, at) + text + s.slice(at)).split('\n');
    this.lines.splice(this.r, 1, ...parts);
    this.moveTo(this.r, text.includes('\n') ? at : at + text.length - 1);
  }

  join(from, count) {
    if (from >= this.lines.length - 1) return;
    this.beginChange();
    let col = this.c;
    for (let j = 0; j < count && from < this.lines.length - 1; j++) {
      const a = this.lines[from];
      const b = this.lines[from + 1].replace(/^\s+/, '');
      const gap = !b || !a || /\s$/.test(a) || b[0] === ')' ? '' : ' ';
      col = a.length;
      this.lines.splice(from, 2, a + gap + b);
    }
    this.moveTo(from, col);
  }

  // ---- commands without a motion ----------------------------------------------------------

  parseSimple(k, i, count, reg) {
    const n = count || 1;
    const key = k[i];
    const edit = (fn) => () => {
      if (this.readonly) this.message = 'E21: this pane is read-only';
      else fn();
    };
    const insertAt = (c) => edit(() => {
      this.beginChange();
      this.startInsert(this.r, c, { count: n });
    });
    const openLine = (at) => edit(() => {
      this.beginChange();
      const indent = indentOf(this.line());
      this.lines.splice(at, 0, indent);
      this.startInsert(at, indent.length, { auto: true });
    });
    const len = this.line().length;
    const span = (op, a, b) => edit(() => this.applyOp(op, { s: { r: this.r, c: a }, e: { r: this.r, c: b } }, reg));
    switch (key) {
      case 'i': return insertAt(this.c);
      case 'a': return insertAt(Math.min(len, this.c + 1));
      case 'I': return insertAt(/^\s*$/.test(this.line()) ? len : firstNonBlank(this.line()));
      case 'A': return insertAt(len);
      case 'o': return openLine(this.r + 1);
      case 'O': return openLine(this.r);
      case 'x': return len ? span('d', this.c, Math.min(len, this.c + n)) : BAD;
      case 'X': return this.c ? span('d', Math.max(0, this.c - n), this.c) : BAD;
      case 'D': return span('d', this.c, len);
      case 'C': return span('c', this.c, len);
      case 's': return span('c', this.c, Math.min(len, this.c + n));
      case 'S': return this.parse([...String(n), ...(reg ? ['"', reg] : []), 'c', 'c']);
      case 'Y': return this.parse([...String(n), ...(reg ? ['"', reg] : []), 'y', 'y']);
      case 'r':
        if (k.length < i + 2) return MORE;
        if (k[i + 1].length !== 1 || this.c + n > len) return BAD;
        return edit(() => {
          this.beginChange();
          const s = this.line();
          this.lines[this.r] = s.slice(0, this.c) + k[i + 1].repeat(n) + s.slice(this.c + n);
          this.moveTo(this.r, this.c + n - 1);
        });
      case '~':
        if (!len) return BAD;
        return edit(() => {
          const to = Math.min(len, this.c + n);
          this.applyOp('g~', { s: { r: this.r, c: this.c }, e: { r: this.r, c: to } });
          this.moveTo(this.r, to);
        });
      case 'J': return edit(() => this.join(this.r, Math.max(1, n - 1)));
      case 'p': return edit(() => this.put(reg, n, true));
      case 'P': return edit(() => this.put(reg, n, false));
      case 'u': return edit(() => this.restore(this.undoStack, this.redoStack));
      case 'C-r': return edit(() => this.restore(this.redoStack, this.undoStack));
      case '.': return edit(() => this.repeat(count));
      case 'v': case 'V': return () => {
        this.anchor = { r: this.r, c: this.c };
        this.mode = key === 'v' ? 'visual' : 'vline';
      };
      case ':': return () => this.openCmd(':', count ? `.,.+${count - 1}` : '');
      default: return this.moveBy(k, i, count);
    }
  }

  moveBy(k, i, count) {
    const m = this.motion(k, i, count);
    if (m === MORE || m === BAD) return m;
    const all = this.visual && m.want === Infinity ? Infinity : 0;
    return () => this.moveTo(m.r, Math.max(m.c, all ? this.lines[m.r].length : 0), m.want ?? m.c);
  }

  repeat(count) {
    const ch = this.lastChange;
    if (!ch) return;
    let { keys } = ch;
    if (count) keys = [...String(count), ...keys.slice(keys.findIndex((x) => !isDigit(x)))];
    this.replaying = true;
    if (ch.visual) {
      const { mode, rows, cols } = ch.visual;
      this.anchor = { r: this.r, c: this.c };
      this.mode = mode;
      this.r = Math.min(this.lines.length - 1, this.r + rows);
      this.c = rows ? cols : this.c + cols;
      this.clamp();
    }
    this.pending = [];
    keys.forEach((x) => this.feed(x));
    this.replaying = false;
    this.changed = false;
  }

  // ---- visual mode -----------------------------------------------------------------------------

  visualRange(forceLine = false) {
    const a = this.anchor;
    const b = { r: this.r, c: this.c };
    const [s, e] = before(b, a) ? [b, a] : [a, b];
    if (forceLine || this.mode === 'vline') return { s: { r: s.r, c: b.r < a.r || this.mode === 'visual' ? s.c : 0 }, e, linewise: true };
    // A selection that covers the line break runs on to the next line.
    if (e.c >= this.lines[e.r].length && e.r < this.lines.length - 1) return { s, e: { r: e.r + 1, c: 0 } };
    return { s, e: { r: e.r, c: Math.min(e.c + 1, this.lines[e.r].length) } };
  }

  parseVisual(k, i, op, count, reg) {
    const n = count || 1;
    // Read the selection, remember its shape for '.', and drop back to normal mode.
    const take = (forceLine = false) => {
      const range = this.visualRange(forceLine);
      const cols = range.linewise ? 0 : range.e.r === range.s.r ? range.e.c - range.s.c - 1 : range.e.c - 1;
      this.recVisual = { mode: range.linewise ? 'vline' : 'visual', rows: range.e.r - range.s.r, cols };
      this.rec = k.slice();
      this.mode = 'normal';
      this.want = this.c;
      return range;
    };
    const run = (o, forceLine = o === '>' || o === '<') => () => this.applyOp(o, take(forceLine), reg, true);
    if (op) return run(op);
    const key = k[i];
    switch (key) {
      case 'x': return run('d');
      case 's': return run('c');
      case 'X': case 'D': return run('d', true);
      case 'S': case 'C': case 'R': return run('c', true);
      case 'Y': return run('y', true);
      case 'u': return run('gu');
      case 'U': return run('gU');
      case '~': return run('g~');
      case 'J': return () => {
        const { s, e } = take(true);
        if (!this.readonly) this.join(s.r, Math.max(1, e.r - s.r));
      };
      case 'r':
        if (k.length < i + 2) return MORE;
        if (k[i + 1].length !== 1 || this.readonly) return BAD;
        return () => {
          const { s, e, linewise } = take();
          this.beginChange();
          for (let y = s.r; y <= e.r; y++) {
            const l = this.lines[y];
            const from = linewise || y > s.r ? 0 : s.c;
            const to = linewise || y < e.r ? l.length : e.c;
            this.lines[y] = l.slice(0, from) + k[i + 1].repeat(to - from) + l.slice(to);
          }
          this.moveTo(s.r, linewise ? 0 : s.c);
        };
      case 'p': case 'P': return () => {
        if (this.readonly) return void (this.message = 'E21: this pane is read-only');
        const v = this.regs[reg || '"'];
        const range = take();
        if (!v) return;
        const wasLast = range.linewise && range.e.r === this.lines.length - 1;
        this.applyOp('d', range, null, true);
        const taken = this.regs['"'];
        this.regs['"'] = v;
        const depth = this.undoStack.length;
        if (range.linewise && !v.linewise) {
          this.lines.splice(range.s.r, 0, '');
          this.moveTo(range.s.r, 0);
          this.put(null, n, false);
          this.moveTo(range.s.r, 0);
        } else if (range.linewise) this.put(null, n, wasLast && range.s.r > 0);
        else if (v.linewise) {
          const l = this.line();
          this.lines.splice(this.r, 1, l.slice(0, range.s.c), l.slice(range.s.c));
          this.put(null, n, true);
        } else {
          const atEnd = range.s.c > 0 && range.s.c >= this.line().length;
          this.c = atEnd ? this.line().length - 1 : range.s.c;
          this.put(null, n, atEnd);
        }
        this.undoStack.length = depth; // delete + put undo as one step
        this.regs['"'] = taken;
      };
      case 'o': return () => {
        const a = this.anchor;
        this.anchor = { r: this.r, c: this.c };
        this.moveTo(a.r, a.c);
      };
      case 'v': case 'V': {
        const target = key === 'v' ? 'visual' : 'vline';
        return () => { this.mode = this.mode === target ? 'normal' : target; };
      }
      case ':': return () => this.openCmd(':', "'<,'>");
      case 'i': case 'a': {
        if (k.length < i + 2) return MORE;
        const range = this.textObject(key, k[i + 1], n);
        if (!range) return BAD;
        return () => {
          this.anchor = { ...range.s };
          if (range.linewise) this.mode = 'vline';
          let { r, c } = range.e;
          if (!range.linewise) {
            if (c === 0 && r > range.s.r) {
              r--;
              c = this.lines[r].length;
              this.want = Infinity;
              this.r = r;
              this.c = c;
              return;
            }
            c--;
          }
          this.moveTo(r, c);
        };
      }
      default: return this.moveBy(k, i, count);
    }
  }
}
