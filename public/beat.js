// The room's pulse: tapped in by hand, or heard through the microphone. Mostly pure, so it can be tested in Node.

export const SLOWEST = 50, FASTEST = 190, RESTING = 96;
export const BARS = 28;

/** From the moments someone tapped: the speed, and when a beat fell. Null until there are enough. */
export function tapTempo(taps) {
  const recent = [];
  for (let i = taps.length - 1; i >= 0 && recent.length < 9; i--) {
    if (recent.length && recent[0] - taps[i] > 1600) break; // a pause starts the count again
    recent.unshift(taps[i]);
  }
  if (recent.length < 4) return null;
  // A straight line through the taps evens out an unsteady hand.
  const n = recent.length, middle = (n - 1) / 2, mean = recent.reduce((a, b) => a + b, 0) / n;
  let top = 0, bottom = 0;
  recent.forEach((t, i) => { top += (i - middle) * (t - mean); bottom += (i - middle) ** 2; });
  const gap = top / bottom, bpm = Math.min(FASTEST, Math.max(SLOWEST, 60000 / gap));
  return { bpm: Math.round(bpm), beatAt: Math.round(mean + gap * (n - 1 - middle)) };
}

/** Which beat this is, and how far through it, 0 to 1. */
export function beatPhase(now, { bpm, beatAt = 0 }) {
  const beats = ((now - beatAt) * (bpm || RESTING)) / 60000;
  const count = Math.floor(beats);
  return { count, phase: beats - count };
}

/** A knock that dies away: 1 on the beat. The first of every four lands harder. */
export function pulse(now, tempo) {
  const { count, phase } = beatPhase(now, tempo);
  return Math.exp(-phase * 4.2) * (count % 4 === 0 ? 1 : 0.72);
}

const wobble = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

/** Heights for the graph when nothing is listening: low bars knock on the beat, high ones flicker between. */
export function drawnBars(now, tempo, out = new Float32Array(BARS)) {
  const { count, phase } = beatPhase(now, tempo);
  const half = Math.floor(phase * 2), halfPhase = (phase * 2) % 1;
  const quarter = Math.floor(phase * 4), quarterPhase = (phase * 4) % 1;
  for (let i = 0; i < BARS; i++) {
    const x = i / (BARS - 1), low = Math.exp(-((x / 0.24) ** 2)), high = x * x;
    const kick = Math.exp(-phase * 3.6) * (count % 2 === 0 ? 1 : 0.7);
    const snare = count % 2 ? Math.exp(-phase * 5) * Math.exp(-(((x - 0.52) / 0.2) ** 2)) : 0;
    const hat = Math.exp(-(half ? halfPhase : quarterPhase) * 3) * high;
    const tune = (0.35 + 0.65 * wobble(i * 3.7 + count * 5 + quarter)) * Math.exp(-quarterPhase * 1.3) * Math.exp(-(((x - 0.4) / 0.32) ** 2));
    out[i] = Math.min(1, 0.05 + low * kick * (0.72 + 0.28 * wobble(i + count)) + snare * 0.75 + hat * (0.3 + 0.35 * wobble(i * 9 + count + quarter)) + tune * 0.5);
  }
  return out;
}

/** Finds knocks in the low notes: true when this moment is much louder than the last second or so. */
export function createOnset({ refractory = 380 } = {}) {
  const past = [];
  let last = -Infinity;
  return (energy, now) => {
    const mean = past.reduce((a, b) => a + b, 0) / (past.length || 1);
    const spread = Math.sqrt(past.reduce((a, b) => a + (b - mean) ** 2, 0) / (past.length || 1));
    past.push(energy);
    if (past.length > 55) past.shift();
    if (past.length < 12 || now - last < refractory || energy < 0.06 || energy < mean + Math.max(0.035, spread * 1.35)) return false;
    last = now;
    return true;
  };
}

/** Listens to the room itself, the way a disco light does. The sound is never recorded or sent anywhere. */
export async function createEar() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  const context = new AudioContext();
  await context.resume();
  const analyser = context.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.55;
  context.createMediaStreamSource(stream).connect(analyser);
  const bins = new Uint8Array(analyser.frequencyBinCount), bars = new Float32Array(BARS);
  const onset = createOnset(), hertz = context.sampleRate / analyser.fftSize;
  const edges = Array.from({ length: BARS + 1 }, (_, i) => Math.round((45 * (11000 / 45) ** (i / BARS)) / hertz));
  let loudest = 0.35, knock = 0, before = 0;
  return {
    /** bars: 0 to 1 each. pulse: 1 as a beat lands, then fading. */
    read(now) {
      analyser.getByteFrequencyData(bins);
      let peak = 0;
      for (let i = 0; i < BARS; i++) {
        let high = 0;
        for (let b = edges[i]; b < Math.max(edges[i] + 1, edges[i + 1]); b++) high = Math.max(high, bins[b]);
        bars[i] = Math.max(0, high / 255 - 0.12) * (0.85 + 0.5 * (i / BARS));
        peak = Math.max(peak, bars[i]);
      }
      loudest = Math.max(peak, loudest * 0.9985, 0.22); // quiet speakers still fill the graph
      for (let i = 0; i < BARS; i++) bars[i] = Math.min(1, bars[i] / loudest);
      const low = (bars[0] + bars[1] + bars[2] + bars[3]) / 4;
      if (peak > 0.05 && onset(low, now)) knock = 1; else knock *= Math.exp(-(now - before) / 190);
      before = now;
      return { bars, pulse: knock, quiet: peak < 0.05 };
    },
    stop() { stream.getTracks().forEach((track) => track.stop()); context.close(); }
  };
}
