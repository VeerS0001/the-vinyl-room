// A live 3D layer over the photograph, seen through the same camera that took it.
// It holds the hand that changes the record, and whatever else wanders through.
// Units are decimetres; x is right, y is up, z comes towards the viewer.
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createHand } from "./hand.js";
import { createSurround } from "./surround.js";
import { softShadows, NEAR, FAR } from "./shadows.js";
import { grooves, sheen, label, pressed } from "./paint.js";

export const ease = {
  /** How an arm reaches: off quickly, then a longer, careful arrival. */
  reach: (t) => { const u = t ** 0.78; return u * u * u * (u * (u * 6 - 15) + 10); },
  /** And how it leaves: gathering speed, out of the picture before it slows. */
  leave: (t) => t * t * (1.6 - 0.6 * t),
  linear: (t) => t,
  in: (t) => t * t * t,
  out: (t) => 1 - (1 - t) ** 3,
  soft: (t) => t * t * (3 - 2 * t),
  both: (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2)
};

const toStage = ([x, y, z]) => new THREE.Vector3(x * 10, z * 10, -y * 10);
const HAND_SIZE = 1.12;
const RIM = 0.16; // where on the record's edge the hand takes hold, in radians right of front

export function createStage(canvas) {
  const small = Math.min(innerWidth, innerHeight) < 600;
  softShadows({ few: small });
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
  renderer.setClearColor(0, 0);
  renderer.toneMapping = THREE.AgXToneMapping; // the photographs were developed with AgX too
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  // The photographs have grain, so everything moving through them has the same
  if (!THREE.ShaderChunk.dithering_fragment.includes("filmGrain")) THREE.ShaderChunk.dithering_fragment += `
#ifdef OPAQUE
{ // filmGrain
  vec3 p3 = fract( vec3( floor( gl_FragCoord.xyx / 1.25 ) ) * .1031 + fract( float( gl_FragCoord.z ) * 97. ) );
  p3 += dot( p3, p3.yzx + 33.33 );
  vec2 two = fract( ( p3.xx + p3.yz ) * p3.zy );
  gl_FragColor.rgb += ( two.x + two.y - 1. ) * mix( .013, .028, smoothstep( 0., .45, dot( gl_FragColor.rgb, vec3( .3, .59, .11 ) ) ) );
}
#endif`;
  const scene = new THREE.Scene();
  const environment = new THREE.PMREMGenerator(renderer);
  const studio = environment.fromScene(new RoomEnvironment(), 0.035).texture; // until the room itself is ready, and always for the record, which is matched to its photograph
  scene.environment = studio;
  scene.environmentIntensity = 0.16;
  const surround = createSurround(renderer);
  let around = "", ambient = 0.16;
  const camera = new THREE.PerspectiveCamera(22, 1, 0.5, 80);

  /* ---------- Light, placed where it stood for the photographs ---------- */

  const daylight = new THREE.DirectionalLight("#ffd1a3", 1.5);
  daylight.position.set(-11, 13.5, 15);
  const above = new THREE.SpotLight("#ffc78c", 260, 0, 0.5, 1, 2);
  above.castShadow = true;
  above.shadow.mapSize.set(2048, 2048);
  above.shadow.camera.near = NEAR; above.shadow.camera.far = FAR;
  above.shadow.bias = -0.0008;
  above.shadow.normalBias = 0.055;
  const lamp = new THREE.PointLight("#ff8a35", 46, 0, 2);
  scene.add(daylight, above, above.target, lamp);
  const fill = new THREE.HemisphereLight("#a88a70", "#6b3217", 0.5);
  scene.add(fill);

  /* ---------- Stand-ins for the photographed furniture: they only catch shadows ---------- */

  const shade = new THREE.ShadowMaterial({ color: "#170802", opacity: 0.5 });
  const standIn = (geometry, order) => {
    const mesh = new THREE.Mesh(geometry, shade);
    mesh.receiveShadow = true;
    mesh.renderOrder = order;
    scene.add(mesh);
    return mesh;
  };
  shade.depthWrite = true;
  const platter = standIn(new THREE.CylinderGeometry(1.49, 1.49, 0.2, 96), -3);
  const plinth = standIn(new THREE.BoxGeometry(4.4, 1, 3.52), -2);
  const table = standIn(new THREE.PlaneGeometry(34, 13.5).rotateX(-Math.PI / 2), -1);
  table.position.z = 2.45;

  // What stands there instead of the turntable, roughly: width, height, depth, then its middle (across, front to back)
  const MACHINES = { radio: [3.88, 2.1, 1.32, 0.15, -0.2], laptop: [3.45, 0.14, 2.35, 0.2, 0.1], stereo: [5.4, 2.1, 1.24, 0.3, -0.16] };
  const machine = standIn(new THREE.BoxGeometry(1, 1, 1), -2);
  machine.visible = false;

  /* ---------- The record ---------- */

  const R = 1.505;
  const record = new THREE.Group(), disc = new THREE.Group();
  record.add(disc);
  const grooveMap = grooves([0.85, 0.741, 0.641, 0.532]);
  const vinyl = new THREE.MeshPhysicalMaterial({ map: grooveMap, color: "#c9a88c", roughness: 0.42, envMap: studio, envMapIntensity: 0.16 });
  const edge = new THREE.MeshStandardMaterial({ color: "#0c0b0b", roughness: 0.35 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.02, 160), [edge, vinyl, vinyl]);
  const paper = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.5, 72).rotateX(-Math.PI / 2), paper);
  face.position.y = 0.013;
  const back = new THREE.Mesh(new THREE.CircleGeometry(0.5, 72).rotateX(Math.PI / 2), paper);
  back.position.y = -0.013;
  const hole = new THREE.Mesh(new THREE.CircleGeometry(0.036, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#050302" }));
  hole.position.y = 0.015;
  disc.add(body, face, back, hole);
  const glint = new THREE.Mesh(new THREE.PlaneGeometry(R * 2, R * 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
    map: sheen(), transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false
  }));
  glint.position.y = 0.0125;
  record.add(glint);
  // What glows in a pressing: added as it is, since the page adds it to the photograph as it is too
  const shine = new THREE.Mesh(new THREE.CircleGeometry(R, 160).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false
  }));
  shine.position.y = 0.0128;
  shine.visible = false;
  disc.add(shine);
  let pressing = null, lampFull = 46, lampLevel = 1;
  const lying = new THREE.Color(), leaning = new THREE.Quaternion(), upward = new THREE.Vector3();
  let shiny = 0.1;
  /** Off the platter, vinyl is nearly black: only the streak that faces a light is bright. */
  function tilt() {
    if (!record.visible || !hand.group.visible) return;
    record.getWorldQuaternion(leaning);
    const lift = Math.min(1, Math.max(0, (1 - upward.set(0, 1, 0).applyQuaternion(leaning).y) * 14));
    vinyl.color.copy(lying).multiplyScalar(1 - (pressing ? 0.28 : 0.62) * lift);
    glint.material.opacity = shiny * (1 + 1.6 * lift);
  }

  /** Lights everything live by the photograph of where the table stands. */
  async function lightBy(url, overhead) {
    if (around === url) return;
    around = url;
    try {
      const light = await surround(url, overhead);
      if (around !== url) return;
      scene.environment = light; ambient = 1;
      setAmbient(); wake();
    } catch { around = ""; } // the studio's light will do
  }
  const setAmbient = () => { scene.environmentIntensity = ambient * (0.4 + 0.6 * lampLevel); };

  /** Lights the hand, and presses the record, to suit where the table stands. */
  function dress({ sun = ["#ffd1a3", 1.5], above: over = ["#ffc78c", 260], lamp: glow = ["#ff8a35", 46], fill: around = ["#a88a70", "#6b3217", 0.5], vinyl: colour, look, match = [3, 2.727, 1.344, 0.5] } = {}) {
    daylight.color.set(sun[0]); daylight.intensity = sun[1];
    above.color.set(over[0]); above.intensity = over[1];
    lamp.color.set(glow[0]); lampFull = glow[1]; lamp.intensity = lampFull * lampLevel;
    fill.color.set(around[0]); fill.groundColor.set(around[1]); fill.intensity = around[2];
    pressing?.map.dispose(); pressing?.glow?.dispose();
    pressing = colour ? pressed(colour, [0.85, 0.741, 0.641, 0.532], look) : null;
    vinyl.map = pressing?.map || grooveMap;
    shine.visible = Boolean(pressing?.glow);
    shine.material.map = pressing?.glow || null;
    shine.material.needsUpdate = true;
    // match: its colour and its shine, measured so that nothing changes as the hand lifts it out of the photograph
    lying.setRGB(...match.slice(0, 3));
    vinyl.color.copy(lying);
    vinyl.specularIntensity = match[3];
    glint.material.opacity = shiny = 0.2 * match[3];
    vinyl.needsUpdate = true;
    edge.color.set(colour || "#0c0b0b");
  }
  dress();
  body.castShadow = body.receiveShadow = face.receiveShadow = true;
  record.visible = false;

  const hand = createHand({ small, sharp: renderer.capabilities.getMaxAnisotropy() });
  hand.group.scale.setScalar(HAND_SIZE);
  hand.group.visible = false;
  // The sculpture arrives a moment later. If it never does, the record still changes, by itself.
  const handReady = Promise.race([hand.ready.catch((error) => console.warn(error)), new Promise((done) => setTimeout(done, 6000))]);
  hand.ready.then(() => wake(), () => {});
  hand.group.add(record);
  scene.add(hand.group);

  /* ---------- Poses, worked out from where the record sits in this photograph ---------- */

  const poses = {};
  function pose(name, at, [x, y, z], [pitch, yaw, roll]) {
    poses[name] = {
      position: at.clone().add(new THREE.Vector3(x, y, z)),
      quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, "YXZ"))
    };
  }
  function place(space) {
    const middle = toStage(space.spindle);
    const rim = middle.clone().add(new THREE.Vector3(Math.sin(RIM) * R, 0, Math.cos(RIM) * R));
    pose("grip", rim, [0.0, 0.5, -0.057], [-0.1, 0.3, 0]);
    pose("hover", rim, [0.3, 1.25, 0.95], [-0.2, 0.36, -0.06]);
    pose("lift", rim, [0.1, 1.45, 0.4], [0.03, 0.33, -0.05]);
    pose("show", rim, [0.05, 1.75, 0.55], [0.5, 0.26, -0.1]);
    pose("away", rim, [6.4, 1.3, 5.4], [0.12, 0.85, -0.3]);
    const { position, quaternion } = poses.grip;
    const held = new THREE.Matrix4().compose(position, quaternion, new THREE.Vector3().setScalar(HAND_SIZE)).invert()
      .multiply(new THREE.Matrix4().makeTranslation(middle.x, middle.y - 0.008, middle.z));
    held.decompose(record.position, record.quaternion, record.scale);

    platter.position.set(middle.x, middle.y - 0.125, middle.z);
    plinth.position.copy(toStage(space.plinth)).setY(space.deck * 10 - 0.5);
    above.position.set(middle.x - 1.6, 10.8, middle.z - 1.4);
    above.target.position.copy(middle);
    lamp.position.copy(toStage(space.lamp));
  }

  /* ---------- Time: one clock for everything live, stopped when nothing moves ---------- */

  const moves = new Set(), actors = new Set();
  let running = false, last = 0, pace = 1;
  /** Runs step(0..1) over some seconds. */
  const tween = (seconds, step, curve = ease.both) => new Promise((done) => {
    moves.add({ t: 0, seconds, step, curve, done });
    wake();
  });
  const wait = (seconds) => tween(seconds, () => {}, ease.linear);
  function wake() {
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(tick);
  }
  function tick(now) {
    const dt = Math.min(0.1, Math.max(0, now - last) / 1000) * pace;
    last = now;
    for (const move of [...moves]) {
      move.t = Math.min(1, move.t + dt / move.seconds);
      move.step(move.curve(move.t));
      if (move.t === 1) { moves.delete(move); move.done(); }
    }
    for (const actor of actors) actor(dt, now / 1000);
    tilt();
    const settle = weigh(dt);
    renderer.render(scene, camera);
    settle?.();
    running = moves.size + actors.size > 0;
    // Finishing one move often starts the next, a moment later.
    if (running) requestAnimationFrame(tick); else setTimeout(() => { if (!running) renderer.render(scene, camera); }, 0);
  }

  /* ---------- Weight ---------- */

  // An arm and a record have weight: they trail a little when they set off, carry on a little when they stop, and tip
  // with it. Only the picture is moved, and it dies away near the platter, where the grip has to be exact.
  const STIFF = 13, sway = { on: false, fresh: true, was: new THREE.Vector3(), speed: new THREE.Vector3(), off: new THREE.Vector3(), going: new THREE.Vector3() };
  const moved = new THREE.Vector3(), push = new THREE.Vector3(), tipAxis = new THREE.Vector3(), tip = new THREE.Quaternion(), asPosed = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  function weigh(dt) {
    const { group } = hand;
    if (!sway.on || !group.visible || dt <= 0) { sway.fresh = true; return null; }
    if (sway.fresh) { sway.fresh = false; sway.was.copy(group.position); sway.speed.set(0, 0, 0); sway.off.set(0, 0, 0); sway.going.set(0, 0, 0); return null; }
    moved.subVectors(group.position, sway.was).divideScalar(dt);
    push.subVectors(moved, sway.speed).divideScalar(dt).clampLength(0, 90);
    sway.was.copy(group.position); sway.speed.copy(moved);
    for (let left = dt; left > 0; left -= 1 / 240) { // small steps, so a slow frame can't make it jump
      const step = Math.min(left, 1 / 240);
      sway.going.addScaledVector(push, -step).addScaledVector(sway.off, -STIFF * STIFF * step).addScaledVector(sway.going, -1.3 * STIFF * step);
      sway.off.addScaledVector(sway.going, step);
    }
    sway.off.clampLength(0, 0.5);
    const free = ease.soft(Math.min(1, Math.max(0, (group.position.distanceTo(poses.grip.position) - 0.25) / 1.6)));
    if (free < 0.001) return null;
    asPosed.position.copy(group.position); asPosed.quaternion.copy(group.quaternion);
    group.position.addScaledVector(sway.off, free);
    tipAxis.set(sway.off.z, 0, -sway.off.x);
    const angle = tipAxis.length() * 0.42 * free;
    if (angle > 1e-4) group.quaternion.premultiply(tip.setFromAxisAngle(tipAxis.normalize(), angle));
    return () => { group.position.copy(asPosed.position); group.quaternion.copy(asPosed.quaternion); };
  }

  /* ---------- Changing the record ---------- */

  const travel = (from, to, seconds, curve, arc = 0) => tween(seconds, (t) => {
    hand.group.position.lerpVectors(poses[from].position, poses[to].position, t);
    hand.group.position.y += Math.sin(t * Math.PI) * arc;
    hand.group.quaternion.slerpQuaternions(poses[from].quaternion, poses[to].quaternion, t);
  }, curve);
  const grip = (from, to, seconds) => tween(seconds, (t) => hand.setGrip(from + (to - from) * t), ease.soft);
  function press(source, turn) {
    paper.map?.dispose();
    paper.map = label(source);
    paper.needsUpdate = true;
    disc.rotation.y = -turn;
  }

  /** Moves the hand past the first places to the last without stopping on the way, slowing only as it arrives. */
  function glide(goals, seconds, { curve = ease.both, pose, posed = 0.85, during } = {}) {
    const from = { position: hand.group.position.clone(), quaternion: hand.group.quaternion.clone() }, all = [from, ...goals], shape = hand.shape;
    const path = new THREE.CatmullRomCurve3(all.map((g) => g.position), false, "centripetal"), n = goals.length;
    const lengths = path.getLengths(n * 40), total = lengths.at(-1) || 1, reached = all.map((_, i) => lengths[i * 40] / total);
    return tween(seconds, (t) => {
      const u = path.getUtoTmapping(Math.min(1, Math.max(0, t)));
      hand.group.position.copy(path.getPoint(u));
      let i = 0;
      while (i < n - 1 && t > reached[i + 1]) i++;
      const f = Math.min(1, Math.max(0, (t - reached[i]) / Math.max(1e-6, reached[i + 1] - reached[i])));
      hand.group.quaternion.slerpQuaternions(all[i].quaternion, all[i + 1].quaternion, f);
      if (pose) hand.blendPose(shape, pose, Math.min(1, t / posed));
      during?.(t);
    }, curve);
  }

  // Small things a hand might do before it goes. One is picked at random each time.
  const flourishes = [
    null,
    async () => { // a ripple of the fingers
      await tween(0.95, (t) => ["index", "middle", "ring", "pinky"].forEach((name, i) => {
        hand.bone[`${name}0`].rotation.x = -0.16 + Math.sin(t * Math.PI * 4 - i * 0.8) * 0.32 * Math.sin(t * Math.PI);
      }), ease.linear);
    },
    async () => { // two taps on the air
      const y = hand.group.position.y;
      await tween(0.6, (t) => {
        const tap = Math.abs(Math.sin(t * Math.PI * 2));
        hand.group.position.y = y - tap * 0.18;
        hand.bone.index0.rotation.x = -0.12 - tap * 0.4;
      }, ease.linear);
    },
    async () => { // a small wave
      const from = hand.group.quaternion.clone(), turn = new THREE.Quaternion(), axis = new THREE.Vector3(0, 0, 1);
      await tween(0.8, (t) => {
        hand.group.quaternion.copy(from).multiply(turn.setFromAxisAngle(axis, Math.sin(t * Math.PI * 4) * 0.16));
      }, ease.linear);
    }
  ];

  /** The hand comes in, takes the record off and carries it away. */
  async function take(source, turn, onGrip) {
    await handReady;
    sway.on = true;
    press(source, turn);
    hand.setGrip(0);
    record.visible = false;
    hand.group.visible = true;
    hand.group.position.copy(poses.away.position); hand.group.quaternion.copy(poses.away.quaternion);
    const near = (t) => Math.min(1, Math.max(0, (t - 0.62) / 0.38)); // the fingers close as it gets there
    await glide([poses.hover, poses.grip], 1.2, { curve: ease.reach, during: (t) => hand.setGrip(ease.soft(near(t))) });
    record.visible = true;
    onGrip();
    await wait(0.05);
    // Sometimes it tips the record on the way, to catch the light
    await glide(Math.random() < 0.4 ? [poses.lift, poses.show, poses.away] : [poses.lift, poses.away], 1.3, { curve: ease.leave });
  }
  /** The hand brings another record and sets it down. */
  async function bring(source, onSet) {
    await handReady;
    sway.on = true;
    press(source, 0);
    hand.setGrip(1);
    record.visible = hand.group.visible = true;
    hand.group.position.copy(poses.away.position); hand.group.quaternion.copy(poses.away.quaternion);
    await glide([poses.lift, poses.grip], 1.5, { curve: ease.reach });
    onSet();
    await wait(0.06);
    record.visible = false;
    await grip(1, 0, 0.26);
  }
  async function leave() {
    const flourish = flourishes[Math.floor(Math.random() * flourishes.length)];
    if (flourish) {
      await travel("grip", "hover", 0.45, ease.soft);
      await flourish();
      hand.setGrip(0);
      await travel("hover", "away", 0.8, ease.leave, 0.15);
    } else await glide([poses.hover, poses.away], 1.1, { curve: ease.leave });
    hand.group.visible = false;
    sway.on = false;
  }

  // One hand, one job: whatever is asked for next waits its turn.
  let queue = Promise.resolve(), jobs = 0;
  let interrupt = null;
  function alone(task) {
    interrupt?.();
    jobs++;
    const done = queue.then(task).finally(() => { jobs--; });
    queue = done.catch(() => {});
    return done;
  }

  let size = [1, 1], geometry = null;
  return {
    alone,
    get busy() { return jobs > 0; },
    above,
    /** Called when something else needs the hand. */
    set interrupt(call) { interrupt = call; },
    /** Whether the furniture catches shadows, and hides what is behind it. */
    shade(on) { shade.visible = on; },
    THREE, scene, camera, renderer, tween, wait, glide, take, bring, leave, hand, poses, record, toStage,
    dress, lightBy,
    /** 1 is as usual; less is slower. */
    set pace(rate) { pace = rate; },
    /** Lets the hand's shadow fall on the right thing. */
    standFor(player, { turn = 0, scale = 1 } = {}) {
      const size = MACHINES[player];
      platter.visible = plinth.visible = !size;
      machine.visible = Boolean(size);
      if (!size || !geometry) return;
      const middle = toStage(geometry.space.plinth);
      machine.scale.set(size[0] * scale, size[1] * scale, size[2] * scale);
      machine.position.set(middle.x + size[3] * scale, size[1] * scale / 2, middle.z + size[4] * scale);
      machine.rotation.y = turn;
    },
    setLamp(level) { lampLevel = level; lamp.intensity = lampFull * level; setAmbient(); },
    get size() { return size; },
    get space() { return geometry?.space; },
    /** Lines the camera up with the part of the photograph that is on screen. */
    setView({ geometry: next, view }) {
      geometry = next;
      const { space, size: [pw, ph] } = next;
      const width = canvas.clientWidth, height = canvas.clientHeight;
      size = [width, height];
      renderer.setPixelRatio(Math.min(2, Math.max(small ? 1 : 1.5, devicePixelRatio || 1)));
      renderer.setSize(width, height, false);
      camera.fov = space.fovY;
      camera.aspect = pw / ph;
      camera.position.copy(toStage(space.camera));
      camera.lookAt(toStage(space.target));
      camera.setViewOffset(pw, ph, view.x * pw, view.y * ph, view.w * pw, view.h * ph);
      camera.updateMatrixWorld();
      place(space);
      renderer.render(scene, camera);
    },
    /** Adds something that moves every frame. Returns a function that removes it. */
    act(object, step) {
      if (object) scene.add(object);
      actors.add(step);
      wake();
      return () => { actors.delete(step); if (object) scene.remove(object); };
    }
  };
}
