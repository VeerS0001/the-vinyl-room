import test from "node:test";
import assert from "node:assert/strict";
import { homography, pickLayout, placeView, armTarget, stepTowards, project } from "../public/room-math.js";

const apply = (m, [x, y]) => {
  const w = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w];
};
const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${a} is not ${b}`));

test("homography maps a tilted sleeve's corners to the artwork's corners", () => {
  const corners = [[0.10, 0.20], [0.42, 0.24], [0.40, 0.71], [0.08, 0.66]];
  const m = homography(corners);
  near(apply(m, corners[0]), [0, 0]);
  near(apply(m, corners[1]), [1, 0]);
  near(apply(m, corners[2]), [1, 1]);
  near(apply(m, corners[3]), [0, 1]);
});

test("phones get the tall photograph, other screens the wide one", () => {
  assert.equal(pickLayout(390, 844), "tall");
  assert.equal(pickLayout(1024, 768), "wide");
});

test("the view keeps the sleeve and record on screen at common sizes", () => {
  const wide = { size: [2560, 1440], sleeve: [[0.14, 0.3], [0.36, 0.3], [0.36, 0.68], [0.14, 0.68]], record: [[0.4, 0.5], [0.62, 0.5], [0.64, 0.66], [0.38, 0.66]] };
  for (const [w, h] of [[1920, 1080], [1440, 900], [1024, 768], [2560, 1080]]) {
    const v = placeView(w, h, wide);
    assert.ok(v.x >= 0 && v.y >= 0 && v.x + v.w <= 1 + 1e-9 && v.y + v.h <= 1 + 1e-9);
    assert.ok(v.x <= 0.14 && v.x + v.w >= 0.64, `${w}x${h} cuts off the sleeve or record`);
    assert.ok(v.y <= 0.3 && v.y + v.h >= 0.68, `${w}x${h} cuts off the top or bottom`);
  }
});

test("the needle rests off the record, then follows the song", () => {
  const arm = { swing: 20, drop: 4, track: 20 };
  assert.equal(armTarget(arm, false, 0.5), 0);
  assert.equal(armTarget(arm, true, 0), 23);
  assert.equal(armTarget(arm, true, 0.5), 33);
  assert.equal(armTarget(arm, true, 1), 43);
});

test("stepTowards never overshoots", () => {
  assert.equal(stepTowards(0, 10, 3), 3);
  assert.equal(stepTowards(9, 10, 3), 10);
  assert.equal(stepTowards(5, 2, 2), 3);
});

test("the live camera matches the one that took the photographs", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const layout of ["wide", "tall"]) {
    const geometry = JSON.parse(await readFile(new URL(`../public/room/${layout}.json`, import.meta.url)));
    const { spindle: [x, y, z], recordRadius: r } = geometry.space;
    const corners = [[-r, r], [r, r], [r, -r], [-r, -r]].map(([dx, dy]) => project(geometry, [x + dx, y + dy, z + 0.0004]));
    corners.forEach((corner, i) => corner.forEach((v, k) => assert.ok(Math.abs(v - geometry.record[i][k]) < 0.0005, `${layout} corner ${i}: ${corner} is not ${geometry.record[i]}`)));
  }
});
