// The rhythm lights and graph: they follow a tapped beat, or whatever the microphone hears.
import { tapTempo, pulse, beatPhase, drawnBars, createEar, BARS, RESTING } from "./beat.js";

/** tempo() → { bpm, beatAt } on the clock now(). playing() → whether a record is turning. */
export function createLights({ canvas, room, now, tempo, playing, still }) {
  const x = canvas.getContext("2d");
  const heights = new Float32Array(BARS), wanted = new Float32Array(BARS), caps = new Float32Array(BARS);
  let heard = 0, ear = null, lights = true, graph = true, accent = "#dca766", awake = 0, last = 0, party = 0, show = false, dj = 0, knock = 0;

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
      const rate = wanted[i] > heights[i] ? 26 : 9;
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
    const on = playing();
    awake += ((on ? 1 : 0) - awake) * (1 - Math.exp(-dt * (on ? 2.5 : 4)));
    party += ((on && lights ? 1 : 0) - party) * (1 - Math.exp(-dt * 1.6));
    dj += ((on && show ? 1 : 0) - dj) * (1 - Math.exp(-dt * 1.3));
    if (dj < 0.004) dj = 0;
    if (awake < 0.004 && !on) { knock = 0; room()?.setBeat(0, party < 0.004 ? 0 : party); if (graph) drawGraph(dt); return; }
    if (ear) {
      const now = ear.read(at);
      wanted.set(now.bars);
      knock = now.pulse;
    } else {
      drawnBars(now(), tempo(), wanted);
      // Never more than about two and a half flashes a second, which is gentler on everyone's eyes.
      const { bpm, beatAt } = tempo();
      knock = pulse(now(), bpm > 150 ? { bpm: bpm / 2, beatAt } : { bpm, beatAt });
    }
    if (!on) wanted.fill(0);
    if (ear && knock === 1) heard++;
    const { count, phase } = beatPhase(now(), tempo());
    room()?.setBeat(lights && !still() ? knock * awake : 0, party, still() ? 0 : dj, ear ? heard + 1 - knock : ((count % 4096) + 4096) % 4096 + phase);
    drawGraph(dt);
  }
  requestAnimationFrame(frame);

  const taps = [];
  return {
    /** The DJ's rig: beams from above that swing on the beat. */
    set show(on) { show = on; },
    get knock() { return knock; },
    set lights(on) { lights = on; },
    set graph(on) { graph = on; canvas.hidden = !on; if (on) size(); },
    set accent(colour) { accent = colour; },
    get listening() { return Boolean(ear); },
    get resting() { return RESTING; },
    /** One tap. Resolves to the new tempo once there have been enough. */
    tap() { taps.push(now()); if (taps.length > 16) taps.shift(); return tapTempo(taps); },
    async listen(on) {
      if (!on) { ear?.stop(); ear = null; return; }
      ear ||= await createEar();
    }
  };
}
