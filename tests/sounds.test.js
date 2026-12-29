import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createSounds, mixOf, muffled, muffleCurves, thunderIn, SHOTS, ECHO, clapIn } from "../public/sounds.js";

const wants = { on: true, allowed: true, hidden: false, place: "beach", machine: "radio", running: true, rain: false };

test("each place, player and shower has its own sound, and the file is there", () => {
  assert.deepEqual(mixOf(wants), { heard: true, bed: "beach", machine: "radio", rain: null, thunder: false });
  assert.equal(mixOf({ ...wants, running: false }).machine, null);
  assert.equal(mixOf({ ...wants, rain: true }).rain, "rainDeck");
  assert.equal(mixOf({ ...wants, place: "home", rain: true }).rain, "rainWindow");
  const files = [...SHOTS, "thunder1", "thunder2"];
  for (const place of ["home", "pub", "cyberpunk", "beach", "rooftop", "cabin", "cafe"]) for (const machine of ["turntable", "radio", "laptop", "stereo"]) {
    const mix = mixOf({ ...wants, place, machine, rain: true });
    files.push(mix.bed, mix.machine, mix.rain);
  }
  for (const name of files) assert.ok(existsSync(new URL(`../public/sounds/${name}.mp3`, import.meta.url)), name);
});

test("nothing is heard with a song on, switched off, or out of sight", () => {
  for (const change of [{ allowed: false }, { on: false }, { hidden: true }]) {
    const mix = mixOf({ ...wants, rain: true, ...change });
    assert.equal(mix.heard, false);
    assert.equal(mix.thunder, false);
  }
});

test("earphones close the room down to almost nothing, and open it again", () => {
  assert.equal(muffled(0).hz, 18000);
  assert.ok(Math.abs(muffled(1).hz - 250) < 0.01 && muffled(1).gain < 0.05);
  const shut = muffleCurves(0, 1), open = muffleCurves(1, 0);
  assert.ok(Math.abs(shut.gain[0] - 1) < 1e-6 && shut.gain.at(-1) < 0.05);
  assert.ok(shut.gain[18] < shut.gain[27], "a dip as the ear seals");
  assert.ok(Math.abs(open.gain.at(-1) - 1) < 1e-6 && open.hz.at(-1) > 17999);
  assert.ok(muffleCurves(1, 1).gain.every((g) => Number.isFinite(g)));
  assert.deepEqual([thunderIn(() => 0), thunderIn(() => 1)], [40, 120]);
});

/** An AudioContext that only writes down what happens to it. */
function fakes() {
  const started = [], timers = [];
  const param = (value) => ({
    value,
    cancelScheduledValues() {}, setValueAtTime(v) { this.value = v; }, exponentialRampToValueAtTime(v) { this.value = v; }, setValueCurveAtTime(c) { this.value = c.at(-1); },
    linearRampToValueAtTime(v, at) { this.value = v; this.at = at; }
  });
  const node = (extra = {}) => ({ connect(next) { this.to = next; return next; }, ...extra });
  class Context {
    constructor() { Context.last = this; this.state = "running"; this.currentTime = 0; this.destination = node(); this.gains = []; this.sampleRate = 48000; }
    createGain() { const g = node({ gain: param(1) }); this.gains.push(g); return g; }
    createBiquadFilter() { const f = node({ frequency: param(0), Q: param(0), gain: param(0) }); (this.filters ||= []).push(f); return f; }
    createChannelSplitter() { return node(); }
    createChannelMerger() { return node(); }
    createStereoPanner() { return node({ pan: param(0) }); }
    createBuffer(_, length, rate) { const data = new Float32Array(8); return { duration: length / rate, name: "air", getChannelData: () => data }; }
    createDynamicsCompressor() { return node({ threshold: param(0), ratio: param(0), attack: param(0), release: param(0) }); }
    createBufferSource() { return node({ playbackRate: param(1), start() { started.push(this); }, stop(at) { this.ended = at ?? "now"; } }); }
    createWaveShaper() { return node(); }
    createOscillator() { return node({ frequency: param(0), detune: param(0), start() { started.push(this); }, stop(at) { this.ended = at; } }); }
    async decodeAudioData(data) { return { duration: 24.5, name: data }; }
    async suspend() { this.state = "suspended"; }
    async resume() { this.state = "running"; }
    async close() { this.state = "closed"; }
  }
  const later = (run, ms) => { const timer = { run, ms }; timers.push(timer); return timer; };
  const cancel = (timer) => { const i = timers.indexOf(timer); if (i >= 0) timers.splice(i, 1); };
  const fetch = async (path) => ({ ok: true, arrayBuffer: async () => path });
  return { Context, started, timers, options: { Context, later, cancel, fetch, page: null, random: () => 0.5 } };
}
const beat = { now: () => 0, tempo: () => ({ bpm: 120, beatAt: 100 }) };
const settle = () => new Promise((done) => setTimeout(done, 5));
const names = (list) => list.map((s) => s.buffer?.name ?? "tone");

test("silent before the first tap, then the place and the player are heard", async () => {
  const { Context, started, options } = fakes(), sounds = createSounds(options);
  assert.equal(await sounds.play("knob"), 0);
  sounds.setPlace("cafe");
  sounds.setMachine("stereo");
  sounds.setRunning(true);
  assert.equal(Context.last, undefined);
  sounds.unlock();
  await settle();
  assert.deepEqual(names(started), ["sounds/cafe.mp3", "sounds/tape.mp3"]);
  assert.ok(started.every((s) => s.loop && s.loopEnd - s.loopStart === 24));
  sounds.setPlace("beach");
  await settle();
  assert.equal(started[0].ended, 1.6);
  assert.equal(started.at(-1).buffer.name, "sounds/beach.mp3");
});

test("a song shuts everything out within 150 ms, one-shots, the disco's band and thunder too", async () => {
  const { Context, started, timers, options } = fakes(), sounds = createSounds(options);
  sounds.unlock();
  sounds.setRain(true);
  await settle();
  assert.ok(timers.some((t) => t.ms === 80000), "thunder is on its way");
  assert.ok(await sounds.play("strike") > 0);
  const strike = started.at(-1);
  sounds.setBand("rock", beat);
  await settle();
  assert.ok(sounds.banding && names(started).includes("tone"));
  const count = started.length;
  const slow = sounds.play("tune"); // still being fetched when the song starts
  sounds.setAllowed(false);
  const gate = Context.last.gains[3].gain;
  assert.equal(gate.value, 0);
  assert.ok(gate.at <= 0.15);
  assert.equal(await slow, 0);
  assert.equal(await sounds.play("knob"), 0);
  timers.filter((t) => t.ms === 60).forEach((t) => t.run());
  await settle();
  assert.equal(sounds.banding, false);
  assert.equal(started.length, count);
  assert.ok(!timers.some((t) => t.ms === 80000));
  timers.find((t) => t.ms <= 150).run();
  assert.equal(strike.ended, "now");
  assert.equal(Context.last.state, "suspended");
  sounds.setAllowed(true);
  assert.equal(gate.value, 1);
  assert.equal(Context.last.state, "running");
});

test("the band waits for the disco, and a missing file or browser never throws", async () => {
  const { started, options } = fakes(), sounds = createSounds({ ...options, fetch: async () => ({ ok: false, status: 404 }) });
  const warn = console.warn;
  console.warn = () => {};
  sounds.unlock();
  assert.equal(await sounds.play("knob"), 0);
  assert.equal(started.length, 0);
  sounds.setBand("rock", beat);
  assert.ok(started.length && names(started).every((name) => name === "tone")); // the guitar needs no file
  sounds.setBand(null);
  assert.equal(sounds.banding, false);
  const none = createSounds({ Context: undefined, page: null });
  none.unlock(); none.setMuffled(1); none.setRain(true); none.setVolume(0.4); none.setBand("rock", beat); none.stop();
  console.warn = warn;
});

test("each ear closes on its own, and pressing one is never heard with a Spotify song", async () => {
  const { Context, started, options } = fakes(), sounds = createSounds(options);
  sounds.unlock();
  await settle();
  const [left, right] = Context.last.filters;
  sounds.setMuffled(0.8, 0.9, "left");
  assert.ok(left.frequency.value < 800 && right.frequency.value > 17000, "only the left");
  sounds.setMuffled(1, 1);
  assert.ok(left.frequency.value < 260 && right.frequency.value < 260, "both");
  const before = started.length;
  sounds.press("left", true);
  assert.equal(started.length, before + 2);
  sounds.setAllowed(false);
  sounds.press("right", true);
  assert.equal(started.length, before + 2, "not over a song");
});

test("every place answers a clap its own way, and always fades out", () => {
  for (const [place, spec] of Object.entries(ECHO)) {
    const [left, right] = clapIn(spec, 24000), power = (a) => a.reduce((sum, v) => sum + v * v, 0), n = left.length;
    assert.ok(Math.abs(power(left) - 1) < 1e-3 && Math.abs(power(right) - 1) < 1e-3, place);
    assert.ok(power(left.slice(Math.floor(n * 0.85))) < 0.01, `${place} dies away`);
    assert.notDeepEqual(left.slice(0, 4000), right.slice(0, 4000));
  }
  assert.ok(ECHO.cabin.seconds < ECHO.pub.seconds && ECHO.beach.wet < 0.1);
});
