// The disco's own band: a rock beat with double kicks, a deep bass and a distorted, palm-muted guitar.
// The drums are recordings; the guitar and bass are made here. It's only heard while no Spotify song is playing.

const STEPS = 32; // two bars of sixteenths
const DRUMS = {
  kick:  "x..x..x.x..x..x.x..x..x.x.xxxxxx",
  snare: "....x.......x.......x.......x.x.",
  hat:   "x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.",
  crash: "x..............................."
};
// Semitones above low E, or - for a rest. Capitals ring; the rest are damped with the palm.
const RIFF = "0-00-00-3-3-5-5-0-00-00-6-5-3-3-", RINGS = new Set([8, 12, 24, 26, 28]);
const LOW_E = 41.2;

/** The sixteenths falling between two moments, in milliseconds. */
export function stepsBetween(from, to, { bpm, beatAt }, steps = STEPS) {
  const each = 60000 / bpm / 4, found = [];
  for (let n = Math.ceil((from - beatAt) / each); beatAt + n * each < to; n++) found.push({ step: ((n % steps) + steps) % steps, at: beatAt + n * each });
  return found;
}
/** A comfortable rock tempo for whatever has been tapped. */
export function rockTempo({ bpm, beatAt }, resting = 112) {
  let pace = bpm || resting;
  while (pace < 84) pace *= 2;
  while (pace > 168) pace /= 2;
  return { bpm: pace, beatAt: beatAt || 0 };
}
/** What is played on one sixteenth. */
export function partsAt(step) {
  const note = RIFF[step];
  return { drums: Object.keys(DRUMS).filter((name) => DRUMS[name][step] === "x"), note: note === "-" ? null : Number(note), ring: RINGS.has(step) };
}

export function createBand({ context, out, echo, load, keep }) {
  // An amplifier: driven hard, then through a speaker that has no real highs or deep lows
  const drive = context.createWaveShaper(), body = context.createBiquadFilter(), top = context.createBiquadFilter(), growl = context.createBiquadFilter(), amp = context.createGain();
  drive.curve = Float32Array.from({ length: 1024 }, (_, i) => Math.tanh(((i / 511.5) - 1) * 9));
  drive.oversample = "4x";
  body.type = "highpass"; body.frequency.value = 78;
  growl.type = "peaking"; growl.frequency.value = 720; growl.Q.value = 0.9; growl.gain.value = 5;
  top.type = "lowpass"; top.frequency.value = 3300; top.Q.value = 0.7;
  amp.gain.value = 0.15;
  drive.connect(body).connect(growl).connect(top).connect(amp).connect(out);
  amp.connect(echo);

  function pluck(at, pitch, ring, seconds) {
    const pick = context.createGain(), palm = context.createBiquadFilter(), long = ring ? seconds * 1.9 : seconds * 0.72;
    palm.type = "lowpass"; palm.frequency.setValueAtTime(ring ? 3800 : 1500, at);
    palm.frequency.exponentialRampToValueAtTime(ring ? 1500 : 320, at + long);
    pick.gain.setValueAtTime(0.0001, at);
    pick.gain.exponentialRampToValueAtTime(0.55, at + 0.004);
    pick.gain.exponentialRampToValueAtTime(ring ? 0.22 : 0.03, at + long * 0.8);
    pick.gain.exponentialRampToValueAtTime(0.0001, at + long);
    palm.connect(pick).connect(drive);
    for (const [interval, off] of [[12, -5], [12, 6], [19, 2]]) { // two strings and the fifth above: a power chord
      const string = context.createOscillator();
      string.type = "sawtooth"; string.frequency.value = LOW_E * 2 ** ((pitch + interval) / 12); string.detune.value = off;
      string.connect(palm); string.start(at); string.stop(at + long + 0.02);
      keep("guitar", string, pick);
    }
    const bass = context.createOscillator(), level = context.createGain();
    bass.type = "triangle"; bass.frequency.value = LOW_E * 2 ** (pitch / 12);
    level.gain.setValueAtTime(0.0001, at);
    level.gain.exponentialRampToValueAtTime(0.5, at + 0.006);
    level.gain.exponentialRampToValueAtTime(0.0001, at + long * 1.1);
    bass.connect(level).connect(out);
    bass.start(at); bass.stop(at + long * 1.1 + 0.02);
    keep("bass", bass, level);
  }
  const loud = { kick: 0.95, snare: 0.62, hat: 0.2, crash: 0.26 };
  async function hit(name, at) {
    const buffer = await load(name);
    if (!buffer || at < context.currentTime - 0.02) return;
    const source = context.createBufferSource(), level = context.createGain();
    source.buffer = buffer;
    level.gain.value = loud[name] * (0.9 + Math.random() * 0.2);
    source.connect(level).connect(out);
    if (name !== "kick") level.connect(echo);
    source.start(Math.max(at, context.currentTime));
    keep(name, source, level);
    if (name !== "kick") return;
    const push = context.createOscillator(), weight = context.createGain(); // the part you feel
    push.frequency.setValueAtTime(110, at); push.frequency.exponentialRampToValueAtTime(43, at + 0.08);
    weight.gain.setValueAtTime(0.0001, at); weight.gain.exponentialRampToValueAtTime(0.75, at + 0.005); weight.gain.exponentialRampToValueAtTime(0.0001, at + 0.24);
    push.connect(weight).connect(out); push.start(at); push.stop(at + 0.26);
    keep("push", push, weight);
  }
  return {
    ready: () => Promise.all(Object.keys(DRUMS).map(load)),
    play(step, at, seconds) {
      const { drums, note, ring } = partsAt(step);
      for (const name of drums) hit(name, at);
      if (note !== null) pluck(at, note, ring, seconds);
    }
  };
}
