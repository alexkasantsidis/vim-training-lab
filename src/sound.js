// Four short beeps. Off by default; m on the home screen turns them on.
const TUNES = { hit: [[660, 0]], no: [[150, 0]], solve: [[523, 0], [784, 0.07]], win: [[523, 0], [659, 0.09], [784, 0.18], [1047, 0.27]] };
let ctx = null;

export function blip(name) {
  try {
    ctx ??= new AudioContext();
    for (const [freq, at] of TUNES[name]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = ctx.currentTime + at;
      osc.type = 'triangle';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.08, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.13);
    }
  } catch { /* no audio here, no problem */ }
}
