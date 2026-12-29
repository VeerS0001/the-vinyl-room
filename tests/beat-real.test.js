import test from "node:test";
import assert from "node:assert/strict";
import { beatIn, beatPhase, breathing, createReader } from "../public/beat.js";
import { lofiAt, lofiTempo, LOFI_STEPS } from "../public/lofi.js";
import { bestBeat } from "../public/facts.js";
import { stepsBetween } from "../public/rock.js";

const beats = [0.5, 1, 1.5, 2, 2.6, 3.2, 3.8];
test("a song's own beats are followed, even when they speed up or slow down", () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
  for (const [seconds, count, phase] of [[0.5, 0, 0], [1.25, 1, 0.5], [2.3, 3, 0.5], [3.2, 5, 0]]) {
    const at = beatPhase(9e6, beatIn(beats, seconds, 9e6));
    near(at.count + at.phase, count + phase);
  }
  assert.equal(beatIn(beats, 0.1, 0), null, "no beat before the first");
  assert.equal(beatIn(beats, 60, 0), null);
  assert.equal(beatIn(null, 1, 0), null);
});
test("a measured beat is only placed exactly when it's the same take", () => {
  const take = (length) => ({ rhythm: { bpm: 120, beats_position: Array.from({ length: 20 }, (_, i) => i / 2) }, metadata: { audio_properties: { length } } });
  assert.equal(bestBeat([take(240), take(200)], 200400).beats.length, 20);
  assert.equal(bestBeat([take(240)], 200000).beats, null);
  assert.equal(bestBeat([undefined, null], 200000), null);
});
test("silence is silent, and an unknown beat only breathes", () => {
  const { read } = createReader({ frequencyBinCount: 1024, getByteFrequencyData: (bins) => bins.fill(0) }, 48000), quiet = read(100);
  assert.ok(quiet.quiet && quiet.pulse === 0 && quiet.bars.every((b) => b === 0));
  assert.ok(breathing(5000).every((b) => b > 0 && b < 0.2));
});
test("the lofi beat goes round in four slow bars", () => {
  const each = 60000 / lofiTempo().bpm / 4, steps = stepsBetween(0, each * LOFI_STEPS, lofiTempo(), LOFI_STEPS).map(({ step }) => step);
  assert.deepEqual(steps, Array.from({ length: LOFI_STEPS }, (_, i) => i));
  assert.equal(steps.filter((s) => lofiAt(s).chord).length, 8);
  assert.ok(steps.every((s) => lofiAt(s).late === (s % 2 ? 0.3 : 0)));
});
