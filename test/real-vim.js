// Runs a list of { text, r, c, steps } cases (each step is one whole command) through the installed Vim.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = `
set nocompatible autoindent expandtab shiftwidth=2 softtabstop=2 backspace=2 nojoinspaces cpoptions&vim belloff=all
let cases = json_decode(join(readfile($CASES), "\\n"))
let out = []
for t in cases
  enew!
  call setline(1, t.lines)
  let ul = &undolevels
  set undolevels=-1
  exe "normal! a \\<BS>\\<Esc>"
  let &undolevels = ul
  setlocal scroll=SCROLL
  call cursor(t.r + 1, t.c + 1)
  let @/ = 'no such text'
  let @" = 'REG'
  let @a = 'REG'
  call setcharsearch({'char': ''})
  for s in t.steps
    try
      exe 'normal! ' . eval('"' . s . '"')
    catch
    endtry
  endfor
  call add(out, {'text': join(getline(1, '$'), "\\n"), 'r': line('.') - 1, 'c': col('.') - 1})
endfor
call writefile([json_encode(out)], $OUT)
qa!
`;

const escapeKeys = (keys) => keys.replace(/[\\"]/g, '\\$&').replace(/<(?=(?:C-.|Esc|CR|BS|Tab|Space)>)/g, '\\<');

export function hasVim() {
  try {
    execFileSync('vim', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

export function realVim(cases, { scroll = 7 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'vimcase-'));
  const file = (n) => join(dir, n);
  writeFileSync(file('run.vim'), SCRIPT.replace('SCROLL', scroll));
  writeFileSync(file('cases.json'), JSON.stringify(cases.map((t) => ({
    lines: t.text.split('\n'), r: t.r, c: t.c, steps: t.steps.map(escapeKeys),
  }))));
  // Vim exits non-zero when any command beeped, which is expected here.
  spawnSync('vim', ['-u', 'NONE', '-i', 'NONE', '-n', '-T', 'dumb', '--not-a-term', '-S', file('run.vim')], {
    env: { ...process.env, CASES: file('cases.json'), OUT: file('out.json') }, stdio: 'ignore', timeout: 90000,
  });
  return JSON.parse(readFileSync(file('out.json'), 'utf8'));
}
