# nightherd

A keyboard game that teaches Vim, then the default keys of [herdr](https://herdr.dev), in the browser.

It is 2 a.m., nine coding agents are stuck, and your mouse just died. Each agent teaches one part of Vim. The last one is a small herdr simulator with panes, tabs, the go to picker and copy mode.

## How it teaches

- **One new key at a time.** You see it used once with the keys on screen, then do it again from memory. `Tab` gives a hint, a second `Tab` gives the keys.
- **Verbs and moves, not a list.** `d`, `c` and `y` arrive after the moves, so each new move works with every verb you know.
- **Par.** Any solution passes. Fewer keys earn more stars, and you see the shorter way straight after.
- **Incidents.** Each chapter ends with mixed problems and no help on screen.
- **Review.** Keys come back after 10 minutes, then 1, 3, 7 and 21 days. Miss one and it comes back sooner.
- **Rush.** Ninety seconds of random drills using only the keys you have met.

Inside a drill, `:reset` starts over, `:skip` moves on and `:q` leaves. Progress is saved in your browser.

## Run it

```sh
npm start    # then open http://localhost:8000
```

There is no build step and nothing to install.

To publish it: repo **Settings > Pages > Deploy from a branch**, pick the branch and `/ (root)`. On a free GitHub plan the repo has to be public for Pages.

## Change it

| File | What it does |
| --- | --- |
| `src/lessons.js` | Chapters, drills and skills. Goals and pars are computed from each drill's `sol`. |
| `src/vim.js` | The Vim engine. No DOM. |
| `src/mux.js` | The herdr simulator. |
| `src/practice.js`, `src/progress.js` | Review, rush and saved progress. |
| `src/view.js`, `src/main.js` | Screens and key handling. |

`npm test` checks that every drill is solvable at par. If Vim is installed, it also runs every solution, plus 4,000 random key sequences, through real Vim and compares the results.

## Good to know

- Browser extensions such as Vimium catch keys first. Turn them off for this page.
- `Ctrl+w` closes the browser tab on Windows and Linux, so window commands are left out.
- Text object lookahead follows Vim 9.1: `ci(` works from before the bracket. Older versions need the cursor inside it.

The font is JetBrains Mono, under the [SIL Open Font License](fonts/OFL.txt).
