// State in, HTML out.
import { CHAPTERS, SKILLS } from './lessons.js';
import { DRILLS, PAGE, drillsFor, segments } from './drills.js';

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const GLYPH = { blocked: '◉', working: '●', done: '✓', idle: '○' };
const LABEL = { Enter: 'Enter', Esc: 'Esc', Backspace: 'Bksp', ' ': 'Space' };
const keyLabel = (k) => LABEL[k] || (k.startsWith('C-') ? `Ctrl+${k.slice(2)}` : k);
const kbd = (k, cls = '') => `<kbd class="${cls}">${esc(k)}</kbd>`;
const starText = (n) => `${'★'.repeat(n)}<i>${'★'.repeat(3 - n)}</i>`;

export const EXTRAS = [
  { id: 'review', name: 'review', title: 'Review', ask: 'Short sessions, spaced out, beat one long one. This picks what you are about to forget.' },
  { id: 'rush', name: 'rush', title: 'Rush', ask: 'Ninety seconds. Clean solves build your combo and buy back time.' },
  { id: 'keys', name: 'cheat sheet', title: 'Cheat sheet', ask: 'Every key in the game. Bright ones are yours already.' },
];
export const MENU = [...CHAPTERS, ...EXTRAS];

export function chapterStatus(progress, i) {
  const n = progress.cleared(DRILLS[i]);
  if (n === DRILLS[i].length) return 'done';
  if (n) return 'working';
  const next = DRILLS.findIndex((d) => progress.cleared(d) < d.length);
  return i === next ? 'blocked' : 'idle';
}

// ---- shared pieces ----------------------------------------------------------------

function sidebar(g, at) {
  const p = g.progress;
  const items = CHAPTERS.map((ch, i) => {
    const st = chapterStatus(p, i);
    return `<li><button data-act="menu:${i}" class="${i === at ? 'on' : ''}">
      <span class="st-${st}">${GLYPH[st]}</span><span>${ch.agent}</span><span class="muted">${p.cleared(DRILLS[i])}/${DRILLS[i].length}</span>
      <small>${st === 'blocked' ? 'blocked: needs you' : st}</small></button></li>`;
  });
  const due = p.due().length;
  const side = { review: due ? `${due} due` : '', rush: p.data.rush ? `best ${p.data.rush}` : '', keys: '' };
  const extras = EXTRAS.map((x, j) => {
    const i = CHAPTERS.length + j;
    return `<li><button data-act="menu:${i}" class="${i === at ? 'on' : ''}"><span></span><span>${x.name}</span><span class="${x.id === 'review' && due ? 'moon' : 'muted'}">${side[x.id]}</span></button></li>`;
  });
  return `<nav class="pane side"><span class="title">herd</span><ul>${items.join('')}<li class="rule"></li>${extras.join('')}</ul></nav>`;
}

const foot = (items) => `<div class="foot">${items.map(([k, label, act]) => (act
  ? `<button data-act="${act}"><b>${esc(k)}</b> ${label}</button>` : `<span><b>${esc(k)}</b> ${label}</span>`)).join('')}</div>`;

function skillList(p, ids) {
  return `<dl class="skills">${ids.map((id) => {
    const cls = p.knows(id) ? 'moon' : 'new';
    return `<dt class="${cls}">${esc(SKILLS[id].keys)}</dt><dd class="${p.knows(id) ? '' : 'new'}">${esc(SKILLS[id].name)}</dd>`;
  }).join('')}</dl>`;
}

const skillsIn = (drills) => [...new Set(drills.flatMap((d) => d.s))];
const newIn = (i) => {
  const before = new Set(skillsIn(DRILLS.slice(0, i).flat()));
  return skillsIn(DRILLS[i]).filter((s) => !before.has(s));
};

function sky(awake) {
  const stars = '     .            *                  .                       .\n';
  const up = ['  ,ooo,_ ', ' (ooooo`>', "  '|\"|'  "];
  const asleep = ['      z  ', '  ,ooo,_ ', ' (ooooo_>'];
  const rows = [0, 1, 2].map((r) => CHAPTERS.map((_, i) => (i < awake ? `<span class="wool">${esc(up[r])}</span>` : esc(asleep[r]))).join(''));
  return `<div class="sky" aria-hidden="true">${stars}${rows.join('\n')}</div>`;
}

// ---- home ------------------------------------------------------------------------------

export function home(g) {
  const { progress: p, at } = g;
  const item = MENU[at];
  const awake = DRILLS.filter((d) => p.cleared(d) === d.length).length;
  const first = !p.known().length;
  let body;
  if (at < CHAPTERS.length) {
    const drills = DRILLS[at];
    const cleared = p.cleared(drills);
    body = `<h1>${esc(item.title)}</h1><p class="ask">“${esc(item.ask)}”</p><div class="stack">
      ${skillList(p, newIn(at))}
      ${cleared ? `<p class="muted">${cleared} of ${drills.length} solved, ${p.starsFor(drills)} of ${drills.length * 3} stars</p>` : ''}
      <button class="go" data-act="open">Enter: ${cleared === drills.length ? 'play again' : cleared ? 'continue' : 'start'}</button></div>`;
  } else {
    const due = p.due().length;
    const known = p.known().length;
    const more = {
      review: known ? `<p>${due ? `${due} of your ${known} skills are due now.` : `Nothing is due. You can still practise the ${known} you know.`}</p>` : '<p>Finish a few drills first, then come back here.</p>',
      rush: `<p>${p.data.rush ? `Your best is ${p.data.rush}.` : 'No score yet.'} Rush only uses keys you have already met.</p>`,
      keys: '',
    }[item.id];
    const ready = item.id !== 'review' || known;
    body = `<h1>${item.title}</h1><p class="ask">${item.ask}</p><div class="stack">${more}${ready ? '<button class="go" data-act="open">Enter: open</button>' : ''}</div>`;
  }
  const streak = p.streak();
  return `<div class="screen home" data-mode="normal">${sidebar(g, at)}<main class="main">
    <section class="pane"><span class="title">nightherd</span>${sky(awake)}
      <p style="max-width:68ch;margin-top:14px">${first
    ? 'It is 2 a.m. Nine coding agents are stuck and your mouse just died. Unblock them with the keyboard and you will have learned Vim.'
    : `${awake} of ${CHAPTERS.length} agents awake.${streak > 1 ? ` ${streak} nights in a row.` : ''}`}</p><p class="touch">You need a real keyboard for this one. Open it on a computer.</p></section>
    <section class="pane live"><span class="title">${esc(item.agent || item.name)}</span>${body}</section>
    ${foot([['j', 'down', 'down'], ['k', 'up', 'up'], ['Enter', 'open', 'open'], ['m', `sound ${p.data.sound ? 'on' : 'off'}`, 'sound']])}
  </main></div>`;
}

export function cheats(g) {
  const p = g.progress;
  return `<div class="screen" style="grid-template-columns:minmax(0,1fr)" data-mode="normal"><main class="main">
    <section class="pane live"><span class="title">cheat sheet</span><div class="cols">
    ${CHAPTERS.map((ch, i) => `<div class="stack"><h2>${esc(ch.title)}</h2>${skillList(p, newIn(i))}</div>`).join('')}
    </div></section>
    <section class="pane"><span class="title">the whole idea</span><p style="max-width:74ch">Vim is a sentence: <b class="moon">verb</b> + <b class="moon">count</b> + <b class="moon">move or thing</b>. d3w is “delete three words”, ci" is “change inside quotes”. Learn a new move and every verb you know can use it.</p></section>
    ${foot([['q', 'back', 'home']])}</main></div>`;
}

// ---- drills --------------------------------------------------------------------------------

/** Lines of `a` that have no partner in `b`, in order. */
function unmatched(a, b) {
  const L = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = new Set();
  let i = 0;
  let j = 0;
  while (i < a.length) {
    if (j < b.length && a[i] === b[j]) { i++; j++; } else if (j < b.length && L[i][j + 1] >= L[i + 1][j]) j++;
    else out.add(i++);
  }
  return out;
}

function buffer(g, a) {
  const v = a.vim;
  const { drill } = a;
  const top = Math.max(0, Math.min(g.top, v.lines.length - 1));
  const diff = drill.kind === 'edit' ? unmatched(v.lines, drill.goal.split('\n')) : new Set();
  const sel = v.visual ? v.visualRange() : null;
  const pat = v.mode === 'cmd' && v.cmd.type !== ':' ? v.cmd.text : v.lastSearch && v.lastSearch.pat;
  const hits = pat ? v.findMatches(pat) : [];
  const shape = v.mode === 'insert' ? 'bar' : v.pending[v.pending.length - 1] === 'r' ? 'under' : '';
  const stops = drill.kind === 'reach' ? drill.stops.slice(a.stop) : [];
  const inSel = (r, c) => {
    if (!sel || r < sel.s.r || r > sel.e.r) return false;
    if (sel.linewise) return true;
    return (r > sel.s.r || c >= sel.s.c) && (r < sel.e.r || c < sel.e.c);
  };
  const rows = v.lines.slice(top, top + PAGE).map((s, k) => {
    const r = top + k;
    let html = '';
    for (let c = 0; c <= s.length; c++) {
      const isCur = r === v.r && c === v.c;
      const stopAt = stops.findIndex((t) => t.r === r && t.c === c);
      const cls = [
        isCur && `cur ${shape}`,
        stopAt === 0 && 'stop', stopAt > 0 && 'later',
        inSel(r, c) && 'sel',
        hits.some((h) => h.r === r && c >= h.c && c < h.c + h.len) && 'hit',
      ].filter(Boolean).join(' ');
      const ch = c < s.length ? esc(s[c]) : cls ? ' ' : '';
      html += cls ? `<span class="${cls}">${ch}</span>` : ch;
    }
    return `<span class="ln${diff.has(r) ? ' diff' : ''}"><span class="no">${r + 1}</span>${html}</span>`;
  });
  return `<div class="buf">${rows.join('')}</div>`;
}

function goalPane(a) {
  const want = a.drill.goal.split('\n');
  const diff = unmatched(want, a.vim.lines);
  return `<section class="pane goal"><span class="title">make it look like this</span><div class="buf">${want.map((s, r) => (
    `<span class="ln${diff.has(r) ? ' diff' : ''}"><span class="no">${r + 1}</span>${esc(s)}</span>`)).join('')}</div></section>`;
}

function muxPane(m) {
  const copyBuf = () => {
    const v = m.copy;
    const sel = v.visual ? v.visualRange() : null;
    return v.lines.map((s, r) => [...(s || ' ')].map((ch, c) => {
      const cls = [r === v.r && c === v.c && 'cur', sel && sel.s.r <= r && r <= sel.e.r && (r > sel.s.r || c >= sel.s.c) && (r < sel.e.r || c < sel.e.c) && 'sel'].filter(Boolean).join(' ');
      return cls ? `<span class="${cls}">${esc(ch)}</span>` : esc(ch);
    }).join('')).join('\n');
  };
  const inside = (p) => {
    const on = p === m.focus;
    if (on && m.mode === 'copy') return copyBuf();
    const tail = on && m.mode === 'pane' ? `\n${esc(p.input)}<span class="cur"> </span>` : '';
    return `<span class="st-${p.status}">${GLYPH[p.status]} ${p.agent}</span> <span class="muted">${p.status}</span>\n${esc(p.lines.join('\n'))}${tail}`;
  };
  const boxes = m.current.zoom ? [{ pane: m.focus, x: 0, y: 0, w: 1, h: 1 }] : m.rects();
  const field = boxes.map((b) => `<div class="mp ${b.pane === m.focus ? 'on' : ''}" style="left:${b.x * 100}%;top:${b.y * 100}%;width:${b.w * 100}%;height:${b.h * 100}%">${inside(b.pane)}</div>`).join('');
  let over = '';
  if (m.mode === 'goto') {
    over = `<div class="over"><p class="moon">go to</p><ul>${m.gotoRows().map((r, i) => (
      `<li class="${i === m.goto.at ? 'on' : ''}">${r.name.padEnd(6)} ${r.pane.agent.padEnd(8)} <span class="st-${r.pane.status}">${GLYPH[r.pane.status]} ${r.pane.status}</span></li>`)).join('')}</ul>
      <p class="muted" style="margin-top:10px">j k move · b blocked · w working · a all · Enter jump</p></div>`;
  } else if (m.mode === 'name') over = `<div class="over" style="bottom:auto"><p class="moon">name the new tab</p>${esc(m.naming)}<span class="cur"> </span></div>`;
  else if (m.mode === 'detached') over = '<div class="over" style="bottom:auto"><p class="moon">detached</p>The agents keep running without you.</div>';
  return `<div class="mux"><div class="list"><h2>agents</h2><ul>${m.all.map((p) => (
    `<li class="${p === m.focus ? 'on' : ''}"><span class="st-${p.status}">${GLYPH[p.status]}</span> ${p.agent}</li>`)).join('')}</ul></div>
    <div class="area"><div class="tabs">${m.tabs.map((t, i) => `<span class="${i === m.tab ? 'on' : ''}">${i + 1} ${esc(t.name)}</span>`).join('')}</div><div class="field">${field}${over}</div></div></div>`;
}

export function keyRow(drill, keys, used = null) {
  const onPath = used && used.every((k, i) => k === keys[i]) ? used.length : -1;
  return `<div class="keyrow">${segments(drill, keys).map((s) => {
    const state = onPath < 0 ? '' : onPath >= s.to ? 'past' : onPath >= s.from ? 'next' : '';
    const text = s.typed ? s.label.replace(/ /g, '␣') : keyLabel(s.label);
    return kbd(text, `${s.typed && s.label.length > 1 ? 'typed' : ''} ${state}`);
  }).join('')}</div>`;
}

function card(g, a) {
  const { drill } = a;
  const skill = SKILLS[drill.s[0]];
  const level = drill.show ? 2 : g.hint;
  if (a.done) {
    const n = a.used.length;
    const under = n < drill.par;
    const verdict = under ? 'Under par. You found a shorter way than I did.' : n === drill.par ? 'At par. It does not get shorter.' : a.stars === 2 ? 'Close to par.' : 'Solved. There is a shorter way:';
    return `<section class="pane"><span class="title">solved</span><div class="card">
      <div class="stars" aria-label="${a.stars} of 3 stars">${starText(a.stars)}</div>
      <p>${verdict}</p>
      <div class="compare"><span class="muted">you, ${n}</span>${n > 40 ? '<span class="muted">quite a few keys</span>' : keyRow(drill, a.used)}
      ${n > drill.par ? `<span class="muted">par, ${drill.par}</span>${keyRow(drill, drill.keys)}` : ''}</div></div></section>`;
  }
  if (!level) return `<section class="pane"><span class="title">${drill.boss ? 'incident' : 'from memory'}</span><div class="card"><p>Par is ${drill.par} ${drill.par === 1 ? 'key' : 'keys'}. Any way you solve it counts.</p><p class="muted">Tab shows a hint. A second Tab shows the keys.</p></div></section>`;
  const hints = drill.s.map((id) => SKILLS[id]);
  return `<section class="pane"><span class="title">${drill.show ? 'new key' : 'hint'}</span><div class="card">
    ${drill.show ? `<p><b class="moon">${esc(skill.keys)}</b>  ${esc(skill.name)}${skill.was ? `<span class="muted">, instead of ${esc(skill.was)}</span>` : ''}</p><p class="tip">${esc(skill.tip)}</p>`
    : hints.map((h) => `<p><b class="moon">${esc(h.keys)}</b>  ${esc(h.name)}</p>`).join('')}
    ${level > 1 ? keyRow(drill, drill.keys, a.used) : ''}</div></section>`;
}

const MODE_NAME = { normal: 'NORMAL', insert: 'INSERT', visual: 'VISUAL', vline: 'V-LINE', cmd: 'COMMAND', pane: 'HERDR', prefix: 'PREFIX', goto: 'GO TO', copy: 'COPY', name: 'NAME', detached: 'DETACHED' };

function statusBar(g, a) {
  const v = a.vim || (a.mux.mode === 'copy' ? a.mux.copy : null);
  const mode = a.mux ? a.mux.mode : v.mode;
  let line = '';
  if (g.note) line = `<span class="warn">${esc(g.note)}</span>`;
  else if (v && v.mode === 'cmd') line = `${v.cmd.type}${esc(v.cmd.text)}<span class="cur"> </span>`;
  else if (a.needsEsc) line = '<span class="warn">The text is right. Press Esc to finish.</span>';
  else if (a.mux ? a.mux.message : v.message) line = `<span class="warn">${esc(a.mux ? a.mux.message : v.message)}</span>`;
  else if (mode === 'insert') line = '<span class="muted">typing, Esc to stop</span>';
  else if (mode === 'prefix') line = '<span class="muted">now one more key</span>';
  else if (v && v.pending.length) line = `<span class="muted">waiting: </span>${esc(v.pending.map(keyLabel).join(''))}`;
  return `<div class="bar"><span class="mode">${MODE_NAME[mode]}</span><span class="cmd">${line}</span><span class="num muted">${a.used.length} / par ${a.drill.par}</span></div>`;
}

export function play(g) {
  const { attempt: a, run } = g;
  const { drill } = a;
  const mode = a.mux ? a.mux.mode : a.vim.mode;
  const rush = run.kind === 'rush';
  const chapter = run.kind === 'chapter' ? run.at : -1;
  const pips = run.drills ? run.drills.map((d, i) => `<span class="${i === run.i ? 'now' : run.solved.has(d.id) ? 'p' : ''}">${i === run.i ? '■' : run.solved.has(d.id) ? '■' : '□'}</span>`).join('') : '';
  const top = rush
    ? `<div><div class="head"><span class="score">${run.score}</span><span>combo x${run.combo}</span><span id="clock"></span></div><div class="timer"><i id="timer"></i></div></div>`
    : `<div class="head"><span>${esc(run.title)}</span><span class="pips" aria-label="drill ${run.i + 1} of ${run.drills.length}">${pips}</span></div>`;
  const work = a.mux ? muxPane(a.mux) : `<div class="panes ${drill.kind === 'edit' && drill.goal !== drill.start.text ? 'two' : ''}">
    <section class="pane live"><span class="title">${drill.kind === 'reach' ? 'move the cursor' : 'edit this'}</span>${buffer(g, a)}</section>
    ${drill.kind === 'edit' && drill.goal !== drill.start.text ? goalPane(a) : ''}</div>`;
  const keys = a.done && !rush
    ? [['Enter', 'next', 'next'], ['r', 'try again', 'retry'], ['q', 'leave', 'home']]
    : [['Tab', 'hint', 'hint'], [':reset', 'start over', 'reset'], ...(rush ? [] : [[':skip', 'next drill', 'skip']]), [':q', 'leave', 'home']];
  return `<div class="screen playing" data-mode="${mode}">${sidebar(g, chapter < 0 ? MENU.findIndex((m) => m.id === run.kind) : chapter)}<main class="main">
    ${top}<p class="say">${esc(drill.say)}</p>
    <div class="${g.fx}">${work}${statusBar(g, a)}</div>
    ${rush && !g.hint && !drill.show ? '' : card(g, a)}${foot(keys)}</main></div>`;
}

// ---- end of a run ---------------------------------------------------------------------------

export function summary(g) {
  const { run, progress: p } = g;
  let body;
  if (run.kind === 'rush') {
    body = `<h1 class="score">${run.score}</h1><p>${run.record ? 'New best.' : `Best so far: ${p.data.rush}.`} ${run.count} solved, longest combo x${run.longest}.</p>
      ${run.missed.size ? `<div class="stack"><p class="muted">Worth another look:</p>${skillList(p, [...run.missed].slice(0, 5))}</div>` : ''}`;
  } else if (run.kind === 'review') {
    body = `<h1>Review done</h1><p>${run.clean} of ${run.drills.length} from memory. ${run.clean === run.drills.length ? 'These come back later, further apart each time.' : 'The ones you missed come back first.'}</p>`;
  } else {
    const ch = CHAPTERS[run.at];
    const drills = drillsFor(ch.id);
    const all = p.cleared(drills) === drills.length;
    body = `<h1>${ch.agent} ${all ? 'is awake' : 'is still groggy'}</h1><p>${all ? esc(ch.done) : 'You skipped a few. Come back for them any time.'}</p>
      <p class="stars" style="font-size:15px;letter-spacing:0">${p.starsFor(drills)} of ${drills.length * 3} stars</p>
      <p><b class="moon">At work:</b> ${esc(ch.work)}</p>`;
  }
  const next = run.kind === 'chapter' && run.at < CHAPTERS.length - 1;
  return `<div class="screen" data-mode="normal">${sidebar(g, run.kind === 'chapter' ? run.at : MENU.findIndex((m) => m.id === run.kind))}<main class="main">
    <section class="pane live"><span class="title">report</span><div class="stack">${body}
    <button class="go" data-act="onward">Enter: ${run.kind === 'rush' ? 'go again' : next ? `next, ${CHAPTERS[run.at + 1].agent}` : 'back to the herd'}</button></div></section>
    ${foot([['q', 'back to the herd', 'home'], ...(run.kind === 'chapter' ? [['r', 'replay', 'replay']] : [])])}</main></div>`;
}
