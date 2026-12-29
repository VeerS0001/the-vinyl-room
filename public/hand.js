// A right hand in a knitted sleeve. The skin is sculpted once at load from rounded
// bones melted together (a distance field turned into a mesh), then skinned to a
// skeleton so the fingers really bend.
//
// Local space: fingers point to -z, back of the hand faces +y, forearm runs to +z.
import * as THREE from "three";
import { dressSkin } from "./skin.js";
import { cloth } from "./paint.js";

// name, parent, start, end, radius at start, radius at end
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const FINGERS = {
  index: { at: V(-0.3, 0.02, -0.02), dir: -0.09, len: [0.45, 0.28, 0.21], r: [0.102, 0.087, 0.078, 0.064] },
  middle: { at: V(-0.09, 0.05, -0.07), dir: -0.02, len: [0.5, 0.33, 0.22], r: [0.105, 0.09, 0.08, 0.066] },
  ring: { at: V(0.12, 0.03, -0.03), dir: 0.05, len: [0.46, 0.31, 0.21], r: [0.1, 0.085, 0.076, 0.062] },
  pinky: { at: V(0.31, -0.02, 0.08), dir: 0.14, len: [0.36, 0.21, 0.18], r: [0.087, 0.073, 0.065, 0.053] },
};
const THUMB = { points: [V(-0.24, -0.08, 0.74), V(-0.5, -0.13, 0.38), V(-0.62, -0.15, 0.08), V(-0.66, -0.15, -0.15)], r: [0.17, 0.132, 0.108, 0.08] };

const VEINS = [
  [V(0.03, 0.135, 0.66), V(0.13, 0.142, 0.42)], [V(0.13, 0.142, 0.42), V(0.215, 0.118, 0.2)], [V(0.13, 0.142, 0.42), V(0.03, 0.152, 0.2)],
  [V(0.03, 0.135, 0.66), V(-0.1, 0.142, 0.46)], [V(-0.1, 0.142, 0.46), V(-0.195, 0.132, 0.2)], [V(0.03, 0.135, 0.66), V(0.06, 0.135, 0.95)],
];

/** What lies just under the skin: each a tapering rod, given as [from, to, radius, radius]. */
function skeleton() {
  const bones = [{ name: "palm", parent: -1, head: V(0, 0, 0.9), caps: [], relief: [] }];
  const { caps: palm, relief } = bones[0];
  for (const f of Object.values(FINGERS)) palm.push([V(f.at.x * 0.6, -0.035, 0.84), f.at, 0.145, f.r[0] * 1.12]);
  // The wrist is wider than it is deep
  palm.push([V(-0.075, -0.02, 0.82), V(-0.075, -0.01, 1.8), 0.15, 0.17], [V(0.085, -0.02, 0.82), V(0.095, -0.01, 1.8), 0.145, 0.17]);
  palm.push([V(-0.3, -0.13, 0.62), V(-0.3, -0.11, 0.34), 0.135, 0.09]); // the ball of the thumb
  palm.push([V(0.23, -0.115, 0.74), V(0.3, -0.09, 0.3), 0.125, 0.1]); // the heel of the hand
  for (const f of Object.values(FINGERS)) {
    relief.push([V(f.at.x, f.at.y + f.r[0] * 0.5, f.at.z + 0.025), V(f.at.x, f.at.y + f.r[0] * 0.42, f.at.z + 0.055), f.r[0] * 0.66, f.r[0] * 0.5, 0.075]); // knuckle
    relief.push([V(f.at.x * 0.97, f.at.y + f.r[0] * 0.98, f.at.z + 0.09), V(f.at.x * 0.45, 0.098, 0.74), 0.021, 0.013, 0.05]); // tendon
  }
  relief.push([V(0.2, 0.075, 1.04), V(0.2, 0.07, 1.1), 0.075, 0.06, 0.09]); // the bone at the wrist
  for (const [from, to] of VEINS) relief.push([from, to, 0.0085, 0.007, 0.035]);

  const chain = (name, pts, r) => {
    let parent = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      bones.push({ name: name + i, parent, head: pts[i], tail: pts[i + 1], caps: [[pts[i], pts[i + 1], r[i], r[i + 1]]] });
      parent = bones.length - 1;
    }
  };
  for (const [name, f] of Object.entries(FINGERS)) {
    const pts = [f.at.clone()];
    for (const l of f.len) pts.push(pts.at(-1).clone().add(V(Math.sin(f.dir) * l, 0, -Math.cos(f.dir) * l)));
    chain(name, pts, f.r);
  }
  chain("thumb", THUMB.points, THUMB.r);
  for (const bone of bones.slice(1)) {
    const [[from, to, r0, r1]] = bone.caps, end = bone.name.endsWith("2"), along = to.clone().sub(from);
    const lerp = (t) => from.clone().addScaledVector(along, t);
    bone.caps = [[from, lerp(0.5), r0, (r0 + r1) * 0.468], [lerp(0.5), to, (r0 + r1) * 0.468, r1]]; // slimmer between the joints
    if (end) bone.caps.push([lerp(0.62).add(V(0, -r1 * 0.34, 0)), lerp(0.94).add(V(0, -r1 * 0.2, 0)), r1 * 0.86, r1 * 0.74]); // the pad of the fingertip
    if (!bone.name.endsWith("0")) bone.caps.push([from.clone().add(V(0, r0 * 0.14, 0)), lerp(0.06).add(V(0, r0 * 0.12, 0)), r0 * 0.94, r0 * 0.9]); // the joint
  }
  return bones;
}

function capsule(p, [a, b, ra, rb]) {
  const bx = b.x - a.x, by = b.y - a.y, bz = b.z - a.z;
  const px = p.x - a.x, py = p.y - a.y, pz = p.z - a.z;
  const t = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)));
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
}
const melt = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

/** Distance to the skin. Fingers melt into the palm but never into each other. */
function field(bones) {
  const { caps: palm, relief } = bones[0];
  const chains = [];
  for (const b of bones.slice(1)) (b.parent === 0 ? chains[chains.push([]) - 1] : chains.at(-1)).push(...b.caps);
  return (p) => {
    let body = Infinity;
    for (const c of palm) body = melt(body, capsule(p, c), 0.13);
    if (body < 0.2) for (const c of relief) body = melt(body, capsule(p, c), c[4]);
    let out = body;
    chains.forEach((caps, i) => {
      let d = Infinity;
      for (const c of caps) d = melt(d, capsule(p, c), 0.04);
      out = Math.min(out, melt(body, d, i === 4 ? 0.2 : 0.085));
    });
    return out;
  };
}

/** Surface nets: one vertex per crossed cell, one quad per crossed edge. */
function polygonize(sdf, min, max, step) {
  const n = [0, 1, 2].map((i) => Math.ceil((max.getComponent(i) - min.getComponent(i)) / step) + 1);
  const at = (x, y, z) => x + n[0] * (y + n[1] * z);
  const d = new Float32Array(n[0] * n[1] * n[2]);
  const p = new THREE.Vector3();
  for (let z = 0; z < n[2]; z++) for (let y = 0; y < n[1]; y++) for (let x = 0; x < n[0]; x++) {
    d[at(x, y, z)] = sdf(p.set(min.x + x * step, min.y + y * step, min.z + z * step));
  }
  const cell = new Int32Array(d.length).fill(-1);
  const pos = [], idx = [];
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1, (i >> 1) & 1, i >> 2]);
  const edges = [];
  for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) if (!(a & bit)) edges.push([a, a | bit]);

  for (let z = 0; z < n[2] - 1; z++) for (let y = 0; y < n[1] - 1; y++) for (let x = 0; x < n[0] - 1; x++) {
    const v = corners.map(([i, j, k]) => d[at(x + i, y + j, z + k)]);
    let sx = 0, sy = 0, sz = 0, count = 0;
    for (const [a, b] of edges) {
      if (v[a] < 0 === v[b] < 0) continue;
      const t = v[a] / (v[a] - v[b]);
      sx += corners[a][0] + (corners[b][0] - corners[a][0]) * t;
      sy += corners[a][1] + (corners[b][1] - corners[a][1]) * t;
      sz += corners[a][2] + (corners[b][2] - corners[a][2]) * t;
      count++;
    }
    if (!count) continue;
    cell[at(x, y, z)] = pos.length / 3;
    pos.push(min.x + (x + sx / count) * step, min.y + (y + sy / count) * step, min.z + (z + sz / count) * step);
  }
  const quad = (a, b, c, e, flip) => (flip ? idx.push(a, c, b, a, e, c) : idx.push(a, b, c, a, c, e));
  for (let z = 1; z < n[2] - 1; z++) for (let y = 1; y < n[1] - 1; y++) for (let x = 1; x < n[0] - 1; x++) {
    const here = d[at(x, y, z)] < 0;
    if (here !== d[at(x + 1, y, z)] < 0) quad(cell[at(x, y - 1, z - 1)], cell[at(x, y, z - 1)], cell[at(x, y, z)], cell[at(x, y - 1, z)], !here);
    if (here !== d[at(x, y + 1, z)] < 0) quad(cell[at(x - 1, y, z - 1)], cell[at(x - 1, y, z)], cell[at(x, y, z)], cell[at(x, y, z - 1)], !here);
    if (here !== d[at(x, y, z + 1)] < 0) quad(cell[at(x - 1, y - 1, z)], cell[at(x, y - 1, z)], cell[at(x, y, z)], cell[at(x - 1, y, z)], !here);
  }
  return { pos, idx };
}

export function createHand() {
  const rig = skeleton();
  const sdf = field(rig);
  const { pos, idx } = polygonize(sdf, V(-0.85, -0.36, -1.24), V(0.54, 0.28, 1.34), 0.022);

  const count = pos.length / 3;
  const normals = new Float32Array(pos.length);
  const colors = new Float32Array(pos.length);
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const p = new THREE.Vector3(), q = new THREE.Vector3(), normal = new THREE.Vector3();
  const base = new THREE.Color("#a57557"), warm = new THREE.Color("#a05c49"), pale = new THREE.Color("#b98363"), blue = new THREE.Color("#7f6a5a"), tone = new THREE.Color();
  const joints = rig.slice(1).filter((b) => /[12]$/.test(b.name)).map((b) => b.head);
  const tips = rig.filter((b) => b.name.endsWith("2")).map((b) => b.tail);

  for (let i = 0; i < count; i++) {
    p.fromArray(pos, i * 3);
    const e = 0.012;
    normal.set(
      sdf(q.copy(p).setX(p.x + e)) - sdf(q.copy(p).setX(p.x - e)),
      sdf(q.copy(p).setY(p.y + e)) - sdf(q.copy(p).setY(p.y - e)),
      sdf(q.copy(p).setZ(p.z + e)) - sdf(q.copy(p).setZ(p.z - e)),
    ).normalize().toArray(normals, i * 3);

    // Knuckles, fingertips and the palm side are a little redder.
    let red = Math.max(0, -normal.y) * 0.35;
    for (const j of joints) red += 0.3 * Math.exp(-(p.distanceToSquared(j)) / 0.012);
    for (const t of tips) red += 0.4 * Math.exp(-(p.distanceToSquared(t)) / 0.02);
    const vein = Math.min(...VEINS.map(([from, to]) => capsule(p, [from, to, 0, 0])));
    tone.copy(base).lerp(pale, Math.max(0, -normal.y) * 0.7).lerp(warm, Math.min(0.75, red))
      .lerp(blue, normal.y > 0.3 ? 0.34 * Math.exp(-((vein / 0.026) ** 2)) : 0).toArray(colors, i * 3);

    const near = rig
      .map((b, k) => [k, Math.min(...b.caps.map((c) => capsule(p, c)))])
      .sort((a, b) => a[1] - b[1]);
    // A finger may share skin with the palm and its own joints, never with its neighbour.
    const family = (k) => rig[k].name.replace(/\d$/, "");
    const lead = near.find(([k]) => k !== 0)[0];
    const chosen = near.filter(([k]) => k === 0 || family(k) === family(lead)).slice(0, 4);
    const w = chosen.map(([, dist]) => 1 / Math.pow(Math.max(dist, 0) + 0.018, 3));
    const sum = w.reduce((a, b) => a + b, 0);
    chosen.forEach(([k], j) => { skinIndex[i * 4 + j] = k; skinWeight[i * 4 + j] = w[j] / sum; });
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("skinIndex", new THREE.BufferAttribute(skinIndex, 4));
  geo.setAttribute("skinWeight", new THREE.BufferAttribute(skinWeight, 4));
  geo.setIndex(idx);

  const bones = rig.map((b) => Object.assign(new THREE.Bone(), { name: b.name }));
  rig.forEach((b, i) => {
    bones[i].position.copy(b.head);
    if (b.parent >= 0) {
      bones[i].position.sub(rig[b.parent].head);
      bones[b.parent].add(bones[i]);
    }
  });

  const skin = new THREE.SkinnedMesh(geo, dressSkin({
    joints: rig.filter((b) => /[12]$/.test(b.name)).map((b) => ({ at: b.head, along: b.tail.clone().sub(b.head).normalize(), r: b.caps[0][2] })),
    nails: rig.filter((b) => b.name.endsWith("2")).map((b) => ({ tip: b.tail, along: b.tail.clone().sub(b.head).normalize(), r: b.caps[1][3], thumb: b.name === "thumb2" })),
  }));
  skin.add(bones[0]);
  skin.updateMatrixWorld(true);
  skin.bind(new THREE.Skeleton(bones));
  skin.castShadow = skin.receiveShadow = true;
  skin.frustumCulled = false;

  const bone = Object.fromEntries(bones.map((b) => [b.name, b]));

  // A soft sleeve, pushed up a little so the cloth gathers above the wrist.
  const weave = cloth();
  weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
  weave.repeat.set(10, 60);
  const wool = new THREE.MeshPhysicalMaterial({ color: "#4a2a22", roughness: 0.95, bumpMap: weave, bumpScale: 1.1, sheen: 0.6, sheenRoughness: 0.6, sheenColor: new THREE.Color("#8a5a48"), side: THREE.DoubleSide });
  const profile = [[0.214, 1.13], [0.232, 1.115], [0.246, 1.13], [0.25, 1.2], [0.243, 1.3], [0.252, 1.34]];
  for (let z = 1.38; z < 17; z += z < 3.4 ? 0.035 : 0.4) profile.push([0.262 + Math.min(0.2, (z - 1.3) * 0.075) + Math.max(0, z - 3.4) * 0.02, z]);
  const tube = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), 72);
  const cuff = tube.attributes.position, spot = new THREE.Vector3();
  for (let i = 0; i < cuff.count; i++) {
    spot.fromBufferAttribute(cuff, i);
    const turn = Math.atan2(spot.z, spot.x), z = spot.y, gather = THREE.MathUtils.smoothstep(z, 1.33, 1.55) * (1 - 0.72 * THREE.MathUtils.smoothstep(z, 1.7, 3.1));
    // Folds run around the arm, slanting and fading as they go
    const fold = Math.sin(z * 17 + Math.sin(turn * 2 + 0.7) * 1.5 + Math.sin(turn + z * 2.1) * 1.2) * 0.6 + Math.sin(z * 9.3 - Math.sin(turn * 3 + 2) * 1.1 + 1) * 0.4;
    const swell = 1 + gather * fold * 0.085 + Math.sin(turn * 3 + z * 1.3) * 0.012;
    cuff.setXYZ(i, spot.x * swell, z, spot.z * swell);
  }
  tube.computeVertexNormals();
  const sleeve = new THREE.Mesh(tube, wool);
  sleeve.rotation.x = Math.PI / 2;
  sleeve.scale.set(1.02, 1, 0.84);
  sleeve.castShadow = sleeve.receiveShadow = true;

  const group = new THREE.Group();
  group.add(skin, sleeve);

  /** 0 = relaxed and open, 1 = pinching the edge of a record. */
  const open = { index: [0.06, 0.2, 0.14], middle: [0.12, 0.26, 0.18], ring: [0.18, 0.32, 0.2], pinky: [0.22, 0.34, 0.22] };
  // Closed, the fingertips rest on the vinyl and the thumb tucks under its edge.
  const shut = { index: [0.19, 0.3, 0.09], middle: [0.18, 0.28, 0.08], ring: [0.18, 0.3, 0.09], pinky: [0.26, 0.3, 0.1] };
  const setGrip = (g) => {
    for (const name of Object.keys(FINGERS)) {
      for (let i = 0; i < 3; i++) bone[name + i].rotation.x = -(open[name][i] + (shut[name][i] - open[name][i]) * g);
    }
    const bend = (from, to) => from + (to - from) * g;
    bone.thumb0.rotation.set(bend(-0.05, -0.32), bend(-0.12, -0.54), bend(0.05, 0.14));
    bone.thumb1.rotation.set(bend(-0.12, -0.05), bend(-0.08, 0.13), 0);
    bone.thumb2.rotation.set(bend(-0.1, 0.06), bend(-0.12, 0.09), 0);
  };
  setGrip(0);

  // Other things a hand does. Each finger's three joints, then the thumb's, as [x, y, z] turns.
  const poses = {
    open: { index: open.index, middle: open.middle, ring: open.ring, pinky: open.pinky, thumb: [[-0.05, -0.12, 0.05], [-0.12, -0.08, 0], [-0.1, -0.12, 0]] },
    pinch: { index: shut.index, middle: shut.middle, ring: shut.ring, pinky: shut.pinky, thumb: [[-0.32, -0.54, 0.14], [-0.05, 0.13, 0], [0.06, 0.09, 0]] },
    // One finger out, to press something
    point: { index: [0.1, 0.16, 0.12], middle: [0.62, 0.98, 0.6], ring: [0.76, 1.06, 0.64], pinky: [0.8, 1.02, 0.62], thumb: [[-0.24, -0.4, 0.1], [-0.16, -0.24, 0], [-0.24, -0.3, 0]] },
    // The same finger, bent down onto something flat
    tap: { index: [0.44, 0.42, 0.24], middle: [0.5, 0.72, 0.42], ring: [0.62, 0.86, 0.5], pinky: [0.68, 0.86, 0.5], thumb: [[-0.2, -0.32, 0.1], [-0.12, -0.18, 0], [-0.18, -0.22, 0]] },
    // Fingers gathered round a knob
    knob: { index: [0.36, 0.46, 0.3], middle: [0.38, 0.46, 0.28], ring: [0.5, 0.56, 0.34], pinky: [0.62, 0.62, 0.4], thumb: [[-0.36, -0.5, 0.14], [-0.02, -0.02, 0], [0.02, -0.1, 0]] },
    // A small thing between finger and thumb, the others folded away
    hold: { index: [0.34, 0.5, 0.26], middle: [0.5, 0.66, 0.4], ring: [0.64, 0.8, 0.5], pinky: [0.7, 0.84, 0.52], thumb: [[-0.4, -0.52, 0.14], [-0.06, 0.02, 0], [0.04, 0, 0]] }
  };
  let shape = poses.open;
  const setPose = (name) => { shape = typeof name === "string" ? poses[name] : name; bend(shape); };
  function bend(to) {
    for (const name of Object.keys(FINGERS)) for (let i = 0; i < 3; i++) bone[name + i].rotation.x = -to[name][i];
    to.thumb.forEach((turn, i) => bone[`thumb${i}`].rotation.set(...turn));
  }
  /** Partway from one pose to another. */
  const blendPose = (from, to, t) => {
    const a = typeof from === "string" ? poses[from] : from, b = poses[to], mid = (p, q) => p + (q - p) * t;
    const now = Object.fromEntries(Object.keys(FINGERS).map((name) => [name, a[name].map((v, i) => mid(v, b[name][i]))]));
    now.thumb = a.thumb.map((turn, k) => turn.map((v, i) => mid(v, b.thumb[k][i])));
    setPose(now);
  };
  const ends = Object.fromEntries(rig.filter((b) => b.name.endsWith("2")).map((b) => [b.name.slice(0, -1), b.tail.clone().sub(b.head)]));
  /** Where the end of a finger is now, in the world. "pinch" is between the first finger and the thumb. */
  const tip = (finger, out = new THREE.Vector3()) => {
    group.updateMatrixWorld(true);
    const end = (name, to) => bone[`${name}2`].localToWorld(to.copy(ends[name]));
    if (finger !== "pinch") return end(finger, out);
    return end("index", out).add(end("thumb", new THREE.Vector3())).multiplyScalar(0.5);
  };
  return { group, setGrip, setPose, blendPose, get shape() { return shape; }, tip, bone, sleeve };
}
