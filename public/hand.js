// A right hand in a knitted sleeve. The skin is sculpted once at load from rounded
// bones melted together (a distance field turned into a mesh), then skinned to a
// skeleton so the fingers really bend.
//
// Local space: fingers point to -z, back of the hand faces +y, forearm runs to +z.
import * as THREE from "three";
import { knit } from "./paint.js";

// name, parent, start, end, radius at start, radius at end
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const FINGERS = {
  index: { at: V(-0.3, 0.02, -0.02), dir: -0.09, len: [0.42, 0.27, 0.2], r: [0.108, 0.096, 0.086, 0.07] },
  middle: { at: V(-0.09, 0.05, -0.07), dir: -0.02, len: [0.47, 0.31, 0.21], r: [0.112, 0.099, 0.088, 0.072] },
  ring: { at: V(0.12, 0.03, -0.03), dir: 0.05, len: [0.43, 0.29, 0.2], r: [0.106, 0.094, 0.083, 0.068] },
  pinky: { at: V(0.31, -0.02, 0.08), dir: 0.14, len: [0.34, 0.2, 0.17], r: [0.092, 0.08, 0.071, 0.058] },
};
const THUMB = { points: [V(-0.24, -0.08, 0.74), V(-0.5, -0.13, 0.38), V(-0.62, -0.15, 0.08), V(-0.66, -0.15, -0.15)], r: [0.17, 0.132, 0.108, 0.08] };

function skeleton() {
  const bones = [{ name: "palm", parent: -1, head: V(0, 0, 0.9), caps: [] }];
  const palm = bones[0].caps;
  for (const f of Object.values(FINGERS)) palm.push([V(f.at.x * 0.62, -0.02, 0.86), f.at, 0.17, f.r[0] * 1.22]);
  palm.push([V(0.02, -0.02, 0.85), V(0.03, 0, 1.7), 0.205, 0.23]);
  palm.push([V(0.22, -0.09, 0.7), V(0.28, -0.07, 0.3), 0.14, 0.11]);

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
  const palm = bones[0].caps;
  const chains = [];
  for (const b of bones.slice(1)) (b.parent === 0 ? chains[chains.push([]) - 1] : chains.at(-1)).push(b.caps[0]);
  return (p) => {
    let body = Infinity;
    for (const c of palm) body = melt(body, capsule(p, c), 0.13);
    let out = body;
    chains.forEach((caps, i) => {
      let d = Infinity;
      for (const c of caps) d = melt(d, capsule(p, c), 0.03);
      out = Math.min(out, melt(body, d, i === 4 ? 0.2 : 0.1));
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
  const { pos, idx } = polygonize(sdf, V(-0.95, -0.42, -1.2), V(0.62, 0.36, 1.5), 0.03);

  const count = pos.length / 3;
  const normals = new Float32Array(pos.length);
  const colors = new Float32Array(pos.length);
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const p = new THREE.Vector3(), q = new THREE.Vector3(), normal = new THREE.Vector3();
  const base = new THREE.Color("#94603f"), warm = new THREE.Color("#8f4b35"), tone = new THREE.Color();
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
    tone.copy(base).lerp(warm, Math.min(0.85, red)).toArray(colors, i * 3);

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

  const skin = new THREE.SkinnedMesh(geo, new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.56, sheen: 0.25, sheenRoughness: 0.5, sheenColor: new THREE.Color("#ff8a50"),
  }));
  skin.add(bones[0]);
  skin.updateMatrixWorld(true);
  skin.bind(new THREE.Skeleton(bones));
  skin.castShadow = skin.receiveShadow = true;
  skin.frustumCulled = false;

  const bone = Object.fromEntries(bones.map((b) => [b.name, b]));

  // Fingernails sit on the last joint of each finger.
  const nailMat = new THREE.MeshPhysicalMaterial({ color: "#b97b5e", roughness: 0.3, clearcoat: 0.5 });
  for (const [name, f] of Object.entries(FINGERS)) {
    const nail = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), nailMat);
    nail.scale.set(f.r[3] * 0.74, 0.022, f.r[3] * 1.05);
    nail.position.set(Math.sin(f.dir) * f.len[2] * 0.72, f.r[3] * 0.97, -Math.cos(f.dir) * f.len[2] * 0.8);
    nail.rotation.set(-0.1, -f.dir, 0);
    bone[name + 2].add(nail);
  }

  const wool = new THREE.MeshStandardMaterial({ color: "#5c281a", roughness: 1 });
  const bump = knit();
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(3, 9);
  wool.bumpMap = bump; wool.bumpScale = 3;
  const profile = [[0.255, 1.14], [0.29, 1.15], [0.3, 1.21], [0.292, 1.44], [0.3, 1.49], [0.365, 1.6], [0.385, 1.75], [0.37, 1.95], [0.41, 2.2], [0.415, 2.6], [0.47, 3.4], [0.56, 5.2], [0.66, 8]];
  const sleeve = new THREE.Mesh(new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), 40), wool);
  sleeve.rotation.x = Math.PI / 2;
  sleeve.scale.z = 0.86;
  wool.side = THREE.DoubleSide;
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
  return { group, setGrip, bone, sleeve };
}
