// Saved progress and the review schedule. Lives in localStorage, this browser only.
const KEY = 'nightherd.v1';
const MIN = 60e3;
const DAY = 864e5;
export const GAPS = [0, 10 * MIN, DAY, 3 * DAY, 7 * DAY, 21 * DAY]; // wait after reaching each box

const fresh = () => ({ stars: {}, skills: {}, rush: 0, days: { last: '', streak: 0 }, sound: false });
const dayOf = (t) => new Date(t).toLocaleDateString('en-CA');

export class Progress {
  constructor(storage = null) {
    this.storage = storage;
    this.data = fresh();
    try {
      Object.assign(this.data, JSON.parse(storage.getItem(KEY)) || {});
    } catch { /* first visit, or storage is blocked */ }
  }

  save() {
    try {
      this.storage.setItem(KEY, JSON.stringify(this.data));
    } catch { /* keep playing without saving */ }
  }

  wipe() {
    this.data = fresh();
    this.save();
  }

  /** Record a finished drill. `clean` = solved from memory, near par. null = a rerun that proves nothing. */
  finish(drill, stars, clean, now = Date.now()) {
    const d = this.data;
    d.stars[drill.id] = Math.max(d.stars[drill.id] || 0, stars);
    for (const id of drill.s) {
      const k = d.skills[id];
      if (!k) d.skills[id] = { box: 1, due: now + GAPS[1] };
      else if (!drill.show && clean !== null) {
        if (!clean) Object.assign(k, { box: Math.max(1, k.box - 1), due: now });
        else if (k.box === 1 || k.due <= now) {
          // Only a drill that was due moves up a box: cramming does not count as remembering.
          k.box = Math.min(GAPS.length - 1, k.box + 1);
          k.due = now + GAPS[k.box];
        }
      }
    }
    const today = dayOf(now);
    if (d.days.last !== today) {
      d.days.streak = d.days.last === dayOf(now - DAY) ? d.days.streak + 1 : 1;
      d.days.last = today;
    }
    this.save();
  }

  streak(now = Date.now()) {
    const { last, streak } = this.data.days;
    return last === dayOf(now) || last === dayOf(now - DAY) ? streak : 0;
  }

  /** Known skills, most overdue first. */
  due(now = Date.now()) {
    return this.known().filter((id) => this.data.skills[id].due <= now);
  }

  known() {
    const { skills } = this.data;
    return Object.keys(skills).sort((a, b) => skills[a].due - skills[b].due);
  }

  knows(id) { return id in this.data.skills; }
  starsFor(drills) { return drills.reduce((n, d) => n + (this.data.stars[d.id] || 0), 0); }
  cleared(drills) { return drills.filter((d) => this.data.stars[d.id]).length; }
}
