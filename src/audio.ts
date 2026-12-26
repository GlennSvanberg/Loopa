let ctx: AudioContext | null = null;
let muted = false;

function ac(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new Ctor();
  }
  return ctx;
}

export function isMuted(): boolean {
  return muted;
}

export function setMuted(value: boolean): void {
  muted = value;
  localStorage.setItem("loopa-mute", value ? "1" : "0");
}

export function loadMute(): boolean {
  muted = localStorage.getItem("loopa-mute") === "1";
  return muted;
}

function beep(freq: number, dur: number, type: OscillatorType, gain = 0.05) {
  if (muted) return;
  const audio = ac();
  if (!audio) return;
  const osc = audio.createOscillator();
  const g = audio.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  g.gain.value = gain;
  g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
  osc.connect(g);
  g.connect(audio.destination);
  osc.start();
  osc.stop(audio.currentTime + dur);
}

export const sfx = {
  capture() {
    beep(520, 0.12, "triangle", 0.06);
    beep(780, 0.16, "sine", 0.04);
  },
  kill() {
    beep(180, 0.18, "sawtooth", 0.05);
  },
  die() {
    beep(110, 0.28, "square", 0.05);
  },
  start() {
    beep(440, 0.1, "triangle", 0.05);
    beep(660, 0.14, "triangle", 0.04);
  },
  click() {
    beep(340, 0.05, "square", 0.03);
  },
};
