import test from "node:test";
import assert from "node:assert/strict";
import { createCord } from "../public/cord.js";

const p = (x, y, z) => ({ x, y, z, set(a, b, c) { Object.assign(this, { x: a, y: b, z: c }); return this; } });
const all = (cord) => Array.from({ length: cord.count }, (_, i) => cord.point(i, p()));

test("a plugged-in cord droops to the table, stays whole and comes to rest", () => {
  const cord = createCord(), from = p(2, 0.4, 1), to = p(5, 4, 8);
  cord.lay([from, to], 9.6);
  cord.pin(0, from); cord.pin(1, p(2, 0.4, 1.2)); cord.pin(-1, to);
  cord.rest(3000);
  const points = all(cord);
  assert.ok(points.every((q) => Number.isFinite(q.x) && q.y >= 0.0159), "never through the table");
  assert.ok(points.filter((q) => q.y < 0.03).length > 4, "some of it lies down");
  const length = points.slice(1).reduce((sum, q, i) => sum + Math.hypot(q.x - points[i].x, q.y - points[i].y, q.z - points[i].z), 0);
  assert.ok(Math.abs(length - 9.6) < 0.4, `${length}`);
  assert.equal(cord.move(0.016), false, "asleep");
});
test("it wakes when an end is moved, and follows", () => {
  const cord = createCord({ length: 4 });
  cord.lay([p(0, 4, 0), p(0, 0, 0)]); cord.pin(0, p(0, 4, 0)); cord.rest(2000);
  for (let i = 1; i <= 60; i++) { cord.pin(0, p(i * 0.05, 4, 0)); assert.equal(cord.move(1 / 60), true); }
  assert.ok(cord.point(-1, p()).x > 0.5);
});
