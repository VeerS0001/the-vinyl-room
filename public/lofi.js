// The slow side of the room: a warm electric piano, a soft bass, brushed drums a little behind the beat, and the
// crackle of an old record. The drums are recordings; the rest is made here. Like the rock band, it's only heard
// while no Spotify song is on.

export const LOFI_STEPS = 64; // four bars of sixteenths, a chord to each
export const lofiTempo = () => ({ bpm: 70, beatAt: 0 });

// Semitones from middle C: F major 7, E minor 7, D minor 9, C major 7 with its ninth
const CHORDS = [{ root: -31, notes: [-7, -3, 0, 4] }, { root: -32, notes: [-8, -5, -1, 2] }, { root: -34, notes: [-10, -7, -3, 4] }, { root: -36, notes: [-8, -5, -1, 2] }];
const DRUMS = { kick: "x......x..x.....", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.xx" };
const TUNE = { 6: 12, 10: 9, 22: 11, 27: 7, 38: 9, 44: 5, 54: 7, 59: 4 };

/** What is played on one sixteenth, and how late: every other one hangs back, which is the swing. */
export function lofiAt(step) {
  const bar = Math.floor(step / 16), beat = step % 16, chord = CHORDS[bar];
  return {
    drums: Object.keys(DRUMS).filter((name) => DRUMS[name][beat] === "x"), late: step % 2 ? 0.3 : 0,
    chord: beat === 0 ? chord.notes : beat === 10 ? chord.notes.slice(1) : null, long: beat === 0 ? 10 : 6,
    bass: beat === 0 || beat === 7 ? chord.root : beat === 10 ? chord.root + 7 : null, tune: TUNE[step] ?? null, crackle: beat === 0
  };
}

const hertz = (note) => 261.63 * 2 ** (note / 12);

export function createLofi({ context, out, echo, load, keep }) {
  const warm = context.createBiquadFilter(), all = context.createGain();
  warm.type = "lowpass"; warm.frequency.value = 2600; warm.Q.value = 0.4;
  all.gain.value = 0.9;
  warm.connect(all).connect(out);
  all.connect(echo);
  let dust = null;

  function tone(name, at, long, note, level, { shape = "sine", bell = 0, attack = 0.012 } = {}) {
    const gain = context.createGain(), first = context.createOscillator();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + attack);
    gain.gain.exponentialRampToValueAtTime(level * 0.42, at + long * 0.45);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + long);
    gain.connect(warm);
    first.type = shape; first.frequency.value = hertz(note);
    // an old tape never runs quite steady
    first.detune.setValueAtTime(-5, at); first.detune.linearRampToValueAtTime(6, at + long * 0.6); first.detune.linearRampToValueAtTime(-3, at + long);
    first.connect(gain); first.start(at); first.stop(at + long + 0.03);
    keep(name, first, gain);
    if (!bell) return;
    const ring = context.createOscillator(), soft = context.createGain(); // the tine of an electric piano
    ring.type = "sine"; ring.frequency.value = hertz(note) * 4;
    soft.gain.setValueAtTime(level * bell, at); soft.gain.exponentialRampToValueAtTime(0.0001, at + 0.35);
    ring.connect(soft).connect(warm); ring.start(at); ring.stop(at + 0.38);
    keep("tine", ring, soft);
  }
  const loud = { kick: 0.42, snare: 0.13, hat: 0.045 };
  async function hit(name, at) {
    const buffer = await load(name);
    if (!buffer || at < context.currentTime - 0.02) return;
    const source = context.createBufferSource(), level = context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = name === "snare" ? 0.86 : 0.92; // softer, lower, older
    level.gain.value = loud[name] * (0.8 + Math.random() * 0.4);
    source.connect(level).connect(warm);
    source.start(Math.max(at, context.currentTime));
    keep(name, source, level);
  }
  function crackle(at, long) {
    if (!dust) {
      const rate = context.sampleRate;
      dust = context.createBuffer(1, rate * 4, rate);
      const line = dust.getChannelData(0);
      let hiss = 0;
      for (let i = 0; i < line.length; i++) { hiss += ((Math.random() * 2 - 1) - hiss) * 0.3; line[i] = hiss * 0.02; }
      for (let n = 0; n < 60; n++) { const p = Math.floor(Math.random() * (line.length - 60)), size = 0.05 + Math.random() ** 4 * 0.5; for (let k = 0; k < 40; k++) line[p + k] += (Math.random() * 2 - 1) * size * Math.exp(-k / 7); }
    }
    const source = context.createBufferSource(), level = context.createGain();
    source.buffer = dust; level.gain.value = 0.16;
    source.connect(level).connect(out);
    source.start(at, 0, Math.min(4, long));
    keep("dust", source, level);
  }
  return {
    ready: () => Promise.all(Object.keys(DRUMS).map(load)),
    play(step, at, seconds) {
      const now = lofiAt(step), when = at + now.late * seconds;
      for (const name of now.drums) hit(name, when + (name === "snare" ? 0.018 : 0));
      now.chord?.forEach((note, i) => tone("piano", when + i * 0.014, seconds * now.long, note, 0.085, { bell: 0.16 }));
      if (now.bass !== null) tone("bass", when, seconds * 5, now.bass, 0.26, { shape: "triangle", attack: 0.02 });
      if (now.tune !== null && Math.random() < 0.7) tone("tune", when, seconds * 7, now.tune, 0.055, { bell: 0.3 });
      if (now.crackle) crackle(at, seconds * 16);
    }
  };
}
