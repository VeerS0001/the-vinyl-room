import test from "node:test";
import assert from "node:assert/strict";
import { tapTempo, beatPhase, pulse, drawnBars, createOnset, BARS } from "../public/beat.js";

test("tapping finds the speed, even with an unsteady hand", () => {
  assert.equal(tapTempo([0, 500, 1000]), null);
  const taps = [0, 510, 990, 1505, 1995, 2500];
  const { bpm, beatAt } = tapTempo(taps);
  assert.equal(bpm, 120);
  assert.ok(Math.abs(beatAt - 2500) < 15);
  assert.equal(tapTempo([0, 300, 600, 9000, 9600, 10200, 10800]).bpm, 100, "a pause starts again");
});

test("the pulse lands on the beat and dies away", () => {
  const tempo = { bpm: 120, beatAt: 1000 };
  assert.deepEqual(beatPhase(1250, tempo), { count: 0, phase: 0.5 });
  assert.equal(pulse(1000, tempo), 1);
  assert.ok(pulse(1450, tempo) < 0.05);
  assert.ok(pulse(1500, tempo) < 1 && pulse(1500, tempo) > 0.6);
});

test("the graph stays in bounds", () => {
  for (let t = 0; t < 4000; t += 37) for (const v of drawnBars(t, { bpm: 97, beatAt: 0 })) assert.ok(v >= 0 && v <= 1);
  assert.equal(drawnBars(0, { bpm: 0 }).length, BARS);
});

test("knocks are heard once each, and a steady hum isn't one", () => {
  const hear = createOnset();
  let knocks = 0;
  for (let t = 0; t < 6000; t += 16) if (hear(0.2 + 0.7 * Math.exp(-(t % 500) / 60), t)) knocks++;
  assert.ok(knocks >= 10 && knocks <= 12, `${knocks}`);
  const hum = createOnset();
  let wrong = 0;
  for (let t = 0; t < 3000; t += 16) if (hum(0.6, t)) wrong++;
  assert.equal(wrong, 0);
});
