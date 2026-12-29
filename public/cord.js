// A cord with weight: it hangs, swings, drags over the table and comes to rest there.
// Points held to their neighbours' distance, moved by where they were a moment ago (Verlet).

const STEP = 1 / 120, GRAVITY = 70, ROUNDS = 16;

/** count points over that length. floor: how high the table is. Everything in decimetres. */
export function createCord({ count = 44, length = 6, floor = 0.016 } = {}) {
  const at = new Float64Array(count * 3), was = new Float64Array(count * 3), pinned = new Map();
  let gap = length / (count - 1), spare = 0, still = 0;

  function hold() { for (const [i, p] of pinned) { at[i * 3] = p.x; at[i * 3 + 1] = p.y; at[i * 3 + 2] = p.z; } }
  /** Two points at most (or, to keep it from kinking, at least) that far apart. */
  function link(a, b, far, give, only) {
    const i = a * 3, j = b * 3, x = at[j] - at[i], y = at[j + 1] - at[i + 1], z = at[j + 2] - at[i + 2], d = Math.hypot(x, y, z) || 1e-6;
    if (only && d > far) return;
    const fixA = pinned.has(a), fixB = pinned.has(b);
    if (fixA && fixB) return;
    const off = ((d - far) / d) * give, forA = fixA ? 0 : fixB ? 1 : 0.5, forB = fixB ? 0 : fixA ? 1 : 0.5;
    at[i] += x * off * forA; at[i + 1] += y * off * forA; at[i + 2] += z * off * forA;
    at[j] -= x * off * forB; at[j + 1] -= y * off * forB; at[j + 2] -= z * off * forB;
  }
  function step() {
    let moved = 0;
    for (let i = 0; i < count; i++) {
      if (pinned.has(i)) continue;
      const k = i * 3, lying = at[k + 1] <= floor + 0.002, keep = lying ? 0.72 : 0.985; // the table holds it back
      for (let c = 0; c < 3; c++) {
        const speed = (at[k + c] - was[k + c]) * keep;
        was[k + c] = at[k + c];
        at[k + c] += speed - (c === 1 ? GRAVITY * STEP * STEP : 0);
      }
    }
    for (let n = 0; n < ROUNDS; n++) {
      for (let i = 0; i < count - 1; i++) link(i, i + 1, gap, 1);
      for (let i = 0; i < count - 2; i++) link(i, i + 2, gap * 1.93, 0.35, true);
      for (let i = 0; i < count - 4; i++) link(i, i + 4, gap * 3.72, 0.3, true);
      for (let i = 0; i < count - 8; i++) link(i, i + 8, gap * 6.6, 0.1, true);
      for (let i = 0; i < count; i++) if (at[i * 3 + 1] < floor && !pinned.has(i)) at[i * 3 + 1] = floor;
      hold();
    }
    for (let i = 0; i < count * 3; i++) if (!pinned.has((i / 3) | 0)) moved = Math.max(moved, Math.abs(at[i] - was[i]));
    still = moved < 0.0006 ? still + 1 : 0;
  }

  return {
    count,
    /** Lays it through these places, before gravity has a say. */
    lay(points, far) {
      if (far) gap = far / (count - 1);
      for (let i = 0; i < count; i++) {
        const t = (i / (count - 1)) * (points.length - 1), a = Math.min(points.length - 2, Math.floor(t)), f = t - a, p = points[a], q = points[a + 1];
        at.set([p.x + (q.x - p.x) * f, Math.max(floor, p.y + (q.y - p.y) * f), p.z + (q.z - p.z) * f], i * 3);
      }
      was.set(at); still = 0;
    },
    /** Holds point i there; null lets it go. */
    pin(i, p) {
      const k = i < 0 ? count + i : i, had = pinned.get(k);
      if (!p) { pinned.delete(k); still = 0; return; }
      if (!had || Math.abs(had.x - p.x) + Math.abs(had.y - p.y) + Math.abs(had.z - p.z) > 1e-5) still = 0;
      pinned.set(k, { x: p.x, y: p.y, z: p.z });
    },
    /** Time passes. True while it still moves. */
    move(seconds) {
      if (still > 30) return false;
      for (spare = Math.min(0.05, spare + seconds); spare >= STEP; spare -= STEP) step();
      return true;
    },
    /** As it lies once it has come to rest. */
    rest(steps = 420) { for (let i = 0; i < steps && still <= 30; i++) step(); },
    point(i, into) { const k = (i < 0 ? count + i : i) * 3; return into.set(at[k], at[k + 1], at[k + 2]); }
  };
}
