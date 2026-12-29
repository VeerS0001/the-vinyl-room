// What the place and the player sound like: the sea, the rain, needle crackle, a knob turning.
// None of it may ever be heard with a Spotify song, so setAllowed(false) closes one gate that everything
// passes through. Most are field recordings, cut by scene/sounds.py; each loop carries a quarter second of itself at
// both ends, so it joins up wherever a browser's MP3 decoder happens to start.

const EDGE = 0.25, LOOP = 24, CROSS = 1.5, SHUT = 0.12;

const BEDS = { home: "home", pub: "pub", cyberpunk: "cyberpunk", beach: "beach", rooftop: "rooftop", cabin: "cabin", cafe: "cafe" };
const MACHINES = { turntable: "vinyl", radio: "radio", laptop: "fan", stereo: "tape" };
const RAIN = { beach: "rainDeck", rooftop: "rainDeck", cabin: "rainDeck", cyberpunk: "rainDeck", home: "rainWindow", pub: "rainWindow", cafe: "rainWindow" };
export const SHOTS = ["tune", "tuned", "knob", "click", "typing", "doorOpen", "doorShut", "tapeOut", "tapeIn", "play", "blow", "switch", "chain", "strike", "neon", "ear", "plug", "unplug", "needleDown", "needleUp", "recordDown"];
const THUNDER = ["thunder1", "thunder2"];
const NEAR = new Set(["ear", "plug", "unplug"]); // heard through the earphones themselves, so never muffled

// How loud each is played, evening out the files: places land near -38 LUFS, machines near -42, well behind everything else.
const LEVEL = {
  home: 0.35, pub: 0.20, cyberpunk: 0.22, beach: 0.24, rooftop: 0.24, cabin: 0.30, cafe: 0.22, rainDeck: 0.30, rainWindow: 0.32,
  vinyl: 0.32, radio: 0.28, fan: 0.12, tape: 0.34, tune: 0.22, thunder1: 0.36, thunder2: 0.30, neon: 0.26, blow: 0.4, strike: 0.5, typing: 0.4, needleDown: 0.5
};
const levelOf = (name) => LEVEL[name] ?? 0.6;

/** What should be sounding, given everything that has been asked for. */
export function mixOf({ on, allowed, hidden, place, machine, running, rain }) {
  const heard = Boolean(on && allowed && !hidden);
  return {
    heard,
    bed: BEDS[place] || null,
    machine: running ? MACHINES[machine] || null : null,
    rain: rain ? RAIN[place] || "rainWindow" : null,
    thunder: heard && Boolean(rain)
  };
}

/** Earphones going in: 0 is the open room, 1 is nearly nothing left of it. */
export const muffled = (amount) => ({ hz: 18000 * (250 / 18000) ** amount, gain: (1 - amount) ** 1.6 * 0.97 + 0.03 });

/** The way from one amount to another, as curves: with a short dip as the ear seals, or opens. */
export function muffleCurves(from, to, steps = 64) {
  const hz = new Float32Array(steps), gain = new Float32Array(steps), closing = to > from, far = Math.min(1, Math.abs(to - from));
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1), eased = t * t * (3 - 2 * t), at = muffled(from + (to - from) * eased), p = closing ? t : 1 - t;
    hz[i] = at.hz;
    gain[i] = at.gain * (i && i < steps - 1 ? 1 - 0.55 * far * Math.exp(-(((p - 0.28) / 0.08) ** 2)) : 1);
  }
  return { hz, gain };
}

/** How each place answers a sound. size: metres to the walls; seconds until it has died away; dull: how high the echo
    still reaches, in Hz; wet: how loud it is; floor and people soak it up, bare tiles and glass don't. */
export const ECHO = {
  home: { size: 4, seconds: 0.45, dull: 3600, wet: 0.22 }, pub: { size: 7, seconds: 0.85, dull: 3000, wet: 0.30 }, cyberpunk: { size: 14, seconds: 1.9, dull: 5200, wet: 0.34 },
  beach: { size: 9, seconds: 0.25, dull: 2200, wet: 0.05 }, rooftop: { size: 38, seconds: 1.3, dull: 2400, wet: 0.16 }, cabin: { size: 3.4, seconds: 0.38, dull: 2600, wet: 0.22 }, cafe: { size: 8, seconds: 1.05, dull: 5600, wet: 0.26 }
};
/** That answer as a recording of a single clap: a few clear bounces off the walls, then a fading blur, different in each ear. */
export function clapIn({ size, seconds, dull }, rate, random = Math.random) {
  const length = Math.ceil(rate * (seconds + size / 343 + 0.02)), sides = [new Float32Array(length), new Float32Array(length)];
  const start = Math.round((size / 343) * rate), smooth = 1 - Math.exp((-2 * Math.PI * dull) / rate);
  sides.forEach((side, s) => {
    [[1, 0.62], [1.37, 0.48], [1.9, 0.36], [2.3, 0.27], [3.1, 0.18]].forEach(([far, loud], k) => {
      const at = Math.round(start * far * (1 + (s ? 0.07 : -0.05) * (k % 2 ? 1 : -1)));
      if (at < length) side[at] += loud * (k % 2 ? -1 : 1);
    });
    for (let i = start; i < length; i++) {
      const t = (i - start) / rate;
      side[i] += (random() * 2 - 1) * 0.16 * Math.min(1, t / 0.012) * 10 ** ((-3 * t) / seconds);
    }
    let low = 0, energy = 0;
    for (let i = 0; i < length; i++) { low += (side[i] - low) * smooth; side[i] = low; energy += low * low; }
    const even = 1 / Math.sqrt(energy || 1);
    for (let i = 0; i < length; i++) side[i] *= even;
  });
  return sides;
}

/** Seconds until the next thunder: 40 to 120. */
export const thunderIn = (random = Math.random) => 40 + random() * 80;

export function createSounds({
  base = "sounds/", Context = globalThis.AudioContext || globalThis.webkitAudioContext, fetch = (...args) => globalThis.fetch(...args),
  page = globalThis.document, later = setTimeout, cancel = clearTimeout, random = Math.random
} = {}) {
  const wants = { on: true, allowed: true, hidden: Boolean(page?.hidden), place: "home", machine: "turntable", running: false, rain: false };
  let context = null, gate, master, open, echo = null, room = null, wet = null, ears = null, air = null, volume = 0.6, bass = false, stopped = false, resting = 0, storm = 0;
  const seal = [0, 1].map(() => ({ from: 0, to: 0, began: 0, seconds: 0 })); // left, right
  const buffers = new Map(), live = new Set(), channels = {};

  const guard = (action) => { try { return action(); } catch (error) { console.warn("No room sounds:", error); } };

  function load(name) {
    if (!buffers.has(name)) {
      buffers.set(name, (async () => {
        const reply = await fetch(`${base}${name}.mp3`);
        if (!reply.ok) throw new Error(`${name}: ${reply.status}`);
        return context.decodeAudioData(await reply.arrayBuffer());
      })().catch((error) => { buffers.delete(name); console.warn("Sound missing:", error); return null; }));
    }
    return buffers.get(name);
  }

  function ramp(param, value, seconds) {
    const now = context.currentTime, from = param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(from, now);
    param.linearRampToValueAtTime(value, now + seconds);
  }

  /** One thing at a time, going round for ever; a new one fades in over the old. */
  function channel(seconds, inRoom = false) {
    let wanted = null, playing = null;
    return async (name) => {
      if (name === wanted) return;
      wanted = name;
      if (playing) {
        const { source, gain } = playing;
        playing = null;
        ramp(gain.gain, 0, seconds);
        source.stop(context.currentTime + seconds + 0.1);
      }
      if (!name) return;
      const buffer = await load(name);
      if (!buffer) { if (wanted === name) wanted = null; return; } // the next change tries again
      if (wanted !== name || stopped) return;
      guard(() => {
        const source = context.createBufferSource(), gain = context.createGain();
        Object.assign(source, { buffer, loop: true, loopStart: EDGE, loopEnd: Math.min(EDGE + LOOP, buffer.duration) });
        gain.gain.value = 0;
        source.connect(gain).connect(open);
        if (inRoom) gain.connect(echo);
        source.start(0, EDGE + random() * (LOOP - 1));
        ramp(gain.gain, levelOf(name), seconds);
        playing = { source, gain };
      });
    };
  }

  /** The echo of the place we're in. */
  function answer() {
    const spec = ECHO[wants.place] || ECHO.home;
    if (!room || answer.now === spec) return;
    answer.now = spec;
    const sides = clapIn(spec, context.sampleRate, random), clap = context.createBuffer(2, sides[0].length, context.sampleRate);
    sides.forEach((side, i) => clap.getChannelData(i).set(side));
    room.buffer = clap;
    wet.gain.value = spec.wet;
  }

  /** Brings everything into line with what's wanted. */
  function settle() {
    if (!context || stopped) return;
    guard(() => {
      const mix = mixOf(wants);
      cancel(resting);
      answer();
      if (mix.heard) {
        if (context.state !== "running") context.resume().catch(() => {});
        ramp(gate.gain, 1, 0.6);
        channels.bed(mix.bed);
        channels.machine(mix.machine);
        channels.rain(mix.rain);
      } else {
        ramp(gate.gain, 0, SHUT);
        resting = later(() => { // silent now: end the one-shots and let the audio hardware sleep
          if (mixOf(wants).heard) return;
          for (const node of live) guard(() => node.source.stop());
          live.clear();
          context.suspend().catch(() => {});
        }, SHUT * 1000 + 30);
      }
      if (mix.thunder && !storm) storm = later(rumble, thunderIn(random) * 1000);
      if (!mix.thunder && storm) { cancel(storm); storm = 0; }
    });
  }
  function rumble() {
    storm = 0;
    play(THUNDER[Math.floor(random() * THUNDER.length)], { rate: 0.85 + random() * 0.2, gain: 0.5 + random() * 0.5 });
    settle();
  }
  const set = (key, value) => { if (wants[key] !== value) { wants[key] = value; settle(); } };

  /** Plays one sound. Resolves to its length in seconds, or 0 if it wasn't played. */
  async function play(name, { rate = 1, gain = 1 } = {}) {
    if (!context || stopped || !mixOf(wants).heard) return 0;
    const asked = Date.now(), buffer = await load(name);
    // Allowed a moment ago isn't enough, and one that took long to arrive has missed its moment.
    if (!buffer || stopped || !mixOf(wants).heard || (Date.now() - asked > 700 && !THUNDER.includes(name))) return 0;
    return guard(() => {
      if (name === "tuned") for (const node of live) if (node.name === "tune") { ramp(node.gain.gain, 0, 0.09); node.source.stop(context.currentTime + 0.12); }
      const source = context.createBufferSource(), level = context.createGain(), node = { name, source, gain: level };
      source.buffer = buffer;
      source.playbackRate.value = rate;
      level.gain.value = levelOf(name) * gain;
      source.connect(level).connect(NEAR.has(name) ? gate : open);
      if (!NEAR.has(name)) level.connect(echo);
      source.onended = () => live.delete(node);
      live.add(node);
      source.start();
      return buffer.duration / rate;
    }) || 0;
  }

  function onHide() { set("hidden", page.hidden); }

  return {
    names: SHOTS,
    /** Call from a tap or key press: browsers allow no sound before one. */
    unlock() {
      if (stopped) return;
      if (context) { if (mixOf(wants).heard && context.state !== "running") context.resume().catch(() => {}); return; }
      if (!Context) return;
      guard(() => {
        const made = new Context();
        const limit = made.createDynamicsCompressor();
        limit.threshold.value = -6; limit.ratio.value = 12; limit.attack.value = 0.003; limit.release.value = 0.12;
        open = made.createGain();
        open.channelCount = 2; open.channelCountMode = "explicit";
        const apart = made.createChannelSplitter(2), together = made.createChannelMerger(2);
        open.connect(apart);
        // The room answers whatever is done in it. The places' own recordings have their echo already.
        echo = made.createGain(); room = made.createConvolver?.() || null; wet = made.createGain();
        if (room) { room.normalize = false; echo.connect(room).connect(wet).connect(open); }
        gate = made.createGain(); gate.gain.value = 0;
        master = made.createGain(); master.gain.value = volume;
        ears = seal.map(({ to }, side) => { // each ear is closed on its own
          const filter = made.createBiquadFilter(), veil = made.createGain();
          filter.type = "lowpass"; filter.frequency.value = muffled(to).hz; filter.Q.value = 0.5;
          veil.gain.value = muffled(to).gain;
          apart.connect(filter, side);
          filter.connect(veil).connect(together, 0, side);
          return { filter, veil };
        });
        together.connect(gate).connect(master).connect(limit).connect(made.destination);
        context = made;
        channels.bed = channel(CROSS);
        channels.machine = channel(0.5, true);
        channels.rain = channel(2);
        page?.addEventListener?.("visibilitychange", onHide);
        settle();
        later(() => { if (!stopped) SHOTS.forEach(load); }, 2500); // fetched early, so each lands on its moment
      });
    },
    setPlace: (id) => set("place", id),
    setMachine: (name) => set("machine", name),
    setRunning: (on) => set("running", Boolean(on)),
    setRain: (on) => set("rain", Boolean(on)),
    setOn: (on) => set("on", Boolean(on)),
    /** False whenever a Spotify song can be heard: silent within 150 ms, one-shots and all. */
    setAllowed: (on) => set("allowed", Boolean(on)),
    setVolume(level) { volume = Math.min(1, Math.max(0, Number(level) || 0)); if (context) guard(() => ramp(master.gain, volume, 0.05)); },
    play,
    /** How closed the ears are, 0 to 1: both of them, or "left" or "right". */
    setMuffled(amount, seconds = 1.4, which = "both") {
      const to = Math.min(1, Math.max(0, amount)), now = context?.currentTime || 0;
      seal.forEach((was, side) => {
        if (which === (side ? "left" : "right")) return;
        const t = was.seconds ? Math.min(1, (now - was.began) / was.seconds) : 1, from = was.from + (was.to - was.from) * t * t * (3 - 2 * t);
        Object.assign(was, { from, to, began: now, seconds: context ? Math.max(0, seconds) : 0 });
        if (!context) return;
        guard(() => {
          const { hz, gain } = muffleCurves(from, to);
          for (const [param, curve] of [[ears[side].filter.frequency, hz], [ears[side].veil.gain, gain]]) {
            param.cancelScheduledValues(now);
            if (seconds > 0.02) param.setValueCurveAtTime(curve, now, seconds); else param.setValueAtTime(curve.at(-1), now);
          }
        });
      });
    },
    /** What an ear itself feels as it's closed or opened: a small push of pressure, and air rushing out or in. */
    press(which = "both", closing = true) {
      if (!context || stopped || !mixOf(wants).heard) return;
      guard(() => {
        const now = context.currentTime, pan = context.createStereoPanner?.() || context.createGain();
        if (pan.pan) pan.pan.value = which === "left" ? -0.92 : which === "right" ? 0.92 : 0;
        pan.connect(gate);
        const keep = (name, source, gain) => { const node = { name, source, gain }; source.onended = () => live.delete(node); live.add(node); };
        const push = context.createOscillator(), weight = context.createGain();
        push.frequency.setValueAtTime(closing ? 92 : 48, now);
        push.frequency.exponentialRampToValueAtTime(closing ? 38 : 84, now + 0.20);
        weight.gain.setValueAtTime(0.0001, now);
        weight.gain.exponentialRampToValueAtTime(closing ? 0.42 : 0.22, now + 0.022);
        weight.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);
        push.connect(weight).connect(pan);
        keep("press", push, weight);
        push.start(now); push.stop(now + 0.36);
        if (!air) {
          air = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
          const noise = air.getChannelData(0);
          for (let i = 0; i < noise.length; i++) noise[i] = random() * 2 - 1;
        }
        const rush = context.createBufferSource(), band = context.createBiquadFilter(), breath = context.createGain(), long = closing ? 0.75 : 0.95;
        rush.buffer = air;
        band.type = "lowpass"; band.Q.value = 0.9;
        band.frequency.setValueAtTime(closing ? 5200 : 160, now);
        band.frequency.exponentialRampToValueAtTime(closing ? 130 : 6500, now + long);
        breath.gain.setValueAtTime(0.0001, now);
        breath.gain.exponentialRampToValueAtTime(0.085, now + long * 0.22);
        breath.gain.exponentialRampToValueAtTime(0.0001, now + long);
        rush.connect(band).connect(breath).connect(pan);
        keep("rush", rush, breath);
        rush.start(now, random()); rush.stop(now + long + 0.02);
      });
    },
    setBass(on) { bass = Boolean(on); },
    /** A deep kick drum, this many milliseconds from now. */
    thump(ms = 0) {
      if (!bass || !context || stopped || !mixOf(wants).heard) return;
      guard(() => {
        const at = context.currentTime + Math.max(0, ms) / 1000, source = context.createOscillator(), level = context.createGain();
        const node = { name: "thump", source, gain: level };
        source.frequency.setValueAtTime(150, at);
        source.frequency.exponentialRampToValueAtTime(46, at + 0.09);
        level.gain.setValueAtTime(0.0001, at);
        level.gain.exponentialRampToValueAtTime(0.7, at + 0.004);
        level.gain.exponentialRampToValueAtTime(0.0001, at + 0.34);
        source.connect(level).connect(open);
        level.connect(echo);
        source.onended = () => live.delete(node);
        live.add(node);
        source.start(at);
        source.stop(at + 0.36);
      });
    },
    stop() {
      stopped = true;
      cancel(resting); cancel(storm);
      page?.removeEventListener?.("visibilitychange", onHide);
      context?.close?.().catch?.(() => {});
    }
  };
}
