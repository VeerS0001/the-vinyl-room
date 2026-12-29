// The rhythm lights and graph: they follow a tapped beat, or whatever the microphone hears.
import { tapTempo, pulse, beatPhase, drawnBars, breathing, createEar, BARS } from "./beat.js";

/** tempo() → { bpm, beatAt } on the clock now(), or null when the song's beat isn't known. playing() → whether a song is
    sounding. band(at) → what the room's own band is really playing, or null. No sound, no beat. */
export function createLights({ canvas, room, now, tempo, playing, band = () => null, still }) {
  const x = canvas.getContext("2d");
  const heights = new Float32Array(BARS), wanted = new Float32Array(BARS), caps = new Float32Array(BARS);
  let heard = 0, ear = null, lights = true, graph = true, accent = "#dca766", awake = 0, last = 0, party = 0, show = false, dj = 0, knock = 0, calm = false, kind = "";

  function size() {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvas.clientWidth * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
  }
  new ResizeObserver(size).observe(canvas);

  function drawGraph(dt) {
    const w = canvas.width, h = canvas.height;
    x.clearRect(0, 0, w, h);
    if (!graph || awake < 0.01) return;
    const step = w / (BARS * 2), wide = Math.max(1.5, step * 0.46);
    x.fillStyle = accent;
    for (let i = 0; i < BARS; i++) {
      const rate = (wanted[i] > heights[i] ? 26 : 9) * (calm ? 0.4 : 1);
      heights[i] += (wanted[i] - heights[i]) * (1 - Math.exp(-dt * rate));
      caps[i] = Math.max(heights[i], caps[i] - dt * 0.42);
      const tall = Math.max(wide, heights[i] * h * 0.90 * awake), cap = caps[i] * h * 0.90 * awake;
      for (const side of [-1, 1]) { // low notes in the middle, high ones out at both ends
        const left = w / 2 + side * (i + 0.5) * step - wide / 2;
        x.globalAlpha = (0.88 - 0.5 * (i / BARS)) * awake;
        x.beginPath(); x.roundRect(left, h - tall, wide, tall, wide / 2); x.fill();
        if (cap > tall + wide * 1.4) { x.globalAlpha *= 0.5; x.fillRect(left, h - cap - wide * 0.4, wide, Math.max(1, wide * 0.3)); }
      }
    }
    x.globalAlpha = 1;
  }

  function frame(at) {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    const dt = Math.min(0.1, (at - last) / 1000 || 0);
    last = at;
    const own = band(at), song = playing(), on = song || Boolean(own);
    awake += ((on ? 1 : 0) - awake) * (1 - Math.exp(-dt * (on ? 2.5 : 4)));
    party += ((on && lights ? 1 : 0) - party) * (1 - Math.exp(-dt * 1.6));
    dj += ((on && show ? 1 : 0) - dj) * (1 - Math.exp(-dt * 1.3));
    if (dj < 0.004) dj = 0;
    if (awake < 0.004 && !on) { knock = 0; room()?.setBeat(0, party < 0.004 ? 0 : party); if (graph) drawGraph(dt); return; }
    const real = own || (ear && song ? ear.read(at) : null), known = real ? null : tempo();
    if (real) { wanted.set(real.bars); knock = real.pulse; } else if (known) {
      drawnBars(now(), known, wanted);
      // Never more than about two and a half flashes a second, which is gentler on everyone's eyes.
      const { bpm, beatAt } = known;
      knock = pulse(now(), bpm > 150 ? { bpm: bpm / 2, beatAt } : { bpm, beatAt });
    } else { breathing(at, wanted); knock *= Math.exp(-dt * 5); }
    if (!on) { wanted.fill(0); knock *= Math.exp(-dt * 8); }
    if (real && knock === 1) heard++;
    const { count, phase } = known ? beatPhase(now(), known) : { count: heard, phase: real ? 1 - knock : (at / 2400) % 1 };
    if (!known && !real && Math.floor(at / 2400) !== drift) { drift = Math.floor(at / 2400); heard++; }
    room()?.setBeat(lights && !still() ? knock * awake * (calm ? 0.4 : 1) : 0, party, still() ? 0 : dj, ((count % 4096) + 4096) % 4096 + phase);
    drawGraph(dt);
  }
  requestAnimationFrame(frame);

  let drift = 0;
  const taps = [];
  return {
    /** The DJ's rig: beams from above that swing on the beat. */
    set show(on) { show = on; },
    get knock() { return knock; },
    set lights(on) { lights = on; },
    set graph(on) { graph = on; canvas.hidden = !on; if (on) size(); },
    set accent(colour) { accent = colour; },
    get listening() { return Boolean(ear); },
    /** Slower and softer. */
    set calm(on) { calm = on; },
    /** "microphone", "tab", or "" when nothing is. */
    get source() { return ear ? kind : ""; },
    /** One tap. Resolves to the new tempo once there have been enough. */
    tap() { taps.push(now()); if (taps.length > 16) taps.shift(); return tapTempo(taps); },
    async listen(from, onEnd = () => {}) {
      if (from && from === kind && ear) return;
      const next = from ? await createEar(from) : null;
      ear?.stop();
      ear = next; kind = from || "";
      if (ear) ear.onEnd = () => { if (ear === next) { ear.stop(); ear = null; kind = ""; onEnd(); } };
    }
  };
}
