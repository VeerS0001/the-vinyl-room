import test from "node:test";
import assert from "node:assert/strict";
import { stepsBetween, rockTempo, partsAt } from "../public/rock.js";

test("steps follow the tapped beat and none is missed or played twice", () => {
  const tempo = { bpm: 120, beatAt: 1000 }, first = stepsBetween(1000, 1300, tempo), next = stepsBetween(1300, 1600, tempo);
  assert.deepEqual(first, [{ step: 0, at: 1000 }, { step: 1, at: 1125 }, { step: 2, at: 1250 }]);
  assert.equal(next[0].step, 3);
  assert.equal(stepsBetween(800, 1000, tempo)[0].step, 31);
});
test("any tempo becomes one a rock band would play", () => {
  assert.equal(rockTempo({ bpm: 0, beatAt: 0 }).bpm, 112);
  assert.equal(rockTempo({ bpm: 60, beatAt: 5 }).bpm, 120);
  assert.equal(rockTempo({ bpm: 200 }).bpm, 100);
});
test("every step has something sensible to play", () => {
  const all = Array.from({ length: 32 }, (_, i) => partsAt(i));
  assert.ok(all.every(({ note }) => note === null || (note >= 0 && note < 12)));
  assert.ok(all[0].drums.includes("kick") && all[4].drums.includes("snare") && all[20].drums.includes("snare"));
});
