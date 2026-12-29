// A right hand in a knitted sleeve. The hand is a sculpture (Blender Studio's Human Base Meshes, public domain):
// its shape, its bones and its skin are made by scene/hand and loaded from hand/. The skin's picture already holds
// the light that bounces between the fingers, ray traced; the creases, pores and nails are in its relief.
//
// Local space: fingers point to -z, back of the hand faces +y, forearm runs to +z.
import * as THREE from "three";
import { dressSkin } from "./skin.js";
import { knit, noise } from "./paint.js";
import rig from "./hand/rig.js";

const NAMES = ["index", "middle", "ring", "pinky"];

/** The sculpture, unpacked: a header, then each list of numbers one after another. */
async function sculpture() {
  const reply = await fetch(new URL("./hand/hand.bin", import.meta.url));
  if (!reply.ok) throw new Error(`the hand: ${reply.status}`);
  const data = await reply.arrayBuffer(), long = new DataView(data).getUint32(0, true), { count, tris, min, max } = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, long)));
  let at = 4 + long;
  const next = (Kind, n) => { const list = new Kind(data, at, n); at += Math.ceil(list.byteLength / 4) * 4; return list; };
  const packed = next(Uint16Array, count * 3), position = new Float32Array(count * 3);
  for (let i = 0; i < position.length; i++) position[i] = min[i % 3] + packed[i] / 65535 * (max[i % 3] - min[i % 3]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(next(Int16Array, count * 3), 3, true));
  geometry.setAttribute("uv", new THREE.BufferAttribute(next(Uint16Array, count * 2), 2, true));
  geometry.setAttribute("skinIndex", new THREE.BufferAttribute(next(Uint8Array, count * 4), 4));
  geometry.setAttribute("skinWeight", new THREE.BufferAttribute(next(Uint8Array, count * 4), 4, true));
  geometry.setIndex(new THREE.BufferAttribute(next(Uint16Array, tris * 3), 1));
  return geometry;
}

export function createHand({ small = false, sharp = 8 } = {}) {
  const bones = rig.bones.map((b) => Object.assign(new THREE.Bone(), { name: b.name }));
  rig.bones.forEach((b, i) => {
    bones[i].position.fromArray(b.head);
    if (b.parent < 0) return;
    bones[i].position.sub(new THREE.Vector3().fromArray(rig.bones[b.parent].head));
    bones[b.parent].add(bones[i]);
  });
  const { material, ready: painted } = dressSkin({ small, sharp });
  const skin = new THREE.SkinnedMesh(new THREE.BufferGeometry(), material);
  skin.visible = false;
  skin.add(bones[0]);
  skin.updateMatrixWorld(true);
  // Each bone knows where it sat in the sculpture, whose fingers were a little bent, so nothing is lost in straightening them
  skin.bind(new THREE.Skeleton(bones, rig.bones.map((b) => new THREE.Matrix4().fromArray(b.inverse))), new THREE.Matrix4()); // told where it stands, or three.js works out those places anew
  skin.castShadow = skin.receiveShadow = true;
  skin.frustumCulled = false;
  const ready = Promise.all([sculpture(), painted]).then(([geometry]) => { skin.geometry = geometry; skin.visible = true; });

  const bone = Object.fromEntries(bones.map((b) => [b.name, b]));

  // A knitted sleeve, pushed up a little so the wool gathers above its ribbed cuff.
  const { map, height } = knit();
  const wool = new THREE.MeshPhysicalMaterial({ color: "#6d6257", map, roughness: 1, bumpMap: height, bumpScale: 2.6, specularIntensity: 0.25, sheen: 0.35, sheenRoughness: 0.8, sheenColor: new THREE.Color("#a89a88"), side: THREE.DoubleSide });
  const CUFF = 1.52;
  const profile = [[0.212, 1.15], [0.224, 1.122], [0.243, 1.116], [0.252, 1.14]];
  for (let z = 1.17; z < 17; z += z < 3.6 ? 0.026 : 0.4) profile.push([0.25 + Math.min(0.2, Math.max(0, z - 1.3) * 0.075) + Math.max(0, z - 3.4) * 0.02, z]);
  const tube = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), 180);
  const cuff = tube.attributes.position, uv = tube.attributes.uv, spot = new THREE.Vector3(), smooth = THREE.MathUtils.smoothstep;
  // Noise that joins up all the way round the arm
  const drape = (turn, z, fine) => noise(Math.cos(turn) * 0.9 * fine + 40 + z * 1.7, Math.sin(turn) * 0.9 * fine + z * 5.2 * fine + 40) - 0.5;
  for (let i = 0; i < cuff.count; i++) {
    spot.fromBufferAttribute(cuff, i);
    const turn = Math.atan2(spot.z, spot.x), z = spot.y, loose = smooth(z, CUFF - 0.03, CUFF + 0.2), gather = loose * (1 - 0.7 * smooth(z, 1.9, 3.4));
    const ribs = (1 - loose) * Math.cos(turn * 30) * 0.016;
    const folds = drape(turn, z, 1), creases = drape(turn + 1.3, z * 1.15 + 9, 2.1);
    const swell = 1 + ribs + loose * 0.055 + gather * (folds * 0.36 - Math.max(0, 0.16 - Math.abs(creases)) * 0.62 + 0.05) + loose * drape(turn, z * 0.3, 0.8) * 0.12;
    cuff.setXYZ(i, spot.x * swell, z, spot.z * swell);
    uv.setXY(i, uv.getX(i) * 6, z * 2.6); // even stitches, however closely the rings are set
  }
  tube.computeVertexNormals();
  const sleeve = new THREE.Mesh(tube, wool);
  sleeve.rotation.x = Math.PI / 2;
  const [ax, ay] = rig.bones[0].head;
  sleeve.scale.set(1.5, 1, 1.5); // a little looser than the arm in it
  sleeve.position.set(ax - 0.02, ay + 0.03, 0);
  sleeve.castShadow = sleeve.receiveShadow = true;

  const group = new THREE.Group();
  group.add(skin, sleeve);

  // What a hand does: each finger's three joints, then the thumb's, as [x, y, z] turns.
  // open, relaxed; pinch, holding the edge of a record; point, one finger out; tap, that finger bent down onto something
  // flat; knob, the fingers gathered round one; hold, a small thing between finger and thumb with the others folded away.
  const { poses } = rig;
  /** 0 = relaxed and open, 1 = pinching the edge of a record. */
  const setGrip = (g) => {
    const { open, pinch } = poses, mid = (a, b) => a + (b - a) * g;
    for (const name of NAMES) for (let i = 0; i < 3; i++) bone[name + i].rotation.x = -mid(open[name][i], pinch[name][i]);
    open.thumb.forEach((turn, i) => bone[`thumb${i}`].rotation.set(...turn.map((v, k) => mid(v, pinch.thumb[i][k]))));
  };
  setGrip(0);

  let shape = poses.open;
  const setPose = (name) => { shape = typeof name === "string" ? poses[name] : name; bend(shape); };
  function bend(to) {
    for (const name of NAMES) for (let i = 0; i < 3; i++) bone[name + i].rotation.x = -to[name][i];
    to.thumb.forEach((turn, i) => bone[`thumb${i}`].rotation.set(...turn));
  }
  /** Partway from one pose to another. */
  const blendPose = (from, to, t) => {
    const a = typeof from === "string" ? poses[from] : from, b = poses[to], mid = (p, q) => p + (q - p) * t;
    const now = Object.fromEntries(NAMES.map((name) => [name, a[name].map((v, i) => mid(v, b[name][i]))]));
    now.thumb = a.thumb.map((turn, k) => turn.map((v, i) => mid(v, b.thumb[k][i])));
    setPose(now);
  };
  const ends = Object.fromEntries(Object.entries(rig.tips).map(([name, end]) => [name, new THREE.Vector3().fromArray(end).sub(new THREE.Vector3().fromArray(rig.bones.find((b) => b.name === `${name}2`).head))]));
  /** Where the end of a finger is now, in the world. "pinch" is between the first finger and the thumb. */
  const tip = (finger, out = new THREE.Vector3()) => {
    group.updateMatrixWorld(true);
    const end = (name, to) => bone[`${name}2`].localToWorld(to.copy(ends[name]));
    if (finger !== "pinch") return end(finger, out);
    return end("index", out).add(end("thumb", new THREE.Vector3())).multiplyScalar(0.5);
  };
  return { group, ready, setGrip, setPose, blendPose, get shape() { return shape; }, tip, bone, sleeve };
}
