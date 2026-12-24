import { store } from "./store";

// Soft synthesised chimes. Nothing plays until the player has tapped once.
let ac: AudioContext | null = null;
let muted = store.get("muted", false);

export function unlockAudio() {
  if (ac) { if (ac.state === "suspended") void ac.resume(); return; }
  try {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ac = new Ctor();
  } catch { ac = null; }
}

export const isMuted = () => muted;
export function setMuted(m: boolean) { muted = m; store.set("muted", m); }

function tone(freq: number, dur: number, type: OscillatorType = "sine", vol = 0.12, delay = 0) {
  if (!ac || muted) return;
  const t = ac.currentTime + delay;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

// A pentatonic scale, so any run of notes sounds pleasant.
const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.51, 1567.98, 1760];

export const sfx = {
  star(i: number) { tone(SCALE[i % SCALE.length], 0.35, "sine", 0.1); tone(SCALE[i % SCALE.length] * 2, 0.2, "sine", 0.03); },
  gap() { tone(196, 0.08, "triangle", 0.06); },
  clear() { tone(330, 0.06, "sine", 0.05); },
  line() { [0, 2, 4].forEach((k, i) => tone(SCALE[k + 3], 0.3, "sine", 0.07, i * 0.06)); },
  hint() { tone(1318, 0.15, "triangle", 0.07); tone(1760, 0.3, "sine", 0.06, 0.08); },
  undo() { tone(440, 0.06, "triangle", 0.05); },
  win() { [0, 2, 4, 5, 7, 9].forEach((k, i) => tone(SCALE[k], 0.6, "sine", 0.09, i * 0.11)); },
};
