// The small things that happen in the room, besides the first few in surprises.js.
// places: null where it could happen anywhere, or the ids of the places it belongs to.
// kind: "table" and "air" are solid things in front of us, "hand" is the hand itself,
// "light" plays on the photograph, "shadow" falls on the wall, "far" is out in the view.

const list = (kind, places, names) => names.split(" ").map((name) => [name, { places, kind }]);

export const EVENTS = Object.fromEntries([
  ...list("table", null, "coinSpin marble pingPong buttonRoll pencilRoll dice playingCard guitarPick toyCar spinningTop dominoes rollingRecord paperBall ladybird ants clockworkMouse jigsawPiece keyDrop woolBall"),
  ...list("air", null, "feather petals paperCrane confetti butterfly balloon dandelion spider dragonfly yoyo goldDust paperHelicopter smokeRing"),
  ...list("hand", null, "handWave handDrum handPoint handKnock handConduct handWalk handBeat"),
  ...list("light", null, "lampBreath cloudPasses brownout"),
  ...list("shadow", ["home"], "dogShadow birdShadow dancersShadow bicycleShadow rabbitShadow fanShadow blindsShadow butterflyShadow rainShadow umbrellaShadow"),
  ...list("far", ["pub"], "pubWaiter pubDancers pubToast"),
  ...list("table", ["pub"], "beerMat bottleCap champagneCork peanuts poolBall dartThrow streamers"),
  ...list("far", ["cyberpunk"], "flyingCar airTraffic droneSwarm skyTrain cityBlimp rocketLaunch hologramKoi"),
  ...list("far", ["cyberpunk", "rooftop"], "searchlights farLightning"),
  ...list("table", ["cyberpunk"], "foilUnicorn cableSparks lightCube"),
  ...list("air", ["cyberpunk"], "scoutDrone"),
  ...list("far", ["beach"], "gulls sailingBoat dolphins whaleSpout kite sunGlitter pelicans paraglider bottleAdrift"),
  ...list("far", ["beach", "cabin"], "hotAirBalloon"),
  ...list("table", ["beach"], "crab shell seaSpray sandDrift"),
  ...list("far", ["rooftop"], "shootingStar planeLights satellite fireworks skyLanterns helicopter windowsWink bats"),
  ...list("air", ["rooftop"], "nightBreeze"),
  ...list("far", ["cabin"], "owl deer fox hare aurora snowSlips lampsInWoods eyesInWoods robin"),
  ...list("air", ["cabin"], "snowBlowsIn embers"),
  ...list("table", ["cabin"], "pineCone acorn"),
  ...list("far", ["cafe"], "passersBy cafeWaiter lostSparrow"),
  ...list("table", ["cafe"], "coffeeBeans sugarCubes teaspoon coffeeCup macaron")
]);

/** kit: the helpers surprises.js already has. Everything here cleans up after itself. */
export function createEvents({ stage, room, far, shadows, kit }) {
  const { THREE, tween, act, wait } = stage;
  const { between, either, smooth, swell, ease, sides, middle, lampAt, clip, shadowPlay, glow, spark } = kit;
  const TAU = Math.PI * 2, pick = (...all) => all[Math.floor(Math.random() * all.length)];
  const mix = (a, b, t) => a + (b - a) * t, many = (n, make) => Array.from({ length: Math.round(n) }, (_, i) => make(i));
  const v3 = (a, b, c) => new THREE.Vector3(a, b, c);
  const still = (seconds, step) => tween(seconds, step, ease.linear);

  /* ---------- Solid things ---------- */

  const solid = (color, more = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...more });
  const metal = (color, roughness = 0.28) => solid(color, { metalness: 1, roughness, envMapIntensity: 3 });
  const bright = (color, more = {}) => new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, toneMapped: false, ...more });
  function mesh(parent, geometry, material, at, turn) {
    const made = new THREE.Mesh(geometry, material);
    made.castShadow = true;
    if (at) made.position.set(...at);
    if (turn) made.rotation.set(...turn);
    parent.add(made);
    return made;
  }
  const puff = (parent, color, more = {}) => { const s = new THREE.Sprite(bright(color, { map: spark, ...more })); parent.add(s); return s; };
  /** Runs something with a group of its own, and throws it all away afterwards. */
  const props = (run) => async () => {
    const group = new THREE.Group(), clock = { time: 0, step: null };
    const stop = act(group, (dt) => { clock.time += dt; clock.step?.(dt, clock.time); });
    try { await run(group, clock); } finally {
      stop();
      const maps = new Set();
      group.traverse((part) => {
        if (part.geometry && !part.isSprite) part.geometry.dispose();
        for (const m of [].concat(part.material || [])) { if (m.map && m.map !== spark) maps.add(m.map); m.dispose(); }
      });
      maps.forEach((map) => map.dispose());
    }
  };
  async function fade(group, seconds = 1.4) {
    const materials = [];
    group.traverse((part) => { for (const m of [].concat(part.material || [])) { m.transparent = true; materials.push([m, m.opacity]); } });
    await still(seconds, (t) => {
      for (const [m, full] of materials) m.opacity = full * (1 - t);
      if (t > 0.5) group.traverse((part) => { part.castShadow = false; });
    });
  }
  /** Falls, bounces and comes to rest. rest: the turn it settles into. */
  function toss(thing, { from, v, spin = [0, 0, 0], floor = 0.05, bounce = 0.42, slide = 2.2, gravity = 26, air = 0, seconds = 3, rest }) {
    thing.position.copy(from);
    const speed = v3(...v), turning = v3(...spin), axis = v3(), turn = new THREE.Quaternion();
    let before = 0;
    return still(seconds, (t) => {
      let left = (t - before) * seconds;
      before = t;
      while (left > 0) {
        const dt = Math.min(left, 0.012);
        left -= dt;
        speed.y -= gravity * dt;
        if (air) speed.multiplyScalar(Math.exp(-air * dt));
        thing.position.addScaledVector(speed, dt);
        if (thing.position.y < floor) {
          thing.position.y = floor;
          if (speed.y < -0.8) { speed.y *= -bounce; turning.multiplyScalar(0.72); } else speed.y = 0;
          const grip = Math.exp(-slide * dt);
          speed.x *= grip; speed.z *= grip; turning.multiplyScalar(grip);
        }
        const rate = turning.length();
        if (rate > 0.01) thing.quaternion.premultiply(turn.setFromAxisAngle(axis.copy(turning).normalize(), rate * dt));
      }
      if (rest && thing.position.y <= floor + 0.01 && Math.abs(speed.y) < 0.1) thing.quaternion.slerp(rest, 0.16);
    });
  }
  /** Rolls something round across the table and out of sight. */
  async function rollBy(ball, r, { seconds = between(3.5, 5.5), z = between(2.2, 3), hops = 0, wander = between(-0.4, 0.4) } = {}) {
    const way = either(1, -1), [l, e] = sides(z), from = way > 0 ? l - r * 2 : e + r * 2, to = way > 0 ? e + r * 2 : l - r * 2;
    let before = from;
    await still(seconds, (t) => {
      const x = mix(from, to, t), turn = new THREE.Quaternion().setFromAxisAngle(v3(0, 0, 1), -(x - before) / r);
      const hop = hops ? Math.abs(Math.sin(t * Math.PI * hops)) * Math.exp(-t * 2.6) * 1.7 : 0;
      ball.quaternion.premultiply(turn);
      ball.position.set(x, r + hop, z + Math.sin(t * 3) * wander);
      before = x;
    });
  }
  const inFront = (more = {}) => { const [l, r] = sides(2.6), mid = (l + r) / 2, half = Math.min(3.6, (r - l) / 2 - 0.7); return v3(mid + between(-half, half), more.y || 0, between(2.2, 3.1)); };
  const thrown = () => { const land = inFront(), way = either(-1, 1); return { from: v3(land.x - way * 2.2, between(3.2, 4.2), land.z - 0.4), v: [way * between(2, 3), between(0.5, 2), between(0.2, 0.7)], spin: [between(-9, 9), between(-5, 5), -way * between(6, 12)] }; };
  /** Follows a smooth path, nose first. */
  async function fly(thing, points, seconds, each = () => {}) {
    const path = new THREE.CatmullRomCurve3(points), ahead = v3(), next = v3();
    await still(seconds, (t) => {
      path.getPointAt(t, thing.position);
      path.getTangentAt(t, ahead);
      path.getTangentAt(Math.min(1, t + 0.03), next);
      thing.up.set(0, 1, 0);
      thing.lookAt(thing.position.x - ahead.x, thing.position.y - ahead.y * 0.6, thing.position.z - ahead.z);
      each(t, (next.x * ahead.z - next.z * ahead.x) * 6);
    });
  }
  const across = (z = 1.5, heights = [3, 5]) => { const way = either(1, -1), [l, r] = sides(z), half = (r - l) / 2 + 1.4, mid = (l + r) / 2; return many(6, (i) => v3(mid + way * half * (i / 2.5 - 1), between(...heights), z + between(-0.7, 0.9))); };
  const extrude = (shape, depth, bevel = 0) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 14 }).rotateX(-Math.PI / 2);
  const outline = (points) => new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const picture = (w, h, draw) => { const c = Object.assign(document.createElement("canvas"), { width: w, height: h }); draw(c.getContext("2d"), w, h); const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4; return map; };
  const flatDown = new THREE.Quaternion();

  /** A disc set spinning on its edge: slower and slower, lower and lower, then suddenly still. */
  async function spinDown(group, disc, r, thick, seconds) {
    const at = inFront(), holder = new THREE.Group().add(disc);
    group.add(holder);
    let turn = 0, before = 0;
    await still(seconds, (t) => {
      const tilt = (Math.PI / 2) * Math.pow(1 - t, 0.55) * (1 - 0.02 * Math.sin(t * 60)), dt = (t - before) * seconds;
      before = t;
      turn += dt * mix(9, 26, t * t) * (t < 0.99 ? 1 : 0.2);
      holder.position.set(at.x + Math.sin(t * 5) * 0.25, Math.sin(tilt) * r + thick / 2, at.z + Math.cos(t * 4) * 0.12);
      holder.rotation.y = turn;
      disc.rotation.x = tilt;
    });
    await wait(1.6);
    await fade(group);
  }
  function wingsOf(parent, colours, size, spots) {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.05); shape.bezierCurveTo(0.08, 0.24, 0.32, 0.30, 0.34, 0.18); shape.bezierCurveTo(0.35, 0.06, 0.2, 0.0, 0.14, -0.01);
    shape.bezierCurveTo(0.26, -0.05, 0.24, -0.24, 0.13, -0.24); shape.bezierCurveTo(0.05, -0.23, 0.02, -0.1, 0, -0.04);
    const flat = new THREE.ShapeGeometry(shape, 10), p = flat.attributes.position;
    flat.setAttribute("color", new THREE.BufferAttribute(new Float32Array(p.count * 3), 3));
    const inner = new THREE.Color(colours[0]), rim = new THREE.Color(colours[1]), c = new THREE.Color();
    for (let i = 0; i < p.count; i++) { c.copy(inner).lerp(rim, smooth(0.17, 0.32, Math.hypot(p.getX(i), p.getY(i)))); flat.attributes.color.setXYZ(i, c.r, c.g, c.b); }
    flat.rotateX(-Math.PI / 2);
    const paint = solid("#fff", { vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 });
    const right = mesh(parent, flat, paint), left = mesh(parent, flat, paint);
    left.scale.x = -1;
    if (spots) for (const w of [right, left]) mesh(w, new THREE.CircleGeometry(0.025, 12).rotateX(-Math.PI / 2), solid(spots), [0.24, 0.004, -0.17]).castShadow = false;
    parent.scale.setScalar(size);
    return (angle) => { right.rotation.z = angle; left.rotation.z = -angle; };
  }

  const table = {
    coinSpin: props(async (group) => {
      const r = 0.2, disc = new THREE.Group(), gold = metal(pick("#d8a648", "#c9c4bb", "#b46a3c"));
      mesh(disc, new THREE.CylinderGeometry(r, r, 0.026, 64), gold);
      for (const side of [1, -1]) { mesh(disc, new THREE.TorusGeometry(r * 0.88, 0.008, 6, 64).rotateX(Math.PI / 2), gold, [0, side * 0.013, 0]); mesh(disc, new THREE.CylinderGeometry(r * 0.42, r * 0.5, 0.006, 5), gold, [0, side * 0.014, 0]); }
      await spinDown(group, disc, r, 0.026, between(3.6, 5));
    }),
    marble: props(async (group) => {
      const r = 0.17, map = picture(256, 128, (x) => {
        x.fillStyle = pick("#0f3f4c", "#3d1640", "#0f4a2c"); x.fillRect(0, 0, 256, 128); x.lineWidth = 9; x.lineCap = "round";
        for (const c of ["#f3e9d2", "#e58a2e", "#7fd0e0"]) { x.strokeStyle = c; x.beginPath(); const o = between(0, 90); for (let i = 0; i <= 256; i += 8) x.lineTo(i, 64 + Math.sin(i / 40.7 + o) * 34); x.stroke(); }
      });
      const ball = mesh(group, new THREE.SphereGeometry(r, 40, 28), new THREE.MeshPhysicalMaterial({ map, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 5 }));
      await rollBy(ball, r);
    }),
    pingPong: props((group) => rollBy(mesh(group, new THREE.SphereGeometry(0.2, 32, 24), solid(pick("#f7f2e8", "#f39a2d"), { roughness: 0.42 })), 0.2, { hops: between(5, 7), seconds: between(3, 4) })),
    buttonRoll: props(async (group) => {
      // Comes in on its rim, circles once, and lies down
      const r = 0.19, hub = new THREE.Group(), horn = solid(pick("#5b3317", "#22303f", "#7a1f25"), { roughness: 0.3 });
      mesh(hub, new THREE.CylinderGeometry(r, r, 0.04, 48), horn); mesh(hub, new THREE.TorusGeometry(r * 0.93, 0.02, 8, 48).rotateX(Math.PI / 2), horn, [0, 0.018, 0]);
      for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) mesh(hub, new THREE.CylinderGeometry(0.022, 0.022, 0.046, 10), solid("#0c0705"), [x * 0.05, 0, z * 0.05]);
      const rim = new THREE.Group().add(hub), path = new THREE.Group().add(rim), way = either(1, -1), at = inFront(), [l, e] = sides(2.6), start = way > 0 ? l - 0.4 : e + 0.4;
      group.add(path);
      const roll = between(2, 2.6);
      await still(roll, (t) => { path.position.set(mix(start, at.x, ease.out(t) * 0.4 + t * 0.6), r, at.z); path.rotation.y = 0; rim.rotation.set(Math.PI / 2, 0, 0); hub.rotation.y = -(path.position.x / r) * way * way; });
      const c = at.clone(), R = 0.55;
      await still(2.2, (t) => {
        const a = t * TAU * 1.15, small = R * (1 - t * 0.75), lean = (Math.PI / 2) * (1 - Math.pow(t, 2.4));
        path.position.set(c.x + way * Math.sin(a) * small, Math.sin(lean) * r + 0.02, c.z - (1 - Math.cos(a)) * small);
        path.rotation.y = way * a; rim.rotation.x = lean; hub.rotation.y -= 0.12 * (1 - t);
      });
      await wait(1.5); await fade(group);
    }),
    pencilRoll: props(async (group) => {
      const pencil = new THREE.Group(), r = 0.07, wood = solid("#d9a868"), paint = solid(pick("#d8901c", "#8c1f1f", "#1f4d3a"), { roughness: 0.3, flatShading: true });
      const lay = [0, 0, Math.PI / 2];
      mesh(pencil, new THREE.CylinderGeometry(r, r, 1.5, 6), paint, null, lay); mesh(pencil, new THREE.CylinderGeometry(0.018, r, 0.17, 24), wood, [-0.835, 0, 0], lay);
      mesh(pencil, new THREE.CylinderGeometry(0.003, 0.018, 0.05, 12), solid("#26221f"), [-0.94, 0, 0], lay); mesh(pencil, new THREE.CylinderGeometry(r * 1.04, r * 1.04, 0.12, 24), metal("#c8a24a"), [0.8, 0, 0], lay);
      mesh(pencil, new THREE.CylinderGeometry(r, r, 0.12, 24), solid("#c97a72"), [0.91, 0, 0], lay);
      group.add(pencil);
      const at = inFront(), way = either(-1, 1), z0 = 4.6;
      pencil.rotation.order = "YXZ"; pencil.rotation.y = between(-0.3, 0.3) * way;
      await still(2.4, (t) => { const go = ease.out(t), z = mix(z0, at.z - 0.2, go), a = (z0 - z) / r; pencil.position.set(at.x, r * (0.93 + 0.07 * Math.abs(Math.cos(a * 3))), z); pencil.rotation.x = -a; });
      const from = pencil.rotation.x; // rocks back a facet before it's still
      await still(0.8, (t) => { pencil.rotation.x = from + Math.sin(t * 9) * 0.18 * (1 - t); });
      await wait(2); await fade(group);
    }),
    dice: props(async (group) => {
      const face = (n) => picture(96, 96, (x) => { x.fillStyle = "#efe6d3"; x.fillRect(0, 0, 96, 96); x.fillStyle = n === 1 ? "#a01c1c" : "#1b1512"; const s = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }[n]; for (const k of s) { x.beginPath(); x.arc(24 + (k % 3) * 24, 24 + Math.floor(k / 3) * 24, n === 1 ? 12 : 9, 0, 7); x.fill(); } });
      const skins = [1, 6, 2, 5, 3, 4].map((n) => solid("#fff", { map: face(n), roughness: 0.25 })), s = 0.3, cube = new THREE.BoxGeometry(s, s, s, 1, 1, 1);
      const first = thrown();
      await Promise.all([0, 1].map((i) => {
        const die = mesh(group, cube, skins), quarter = () => Math.floor(Math.random() * 4) * Math.PI / 2;
        const rest = new THREE.Quaternion().setFromEuler(new THREE.Euler(quarter(), 0, quarter())).premultiply(new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), between(-0.7, 0.7)));
        return toss(die, { ...first, from: first.from.clone().add(v3(i * 0.55, i * 0.3, i * 0.45)), v: first.v.map((a) => a * (1 + i * 0.12)), spin: first.spin.map((a) => a * (1.3 - i * 0.6)), floor: s / 2, bounce: 0.38, slide: 3, seconds: 3, rest });
      }));
      await wait(1.8); await fade(group);
    }),
    playingCard: props(async (group) => {
      const red = Math.random() < 0.5, front = picture(256, 356, (x) => {
        x.fillStyle = "#f6f0e2"; x.fillRect(0, 0, 256, 356); x.fillStyle = red ? "#a81e22" : "#1a1614";
        const heart = (cx, cy, s, flip) => { x.save(); x.translate(cx, cy); x.scale(s, flip ? -s : s); x.beginPath(); if (red) { x.moveTo(0, 40); x.bezierCurveTo(-60, -5, -30, -50, 0, -18); x.bezierCurveTo(30, -50, 60, -5, 0, 40); } else { x.moveTo(0, -45); x.bezierCurveTo(60, 0, 30, 40, 4, 16); x.lineTo(14, 46); x.lineTo(-14, 46); x.lineTo(-4, 16); x.bezierCurveTo(-30, 40, -60, 0, 0, -45); } x.fill(); x.restore(); };
        heart(128, 178, 1.5); heart(30, 44, 0.42); heart(226, 312, 0.42, true);
      });
      const back = picture(128, 178, (x) => { x.fillStyle = "#f6f0e2"; x.fillRect(0, 0, 128, 178); x.fillStyle = "#6d1b22"; x.fillRect(8, 8, 112, 162); x.strokeStyle = "#e4c9a4"; for (let i = -180; i < 180; i += 11) { x.beginPath(); x.moveTo(i, 8); x.lineTo(i + 162, 170); x.moveTo(i + 162, 8); x.lineTo(i, 170); x.stroke(); } x.strokeRect(8, 8, 112, 162); });
      const card = new THREE.Group(), flat = new THREE.PlaneGeometry(0.63, 0.88, 1, 6);
      mesh(card, flat.clone().rotateX(-Math.PI / 2), solid("#fff", { map: front, roughness: 0.4 })); mesh(card, flat.rotateX(Math.PI / 2), solid("#fff", { map: back, roughness: 0.4 }), [0, -0.004, 0]);
      group.add(card);
      const at = inFront(), way = either(-1, 1), [l, e] = sides(2.6), from = way > 0 ? l - 1 : e + 1, turns = between(5, 8) * way, face = between(-0.4, 0.4);
      await still(1.7, (t) => { // dealt across the table, skimming it, then flipped over
        const g = ease.out(t);
        card.position.set(mix(from, at.x, g), 0.015 + 0.5 * (1 - g) ** 1.5, at.z); card.rotation.set(Math.PI, face + turns * (1 - g), 0.12 * (1 - g), "YXZ");
      });
      await wait(0.5);
      await tween(0.6, (t) => { card.position.y = 0.015 + Math.sin(t * Math.PI) * 0.42; card.rotation.z = Math.PI * t; });
      await wait(2.4); await fade(group);
    }),
    guitarPick: props(async (group) => {
      const shape = new THREE.Shape(); shape.moveTo(0, -0.17); shape.bezierCurveTo(0.08, -0.13, 0.19, 0.06, 0.15, 0.12); shape.bezierCurveTo(0.09, 0.17, -0.09, 0.17, -0.15, 0.12); shape.bezierCurveTo(-0.19, 0.06, -0.08, -0.13, 0, -0.17);
      const thing = mesh(group, extrude(shape, 0.012, 0.004), new THREE.MeshPhysicalMaterial({ color: pick("#7a3512", "#0f5a63", "#c9b892"), roughness: 0.15, clearcoat: 1, envMapIntensity: 3 }));
      await toss(thing, { ...thrown(), floor: 0.02, bounce: 0.35, seconds: 2.8, rest: flatDown }); await wait(1.8); await fade(group);
    }),
    toyCar: props(async (group, clock) => {
      const car = new THREE.Group(), paint = new THREE.MeshPhysicalMaterial({ color: pick("#a81c1c", "#1d4f72", "#d99a1f", "#2c5a3c"), roughness: 0.25, clearcoat: 1, metalness: 0.2, envMapIntensity: 3 }), chrome = metal("#cfcac2");
      const body = outline([[-0.55, 0.12], [-0.55, 0.24], [-0.36, 0.29], [-0.22, 0.44], [0.12, 0.45], [0.26, 0.3], [0.52, 0.26], [0.56, 0.12]]);
      const shell = new THREE.ExtrudeGeometry(body, { depth: 0.34, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.05, bevelSegments: 4, curveSegments: 8 }); shell.translate(0, 0, -0.17);
      mesh(car, shell, paint);
      const glass = new THREE.ExtrudeGeometry(outline([[-0.29, 0.31], [-0.19, 0.41], [0.10, 0.42], [0.20, 0.31]]), { depth: 0.46, bevelEnabled: false }); glass.translate(0, 0, -0.23);
      mesh(car, glass, solid("#141a1f", { roughness: 0.08, envMapIntensity: 4 }));
      for (const x of [-0.58, 0.6]) mesh(car, new THREE.BoxGeometry(0.03, 0.05, 0.42), chrome, [x, 0.15, 0]);
      const wheels = many(4, (i) => { const w = new THREE.Group(); mesh(w, new THREE.CylinderGeometry(0.12, 0.12, 0.09, 28).rotateX(Math.PI / 2), solid("#141210", { roughness: 0.9 })); mesh(w, new THREE.CylinderGeometry(0.06, 0.06, 0.1, 6).rotateX(Math.PI / 2), chrome); w.position.set(i % 2 ? 0.33 : -0.33, 0.12, i < 2 ? 0.2 : -0.2); car.add(w); return w; });
      group.add(car);
      const way = either(1, -1), z = between(2.3, 2.9), [l, e] = sides(z), stopAt = Math.random() < 0.5 ? between(0.4, 0.6) : 0;
      car.scale.x = 1; car.rotation.y = way > 0 ? 0 : Math.PI;
      await still(stopAt ? 5 : 3.6, (t) => {
        const g = stopAt ? (t < 0.4 ? ease.out(t / 0.4) * stopAt : t < 0.6 ? stopAt : stopAt + ease.in((t - 0.6) / 0.4) * (1 - stopAt)) : t;
        const x = way > 0 ? mix(l - 1, e + 1, g) : mix(e + 1, l - 1, g);
        for (const w of wheels) w.rotation.z = -(x * way) / 0.12;
        car.position.set(x, Math.sin(clock.time * 40) * 0.003, z);
      });
    }),
    spinningTop: props(async (group) => {
      const top = new THREE.Group(), profile = [[0, 0], [0.02, 0.03], [0.06, 0.1], [0.27, 0.26], [0.29, 0.31], [0.24, 0.36], [0.05, 0.4], [0.035, 0.6], [0, 0.61]].map(([r, y]) => new THREE.Vector2(r, y));
      const map = picture(8, 128, (x) => { ["#c08a4a", "#9e2a20", "#e6cf9f", "#1f4a58", "#c08a4a"].forEach((c, i) => { x.fillStyle = c; x.fillRect(0, i * 26, 8, 26); }); });
      mesh(top, new THREE.LatheGeometry(profile, 48), new THREE.MeshPhysicalMaterial({ map, roughness: 0.3, clearcoat: 0.8, envMapIntensity: 2.5 })); mesh(top, new THREE.SphereGeometry(0.025, 8, 8), metal("#d8b060"), [0.2, 0.33, 0]);
      const lean = new THREE.Group().add(top); group.add(lean);
      const at = inFront(), seconds = between(6, 8);
      let turn = 0, sway = 0, before = 0;
      await still(seconds, (t) => {
        const dt = (t - before) * seconds; before = t;
        turn += dt * mix(34, 5, t * t); sway += dt * mix(1.6, 7, t * t);
        const tilt = 0.05 + 0.24 * t ** 3 + smooth(0.93, 1, t) * 0.95, drop = Math.min(1, t * 14);
        lean.position.set(at.x + Math.cos(t * 7) * 0.35, 0.9 * (1 - drop) ** 2, at.z + Math.sin(t * 6) * 0.2);
        lean.rotation.set(Math.cos(sway) * tilt, 0, Math.sin(sway) * tilt); top.rotation.y = turn;
      });
      const flat = lean.rotation.clone();
      await still(1.1, (t) => { top.rotation.y += 0.09 * (1 - t); lean.rotation.y = flat.y + Math.sin(t * 5) * 0.4 * (1 - t); });
      await wait(1.2); await fade(group);
    }),
    dominoes: props(async (group) => {
      const count = 9, gap = 0.36, h = 0.64, thick = 0.12, way = either(1, -1), at = inFront(), start = at.x - way * gap * (count - 1) / 2;
      const map = picture(64, 128, (x) => { x.fillStyle = "#181310"; x.fillRect(0, 0, 64, 128); x.fillStyle = "#e9dcc0"; x.fillRect(8, 63, 48, 2); for (const [a, b] of [[18, 18], [46, 46], [32, 32], [18, 82], [46, 110], [46, 82], [18, 110]]) { x.beginPath(); x.arc(a, b, 5, 0, 7); x.fill(); } });
      const black = solid("#181310", { roughness: 0.2 }), printed = solid("#fff", { map, roughness: 0.2 });
      const stones = many(count, (i) => { // each turns about its lower far edge
        const hinge = new THREE.Group(), stone = mesh(hinge, new THREE.BoxGeometry(thick, h, 0.32), [printed, printed, black, black, black, black], [-way * thick / 2, h / 2, 0]);
        hinge.position.set(start + way * (i * gap + thick / 2), 0, at.z); hinge.scale.y = 0.001; stone.castShadow = true; group.add(hinge); return hinge;
      });
      await still(1.6, (t) => stones.forEach((s, i) => { const k = smooth(i / 12, i / 12 + 0.25, t); s.position.y = (1 - k) * 2.4; s.scale.y = k > 0 ? 1 : 0.001; s.visible = k > 0; }));
      await wait(0.8);
      const lie = Math.asin(Math.min(1, thick / gap)), down = Math.PI / 2;
      await still(1.9, (t) => stones.forEach((s, i) => { const k = Math.min(1, Math.max(0, t * 1.9 - i * 0.12) / 0.34); s.rotation.z = -way * (i === count - 1 ? down : down - lie) * k * k; }));
      await wait(1.6); await fade(group);
    }),
    rollingRecord: props(async (group) => {
      // Somebody's old seven-inch single, making a break for it
      const r = 0.87, disc = new THREE.Group(), map = picture(256, 256, (x) => { x.fillStyle = "#100e0e"; x.fillRect(0, 0, 256, 256); x.strokeStyle = "rgb(70 64 60 / .5)"; for (let i = 62; i < 124; i += 3) { x.beginPath(); x.arc(128, 128, i, 0, 7); x.stroke(); } x.fillStyle = pick("#b5341f", "#1d5a6b", "#d49a2a"); x.beginPath(); x.arc(128, 128, 54, 0, 7); x.fill(); x.fillStyle = "#f0e2c4"; x.fillRect(90, 96, 76, 7); x.fillRect(100, 150, 56, 4); x.fillStyle = "#000"; x.beginPath(); x.arc(128, 128, 22, 0, 7); x.fill(); });
      const side = solid("#fff", { map, roughness: 0.35, envMapIntensity: 2 });
      mesh(disc, new THREE.CylinderGeometry(r, r, 0.02, 90).rotateX(Math.PI / 2), [solid("#0c0b0b"), side, side]);
      group.add(disc); disc.rotation.order = "YXZ"; disc.rotation.y = between(-0.35, 0.35);
      const way = either(1, -1), z = 2.7, [l, e] = sides(z);
      await still(between(3.4, 4.4), (t) => { const x = way > 0 ? mix(l - 1, e + 1, t) : mix(e + 1, l - 1, t); disc.position.set(x, r, z + Math.sin(t * 6) * 0.15); disc.rotation.x = Math.sin(t * 9) * 0.1; disc.rotation.z = -x / r; });
    }),
    paperBall: props(async (group) => {
      const rough = new THREE.IcosahedronGeometry(0.26, 3), p = rough.attributes.position, seen = new Map();
      for (let i = 0; i < p.count; i++) { const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(3)).join(); if (!seen.has(key)) seen.set(key, between(0.78, 1.12)); const k = seen.get(key); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); }
      rough.computeVertexNormals();
      const ball = mesh(group, rough, solid("#ede2cb", { roughness: 0.95, flatShading: true }));
      await toss(ball, { ...thrown(), floor: 0.22, bounce: 0.36, slide: 1.5, seconds: 3.2 }); await wait(1.6); await fade(group);
    }),
    ladybird: props(async (group, clock) => {
      const bug = new THREE.Group(), red = new THREE.MeshPhysicalMaterial({ color: "#b3170f", roughness: 0.2, clearcoat: 1, envMapIntensity: 3 }), black = solid("#0d0a09", { roughness: 0.3 });
      const half = new THREE.SphereGeometry(0.1, 24, 16, 0, Math.PI, 0, Math.PI / 2), wings = [1, -1].map((side) => { const w = new THREE.Group(); mesh(w, half, red, null, [0, side > 0 ? Math.PI / 2 : -Math.PI / 2, 0]).scale.set(1.25, 0.85, 1); for (const [x, z] of [[0.035, -0.05], [0.06, 0.02], [0.03, 0.07]]) mesh(w, new THREE.SphereGeometry(0.016, 8, 6), black, [side * x, 0.075 - x * 0.35, z]); bug.add(w); return w; });
      mesh(bug, new THREE.SphereGeometry(0.045, 16, 12), black, [0, 0.03, -0.12]); mesh(bug, new THREE.SphereGeometry(0.085, 16, 8), black, [0, 0.02, 0]).scale.y = 0.4;
      const legs = many(6, (i) => mesh(bug, new THREE.CylinderGeometry(0.005, 0.005, 0.1, 5), black, [(i % 2 ? 1 : -1) * 0.1, 0.02, -0.07 + Math.floor(i / 2) * 0.07], [0, 0, (i % 2 ? 1 : -1) * 1.1]));
      group.add(bug); bug.scale.setScalar(1.15);
      const from = inFront(), way = either(-1, 1), a0 = between(-0.4, 0.4);
      await fadeIn(bug, 0.5, from);
      await still(5.5, (t) => {
        const go = t < 0.45 ? t : t < 0.6 ? 0.45 : t - 0.15, walk = go !== 0.45;
        bug.position.set(from.x + way * go * 2, 0.02, from.z + Math.sin(go * 6) * 0.25); bug.rotation.y = -way * Math.PI / 2 + Math.cos(go * 6) * -way * 0.6 + a0 * 0.2;
        legs.forEach((leg, i) => { leg.rotation.y = walk ? Math.sin(clock.time * 26 + (i % 2) * Math.PI + i) * 0.5 : 0; });
      });
      const at = bug.position.clone(), up = bug.rotation.y;
      await tween(0.4, (t) => wings.forEach((w, i) => { w.rotation.z = (i ? 1 : -1) * t * -0.9; w.rotation.y = (i ? 1 : -1) * t * -0.5; }), ease.soft);
      await tween(2, (t) => { bug.position.set(at.x + way * t * 3.5, at.y + t * 7, at.z + t * 1.5); bug.rotation.y = up + Math.sin(t * 7) * 0.3; bug.rotation.x = 0.5 * Math.min(1, t * 4); wings.forEach((w, i) => { w.rotation.z = (i ? 1 : -1) * -(0.9 + Math.sin(clock.time * 70) * 0.25); }); }, ease.in);
    }),
    ants: props(async (group, clock) => {
      const black = solid("#1c0f0a", { roughness: 0.3 }), crumb = solid("#e4c48c", { roughness: 1, flatShading: true }), ball = new THREE.SphereGeometry(0.028, 10, 8);
      const way = either(1, -1), z0 = between(2.3, 2.9), [l, e] = sides(2.6);
      const row = many(9, (i) => { const ant = new THREE.Group(); mesh(ant, ball, black, [0, 0.03, 0.055]).scale.set(1, 0.9, 1.5); mesh(ant, ball, black, [0, 0.03, 0]).scale.set(0.6, 0.6, 1); mesh(ant, ball, black, [0, 0.032, -0.05]).scale.set(0.85, 0.75, 0.9); for (let k = 0; k < 6; k++) mesh(ant, new THREE.CylinderGeometry(0.003, 0.003, 0.09, 4), black, [(k % 2 ? 1 : -1) * 0.035, 0.022, -0.03 + Math.floor(k / 2) * 0.03], [0, 0, (k % 2 ? 1 : -1) * 1]); if (i % 3 === 1) mesh(ant, new THREE.IcosahedronGeometry(0.045, 0), crumb, [0, 0.085, -0.04]); group.add(ant); ant.scale.setScalar(1.3); return ant; });
      const line = (x) => z0 + Math.sin(x * 1.3) * 0.18;
      await still(13, (t) => row.forEach((ant, i) => { const s = mix(-0.5, e - l + 3.6, t) - i * 0.33 + Math.sin(clock.time * 2 + i * 2) * 0.03, x = way > 0 ? l + s : e - s; ant.position.set(x, 0.004 * Math.abs(Math.sin(clock.time * 24 + i)), line(x)); ant.rotation.y = -way * Math.PI / 2 + Math.sin(clock.time * 9 + i) * 0.12; ant.children.forEach((leg, k) => { if (k > 2 && k < 9) leg.rotation.y = Math.sin(clock.time * 30 + k * 2 + i) * 0.5; }); }));
    }),
    clockworkMouse: props(async (group, clock) => {
      const mouse = new THREE.Group(), tin = new THREE.MeshPhysicalMaterial({ color: "#7c7f86", metalness: 0.5, roughness: 0.32, clearcoat: 0.8, envMapIntensity: 3 }), pink = solid("#c77e78"), brass = metal("#d2a24a");
      const body = mesh(mouse, new THREE.SphereGeometry(0.24, 32, 24), tin, [0, 0.2, 0]); body.scale.set(0.8, 0.8, 1.5);
      const nose = mesh(mouse, new THREE.ConeGeometry(0.14, 0.24, 24).rotateX(-Math.PI / 2), tin, [0, 0.17, -0.4]); mesh(mouse, new THREE.SphereGeometry(0.028, 10, 8), pink, [0, 0.17, -0.52]); nose.castShadow = true;
      for (const s of [1, -1]) { mesh(mouse, new THREE.CylinderGeometry(0.1, 0.1, 0.012, 24).rotateX(Math.PI / 2), pink, [s * 0.13, 0.4, -0.16], [-0.3, 0, 0]); mesh(mouse, new THREE.SphereGeometry(0.022, 8, 8), solid("#0a0808", { roughness: 0.1 }), [s * 0.085, 0.24, -0.4]); mesh(mouse, new THREE.CylinderGeometry(0.07, 0.07, 0.05, 18).rotateZ(Math.PI / 2), solid("#221c18"), [s * 0.17, 0.07, 0.02]); }
      const key = new THREE.Group(); mesh(key, new THREE.CylinderGeometry(0.014, 0.014, 0.16, 8), brass); for (const s of [1, -1]) mesh(key, new THREE.TorusGeometry(0.055, 0.014, 8, 20), brass, [s * 0.055, 0.1, 0]); key.position.set(0, 0.46, 0.08); mouse.add(key);
      const tail = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v3(0, 0.12, 0.34), v3(0.08, 0.05, 0.6), v3(-0.06, 0.05, 0.85), v3(0.04, 0.08, 1.1)]), 24, 0.014, 6); mesh(mouse, tail, pink);
      group.add(mouse);
      const way = either(1, -1), [l, e] = sides(2.6);
      let x = way > 0 ? l - 1.2 : e + 1.2; const z = between(2.3, 2.8);
      const end = way > 0 ? e + 1.4 : l - 1.4, start = x;
      for (const part of [0.38, 0.7, 1]) { // runs, stops, thinks, runs
        const from = x, to = mix(start, end, part);
        await tween(1.5, (t) => { x = mix(from, to, t); mouse.position.set(x, Math.abs(Math.sin(clock.time * 34)) * 0.012, z + Math.sin(x) * 0.12); mouse.rotation.y = -way * Math.PI / 2 + Math.sin(clock.time * 20) * 0.05; key.rotation.y = -clock.time * 5; }, ease.soft);
        if (part < 1) await still(between(0.4, 1), (t) => { mouse.rotation.y = -way * Math.PI / 2 + Math.sin(t * TAU) * 0.35; });
      }
    }),
    jigsawPiece: props(async (group) => {
      const s = new THREE.Shape(), k = 0.22; s.moveTo(-k, -k); s.lineTo(-0.05, -k); s.bezierCurveTo(-0.1, -k - 0.12, 0.1, -k - 0.12, 0.05, -k); s.lineTo(k, -k); s.lineTo(k, -0.05); s.bezierCurveTo(k - 0.12, -0.1, k - 0.12, 0.1, k, 0.05); s.lineTo(k, k); s.lineTo(0.05, k); s.bezierCurveTo(0.1, k + 0.12, -0.1, k + 0.12, -0.05, k); s.lineTo(-k, k); s.lineTo(-k, 0.05); s.bezierCurveTo(-k + 0.12, 0.1, -k + 0.12, -0.1, -k, -0.05); s.lineTo(-k, -k);
      const thing = mesh(group, extrude(s, 0.05, 0.006), [solid(pick("#3f7f93", "#c97b3a", "#6f8f45"), { roughness: 0.5 }), solid("#a98c63", { roughness: 0.95 })]);
      await toss(thing, { ...thrown(), floor: 0.01, bounce: 0.3, slide: 3.4, seconds: 2.6, rest: new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), between(0, 6)) }); await wait(2); await fade(group);
    }),
    keyDrop: props(async (group) => {
      const key = new THREE.Group(), old = metal(pick("#b08a4a", "#8d8a86"), 0.42), lay = [0, 0, Math.PI / 2];
      mesh(key, new THREE.CylinderGeometry(0.03, 0.03, 0.7, 14), old, [0.1, 0, 0], lay); mesh(key, new THREE.TorusGeometry(0.13, 0.03, 10, 32).rotateX(Math.PI / 2), old, [-0.37, 0, 0]); mesh(key, new THREE.TorusGeometry(0.036, 0.016, 8, 18).rotateY(Math.PI / 2), old, [-0.18, 0, 0]);
      for (const [x, d] of [[0.42, 0.15], [0.32, 0.11]]) mesh(key, new THREE.BoxGeometry(0.05, 0.03, d), old, [x, 0, d / 2]);
      group.add(key);
      await toss(key, { ...thrown(), floor: 0.035, bounce: 0.34, slide: 3, seconds: 2.6, rest: new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), between(0, 6)) }); await wait(1.8); await fade(group);
    }),
    woolBall: props(async (group) => {
      const ball = new THREE.Group(), wool = solid(pick("#a83a3a", "#3d6b7a", "#c98f3a"), { roughness: 1 }), r = 0.4;
      mesh(ball, new THREE.SphereGeometry(r * 0.93, 24, 18), wool);
      for (let i = 0; i < 26; i++) mesh(ball, new THREE.TorusGeometry(r * 0.94, 0.028, 6, 40), wool, null, [between(0, 6), between(0, 6), between(0, 6)]);
      group.add(ball);
      const thread = mesh(group, new THREE.BoxGeometry(1, 0.022, 0.022), wool), z = between(2.4, 2.8), way = either(1, -1), [l, e] = sides(z), start = way > 0 ? l - 0.6 : e + 0.6;
      let before = start;
      await still(4.6, (t) => { const x = mix(start, way > 0 ? e + 0.7 : l - 0.7, t); ball.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(v3(0, 0, 1), -(x - before) / r)); before = x; ball.position.set(x, r, z); thread.position.set((start + x) / 2, 0.012, z); thread.scale.x = Math.max(0.01, Math.abs(x - start)); });
      const long = thread.scale.x; // and the loose end follows it out
      await tween(1.4, (t) => { thread.scale.x = Math.max(0.01, long * (1 - t)); thread.position.x = before - way * long * (1 - t) / 2; }, ease.in);
    })
  };
  /** Appears where it stands. */
  async function fadeIn(thing, seconds, at) {
    if (at) thing.position.copy(at);
    const materials = new Set();
    thing.traverse((part) => [].concat(part.material || []).forEach((m) => materials.add(m)));
    materials.forEach((m) => { m.transparent = true; });
    await still(seconds, (t) => materials.forEach((m) => { m.opacity = t; }));
    materials.forEach((m) => { m.transparent = false; m.needsUpdate = true; });
  }
  /** Lots of one light thing coming down slowly. */
  async function drift(group, count, { make, fall = [4, 7], sway = 0.7, turn = 3, lie = [2, 4], spread = 3.5, high = [5.5, 7] }) {
    const [l, r] = sides(2);
    await Promise.all(many(count, async () => {
      const thing = make(), land = v3(between(l + 0.5, r - 0.5), 0.03, between(1.95, 3.3)), up = between(...high), seed = between(0, 6), turns = between(-turn, turn), side = between(-1.5, 1.5);
      thing.visible = false; group.add(thing);
      await wait(between(0.02, spread));
      thing.visible = true;
      await still(between(...fall), (t) => {
        const loose = 1 - smooth(0.86, 1, t);
        thing.position.set(land.x + side * (1 - t) + Math.sin(t * 11 + seed) * sway * loose, land.y + up * (1 - t), land.z + Math.cos(t * 8 + seed) * sway * 0.3 * loose);
        thing.rotation.set(Math.sin(t * 12 + seed) * 0.9 * loose, seed + turns * t, Math.cos(t * 9.7 + seed) * 0.9 * loose);
      });
      await wait(between(...lie));
      await fade(thing, 1.2);
      thing.visible = false;
    }));
  }

  const air = {
    feather: props(async (group) => {
      const map = picture(128, 384, (x) => {
        const c = pick("235 226 212", "120 104 92", "200 176 146"); x.lineCap = "round";
        for (let i = 0; i < 150; i++) { const f = i / 150, y = 20 + f * 300, w = 46 * Math.sin(Math.PI * Math.min(1, f * 0.92 + 0.06)) ** 0.7 * (i % 31 === 7 ? 0.7 : 1); for (const s of [1, -1]) { x.strokeStyle = `rgb(${c} / .8)`; x.lineWidth = 2; x.beginPath(); x.moveTo(64, y + 14); x.quadraticCurveTo(64 + s * w * 0.6, y + 4, 64 + s * w, y - 16); x.stroke(); } }
        x.strokeStyle = "#f4ead8"; x.lineWidth = 3; x.beginPath(); x.moveTo(64, 14); x.lineTo(66, 378); x.stroke();
      });
      const flat = new THREE.PlaneGeometry(0.42, 1.25, 4, 12), p = flat.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, p.getY(i) ** 2 * 0.28 - Math.abs(p.getX(i)) * 0.3); flat.rotateX(-Math.PI / 2); flat.computeVertexNormals();
      const thing = mesh(group, flat, solid("#fff", { map, alphaTest: 0.25, side: THREE.DoubleSide, roughness: 0.9 })), at = inFront(), seed = between(0, 6);
      await still(between(6.5, 8.5), (t) => { const s = Math.sin(t * 17 + seed), k = 1 - smooth(0.9, 1, t); thing.position.set(at.x + s * 1.1 * k, 0.05 + 6.4 * (1 - t) + Math.cos(t * 34 + seed * 2) * 0.12 * k, at.z); thing.rotation.set(0.15 * k, seed + t * 2.4, -s * 0.55 * k - Math.cos(t * 17 + seed) * 0.25 * k); });
      await wait(2.2); await fade(group);
    }),
    petals: props(async (group) => {
      const s = new THREE.Shape(); s.moveTo(0, -0.13); s.bezierCurveTo(0.14, -0.06, 0.12, 0.12, 0.02, 0.13); s.lineTo(0, 0.1); s.lineTo(-0.02, 0.13); s.bezierCurveTo(-0.12, 0.12, -0.14, -0.06, 0, -0.13);
      const flat = new THREE.ShapeGeometry(s, 8), p = flat.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, (p.getX(i) ** 2 + p.getY(i) ** 2) * 2.4); flat.rotateX(-Math.PI / 2); flat.computeVertexNormals();
      const hues = pick(["#f2c3cc", "#f7dbdf", "#e8a9b7"], ["#f6efe0", "#efe2c8"], ["#b3202c", "#8e1420"]);
      await drift(group, between(11, 17), { make: () => { const m = mesh(new THREE.Group(), flat, solid(pick(...hues), { side: THREE.DoubleSide, roughness: 0.75 })); m.scale.setScalar(between(0.8, 1.3)); return m; } });
    }),
    paperCrane: props(async (group, clock) => {
      const crane = new THREE.Group(), paper = solid(pick("#c8382e", "#e9ddc3", "#2f6f82", "#d79a34"), { side: THREE.DoubleSide, flatShading: true, roughness: 0.85 });
      const tri = (parent, points) => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(points.flat(), 3)); g.computeVertexNormals(); return mesh(parent, g, paper); };
      tri(crane, [[0, 0.1, -0.2], [0.1, -0.05, 0], [0, 0.1, 0.2], [0, 0.1, -0.2], [0, 0.1, 0.2], [-0.1, -0.05, 0], [0, 0.1, 0.2], [0.1, -0.05, 0], [-0.1, -0.05, 0], [0, 0.1, -0.2], [-0.1, -0.05, 0], [0.1, -0.05, 0]]);
      tri(crane, [[0, 0.02, -0.12], [0.03, 0.05, -0.1], [0, 0.46, -0.5], [0, 0.46, -0.5], [-0.03, 0.05, -0.1], [0, 0.02, -0.12], [0, 0.46, -0.5], [0.015, 0.43, -0.46], [0, 0.34, -0.64]]); tri(crane, [[0.04, 0.03, 0.1], [0, 0.42, 0.62], [-0.04, 0.03, 0.1]]);
      const wings = [1, -1].map((s) => { const w = new THREE.Group(); tri(w, [[0, 0.06, -0.17], [s * 0.72, 0.1, 0.02], [0, 0.06, 0.17]]); crane.add(w); return w; });
      group.add(crane); crane.scale.setScalar(1.15);
      await fly(crane, across(1.6, [2.8, 4.6]), between(5.5, 7), (t, bank) => { const f = Math.sin(clock.time * 9); wings[0].rotation.z = 0.25 + f * 0.5; wings[1].rotation.z = -wings[0].rotation.z; crane.position.y -= f * 0.05; crane.rotateZ(bank * 0.4); });
    }),
    confetti: props(async (group) => {
      const flat = new THREE.PlaneGeometry(0.13, 0.19).rotateX(-Math.PI / 2), hues = ["#d8432f", "#e8b63a", "#2f8fa3", "#e9dfc9", "#b0568a"].map((c) => solid(c, { side: THREE.DoubleSide, roughness: 0.45 }));
      const [l, r] = sides(2), parts = many(90, () => { const m = mesh(group, flat, pick(...hues)); m.userData = { x: between(l, r), y: between(5.5, 9.5), z: between(0.6, 3.3), fall: between(1.3, 2.3), a: between(0, 6), w: between(4, 9), s: between(-3, 3) }; return m; });
      const seconds = 7.5;
      await still(seconds, (t) => parts.forEach((m) => { const c = m.userData, time = t * seconds, y = c.y - time * c.fall, floor = c.z > 1.9 ? 0.02 : -5; if (y <= floor) { m.position.y = floor; m.rotation.x *= 0.7; m.rotation.z *= 0.7; return; } m.position.set(c.x + Math.sin(time * 2 + c.a) * 0.25, y, c.z); m.rotation.set(time * c.w, time * c.s, Math.sin(time * 3 + c.a)); }));
      await wait(1.5); await fade(group, 1.6);
    }),
    butterfly: props(async (group, clock) => {
      const bug = new THREE.Group(), kind = pick(["#e07a18", "#1d0e08", "#f4e2bd"], ["#4f8fd0", "#0e1a35", "#dcecff"], ["#f1e3b4", "#8f7a3c", null]), flap = wingsOf(bug, kind, 1.25, kind[2]);
      mesh(bug, new THREE.CapsuleGeometry(0.018, 0.2, 4, 8).rotateX(Math.PI / 2), solid("#1d1410"));
      group.add(bug);
      const beat = () => flap(0.35 + Math.sin(clock.time * 15) * 0.95), [l, r] = sides(2), way = either(1, -1), side = way > 0 ? l - 1 : r + 1, rest = inFront({ y: 0.06 });
      const jitter = () => { bug.position.y += Math.sin(clock.time * 15) * 0.05 + Math.sin(clock.time * 3.1) * 0.16; bug.position.x += Math.sin(clock.time * 2.3) * 0.12; };
      await fly(bug, [v3(side, 4.4, 1), v3(mix(side, rest.x, 0.4), 2.6, 2), v3(mix(side, rest.x, 0.75), 3.2, 2.6), rest.clone().add(v3(0, 0.7, 0.2)), rest], 5, (t) => { beat(); if (t < 0.9) jitter(); });
      await still(3, () => { flap(0.75 + Math.sin(clock.time * 1.7) * 0.6); });
      await fly(bug, [rest, rest.clone().add(v3(way * 0.8, 1.6, -0.3)), v3(rest.x + way * 2.4, 3.2, 1.6), v3(way > 0 ? r + 1.4 : l - 1.4, 5.4, 1)], 3.6, () => { beat(); });
    }),
    balloon: props(async (group, clock) => {
      const b = new THREE.Group(), skin = new THREE.MeshPhysicalMaterial({ color: pick("#b81f24", "#2b6fa0", "#d99b2b", "#8a4fa0"), roughness: 0.18, clearcoat: 1, transparent: true, opacity: 0.93, envMapIntensity: 3.5 });
      const shape = [[0, -0.86], [0.04, -0.82], [0.2, -0.62], [0.48, -0.2], [0.62, 0.2], [0.55, 0.55], [0.3, 0.8], [0, 0.88]].map(([r, y]) => new THREE.Vector2(r, y));
      mesh(b, new THREE.LatheGeometry(new THREE.SplineCurve(shape).getPoints(40), 48), skin); mesh(b, new THREE.ConeGeometry(0.06, 0.08, 14), skin, [0, -0.89, 0]);
      const string = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(25 * 3), 3)), line = new THREE.Line(string, new THREE.LineBasicMaterial({ color: "#cfc3b0" })); line.frustumCulled = false; b.add(line); group.add(b);
      const [l, r] = sides(1.2), x = between(l + 1.2, r - 1.2);
      clock.step = (_, time) => { const p = string.attributes.position; for (let i = 0; i < 25; i++) p.setXYZ(i, Math.sin(i * 0.35 - time * 2.4) * 0.007 * i, -0.92 - i * 0.075, Math.cos(i * 0.3 - time * 1.7) * 0.004 * i); p.needsUpdate = true; };
      await still(between(8, 10), (t) => { b.position.set(x + Math.sin(t * 6) * 0.45, mix(-1.6, 9.8, t), 1.2); b.rotation.set(Math.sin(t * 7) * 0.05, t, Math.cos(t * 6) * -0.09); });
    }),
    dandelion: props(async (group) => {
      const map = picture(96, 128, (x) => { x.strokeStyle = "rgb(255 250 238 / .8)"; x.lineWidth = 1.2; x.lineCap = "round"; for (let i = 0; i < 26; i++) { const a = -Math.PI / 2 + (i / 25 - 0.5) * 2.7; x.beginPath(); x.moveTo(48, 52); x.lineTo(48 + Math.cos(a) * 42, 52 + Math.sin(a) * 42); x.stroke(); } x.beginPath(); x.moveTo(48, 52); x.lineTo(48, 112); x.stroke(); x.fillStyle = "#6b4a2a"; x.beginPath(); x.ellipse(48, 116, 3, 9, 0, 0, 7); x.fill(); });
      const [l, r] = sides(1.5), way = either(1, -1);
      await Promise.all(many(between(10, 16), async () => {
        const seed = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false })), a = between(0, 6), y = between(0.8, 4), z = between(0, 3), size = between(0.3, 0.5); seed.scale.set(size * 0.75, size, 1); seed.visible = false; group.add(seed);
        await wait(between(0.02, 4)); seed.visible = true;
        await still(between(6, 9), (t) => { seed.position.set(way > 0 ? mix(l - 1, r + 1, t) : mix(r + 1, l - 1, t), y + Math.sin(t * 7 + a) * 0.5 + t * 1.2, z); seed.material.rotation = Math.sin(t * 9 + a) * 0.35 - way * 0.25; });
        seed.visible = false;
      }));
    }),
    spider: props(async (group, clock) => {
      const spider = new THREE.Group(), dark = solid("#1e1512", { roughness: 0.6 }); mesh(spider, new THREE.SphereGeometry(0.1, 18, 14), dark, [0, 0.06, 0]).scale.y = 1.25; mesh(spider, new THREE.SphereGeometry(0.06, 14, 10), dark, [0, -0.09, 0]);
      const legs = many(8, (i) => { const side = i % 2 ? 1 : -1, n = Math.floor(i / 2), leg = mesh(spider, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v3(0, -0.06, 0), v3(side * 0.16, 0.06 - n * 0.05, 0.05), v3(side * 0.24, -0.12 - n * 0.05, 0.02), v3(side * 0.2, -0.24 - n * 0.03, 0)]), 12, 0.007, 5), dark); return leg; });
      const thread = mesh(group, new THREE.CylinderGeometry(0.0045, 0.0045, 1, 4), bright("#d9d2c6", { opacity: 0.5 })); thread.castShadow = false; group.add(spider);
      const [l, r] = sides(1.8), x = between(l + 1, r - 1), low = between(2.1, 3.2), top = 10;
      const hang = (y, swing) => { const long = top - y, a = Math.sin(clock.time * 1.7) * swing; spider.position.set(x + Math.sin(a) * long, top - Math.cos(a) * long, 1.8); spider.rotation.set(0, Math.sin(clock.time * 0.6) * 1.2, a); thread.scale.y = long; thread.position.set(x + Math.sin(a) * long / 2, top - Math.cos(a) * long / 2, 1.8); thread.rotation.z = a; legs.forEach((leg, i) => { leg.rotation.y = Math.sin(clock.time * 5 + i * 1.7) * 0.16; }); };
      for (const [from, to, s, curve] of [[8.6, low + 1.4, 2.4, ease.out], [low + 1.4, low, 1.4, ease.both]]) { await tween(s, (t) => hang(mix(from, to, t), 0.012), curve); await still(0.5, () => hang(to, 0.014)); }
      await still(3, () => hang(low, 0.02)); await tween(2.6, (t) => hang(mix(low, 8.8, t) + Math.abs(Math.sin(t * 22)) * 0.04, 0.012), ease.in);
    }),
    dragonfly: props(async (group, clock) => {
      const fly1 = new THREE.Group(), body = new THREE.MeshPhysicalMaterial({ color: pick("#1c7a86", "#2f8a3f", "#a33220"), metalness: 0.6, roughness: 0.3, envMapIntensity: 4 });
      mesh(fly1, new THREE.CapsuleGeometry(0.022, 0.52, 4, 8).rotateX(Math.PI / 2), body, [0, 0, 0.28]); mesh(fly1, new THREE.SphereGeometry(0.055, 14, 10), body); mesh(fly1, new THREE.SphereGeometry(0.05, 14, 10), solid("#3a1d12", { roughness: 0.1, envMapIntensity: 4 }), [0, 0.01, -0.08]).scale.x = 1.4;
      const film = new THREE.MeshPhysicalMaterial({ color: "#dcefff", transparent: true, opacity: 0.38, roughness: 0.1, iridescence: 1, side: THREE.DoubleSide, envMapIntensity: 4 }), wing = new THREE.SphereGeometry(1, 20, 8); wing.scale(0.26, 0.002, 0.055); wing.translate(0.28, 0, 0);
      const wings = many(4, (i) => { const w = mesh(fly1, wing, film, [0, 0.03, i < 2 ? -0.02 : 0.08]); w.rotation.y = (i % 2 ? Math.PI : 0) + (i < 2 ? 0.16 : -0.14) * (i % 2 ? -1 : 1); return w; }); group.add(fly1); fly1.scale.setScalar(1.25);
      const [l, r] = sides(1.6), way = either(1, -1), spots = [v3(way > 0 ? l - 1 : r + 1, 4, 1.2), ...many(4, () => v3(between(l + 1, r - 1), between(1.6, 4.4), between(1.6, 2.6))), v3(way > 0 ? r + 1.4 : l - 1.4, 4.6, 1)];
      clock.step = (_, time) => wings.forEach((w, i) => { w.rotation.z = Math.sin(time * 90 + (i < 2 ? 0 : 2)) * 0.35; });
      let yaw = way > 0 ? -Math.PI / 2 : Math.PI / 2;
      for (let i = 1; i < spots.length; i++) { // darts, then hangs perfectly still
        const [a, b] = [spots[i - 1], spots[i]], from = yaw, to = Math.atan2(a.x - b.x, a.z - b.z), d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
        await tween(0.55, (t) => { fly1.position.lerpVectors(a, b, t); fly1.rotation.y = from + d * Math.min(1, t * 2); fly1.rotation.x = -0.2 * Math.sin(t * Math.PI); }, ease.both); yaw = from + d;
        if (i < spots.length - 1) await still(between(0.7, 1.4), () => { fly1.position.y = b.y + Math.sin(clock.time * 5) * 0.03; });
      }
    }),
    yoyo: props(async (group, clock) => {
      const y = new THREE.Group(), paint = new THREE.MeshPhysicalMaterial({ color: pick("#b3261e", "#1f5f8a", "#e0a52c"), roughness: 0.2, clearcoat: 1, envMapIntensity: 3 });
      for (const s of [1, -1]) { const half = new THREE.LatheGeometry([[0, 0.02], [0.1, 0.02], [0.3, 0.05], [0.32, 0.1], [0.28, 0.16], [0, 0.18]].map(([a, b]) => new THREE.Vector2(a, b)), 40).rotateX(Math.PI / 2); mesh(y, half, paint, null, [0, s > 0 ? 0 : Math.PI, 0]); }
      mesh(y, new THREE.BoxGeometry(0.4, 0.03, 0.372), solid("#f0e4c8"));
      group.add(y); const string = mesh(group, new THREE.CylinderGeometry(0.009, 0.009, 1, 5), solid("#efe6d2")), [l, r] = sides(2), x = between(l + 1, r - 1), low = between(1.1, 1.7);
      for (let i = 0; i < 3; i++) await still(i === 1 ? 2.8 : 1.9, (t) => { const k = i === 1 ? (t < 0.32 ? (t / 0.32) ** 2 : t < 0.68 ? 1 : ((1 - t) / 0.32) ** 2) : 1 - (2 * t - 1) ** 2, h = mix(9.4, low, k); y.position.set(x + Math.sin(clock.time * 2) * 0.05, h, 2); y.rotation.z = clock.time * 30 * (t < 0.5 ? 1 : 1); string.scale.y = 10 - h; string.position.set(y.position.x, (10 + h) / 2, 2); });
    }),
    goldDust: props(async (group, clock) => {
      const n = 130, at = new Float32Array(n * 3), [l, r] = sides(1.5), way = either(1, -1), born = many(n, () => between(0, 1)), geo = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(at, 3));
      const dust = new THREE.PointsMaterial({ map: spark, color: "#ffd98a", size: 0.17, transparent: true, depthWrite: false, toneMapped: false }), cloud = new THREE.Points(geo, dust); cloud.frustumCulled = false; group.add(cloud);
      const head = (t) => v3(way > 0 ? mix(l - 1, r + 1, t) : mix(r + 1, l - 1, t), 3.3 + Math.sin(t * 7) * 1.1, 1.6 + Math.cos(t * 6)); // a ribbon of it, drifting through
      await still(7.5, (t) => { for (let i = 0; i < n; i++) { const age = born[i], p = head(t * 1.45 - age * 0.45), s = i * 2.4; at.set([p.x + Math.sin(s + clock.time) * age * 0.7, p.y + Math.cos(s * 1.7) * age * 0.7 - age * age * 1.2, p.z + Math.sin(s * 0.7) * age * 0.5], i * 3); } geo.attributes.position.needsUpdate = true; dust.opacity = 0.75 * swell(t, 0.12); });
    }),
    paperHelicopter: props(async (group, clock) => {
      const seeds = many(3, () => { const s = new THREE.Group(), husk = solid("#7a5426", { side: THREE.DoubleSide, roughness: 0.8 }), blade = new THREE.Shape(); blade.moveTo(0, 0); blade.bezierCurveTo(0.12, 0.14, 0.42, 0.16, 0.52, 0.05); blade.bezierCurveTo(0.42, -0.03, 0.14, -0.04, 0, 0); mesh(s, new THREE.ShapeGeometry(blade, 8).rotateX(-Math.PI / 2 + 0.25), solid("#b98a4a", { side: THREE.DoubleSide, roughness: 0.8 })); mesh(s, new THREE.SphereGeometry(0.05, 10, 8), husk).scale.set(1.3, 0.7, 0.8); s.visible = false; group.add(s); return s; });
      await Promise.all(seeds.map(async (s, i) => { const at = inFront({ y: 0.03 }), a = between(0, 6); await wait(0.1 + i * between(0.6, 1.4)); s.visible = true; await still(between(3.6, 4.6), (t) => { s.position.set(at.x + Math.sin(t * 5 + a) * 0.3, at.y + 6.6 * (1 - t), at.z); s.rotation.set(0.1, clock.time * 19, 0.12); }); s.rotation.set(0, a, 0); await wait(1.8); await fade(s); s.visible = false; }));
    }),
    smokeRing: props(async (group) => {
      const n = 44, puffs = many(n, () => puff(group, "#e8dccb", { opacity: 0 })), [l, r] = sides(1), way = either(1, -1), y = between(2.6, 3.8), seeds = puffs.map(() => between(0, 6));
      await still(5.5, (t) => { const big = 0.28 + t * 0.95, x = way > 0 ? mix(l - 0.8, r - 1, ease.out(t)) : mix(r + 0.8, l + 1, ease.out(t)); puffs.forEach((p, i) => { const a = (i / n) * TAU, w = big * (1 + Math.sin(a * 3 + t * 8 + seeds[i] * 0.1) * 0.06 * (1 + t * 2)); p.position.set(x + Math.cos(a) * w * 0.38, y + Math.sin(a) * w + t * 0.8, 1.2 - Math.cos(a) * w * 0.5); p.scale.setScalar(0.24 + t * 0.6); p.material.opacity = 0.17 * swell(t, 0.3); }); });
    })
  };

  /* ---------- The hand, when it has nothing better to do ---------- */

  // A song change may want the hand at any moment. Then this lets go of it at once, and touches nothing more.
  const gesture = (run) => async () => {
    const { hand, poses, record } = stage, { group, bone } = hand;
    if (group.visible || !poses.away) return;
    let lost = false;
    const last = v3(), mine = () => { if (!lost && group.position.distanceToSquared(last) > 1e-8) lost = true; return !lost; };
    const put = (p) => { group.position.copy(p); last.copy(p); };
    const pose = ([x, y, z], [pitch, yaw, roll]) => ({ position: v3(x, y, z), quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, "YXZ")) });
    let base = poses.away;
    const go = (to, seconds, curve = ease.soft, arc = 0) => { const from = base; base = to; return tween(seconds, (t) => { if (!mine()) return; put(v3().lerpVectors(from.position, to.position, t).setY(mix(from.position.y, to.position.y, t) + Math.sin(t * Math.PI) * arc)); group.quaternion.slerpQuaternions(from.quaternion, to.quaternion, t); }, curve); };
    const move = (seconds, step) => still(seconds, (t) => { if (!mine()) return; const at = base.position.clone(); group.quaternion.copy(base.quaternion); step(t, t * seconds, at); put(at); });
    const fingers = (bend) => ["index", "middle", "ring", "pinky"].forEach((name, i) => { const b = bend(i, name); [0.45, 0.75, 0.5].forEach((k, j) => { bone[name + j].rotation.x = -b * k; }); });
    hand.setGrip(0); record.visible = false; put(base.position); group.quaternion.copy(base.quaternion); group.visible = true;
    const m = middle(), side = Math.min(m.x + 2.6, sides(3)[1] - 0.9);
    try { await run({ go, move, fingers, pose, bone, group, m, side, alive: () => !lost }); if (!lost) await go(poses.away, 0.8, ease.in, 0.2); } finally { if (mine()) { group.visible = false; } if (!lost) hand.setGrip(0); }
  };
  const turnBy = (group, axis, angle) => group.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(v3(...axis), angle));
  const beatOf = () => room.beat || 96;
  const hands = {
    handWave: gesture(async ({ go, move, fingers, pose, group, side }) => { // palm to us, side to side
      await go(pose([side, 3.0, 2.2], [1.25, 0.25, 0]), 0.9, ease.out, 0.3);
      await move(2.2, (t, s) => { turnBy(group, [0, 1, 0], Math.sin(s * 8.5) * 0.36 * swell(t, 0.15)); fingers((i) => 0.1 + 0.06 * Math.sin(s * 8.5 + i)); });
    }),
    handDrum: gesture(async ({ go, move, fingers, pose, side }) => { // waiting, fingertips on the wood
      await go(pose([side, 0.62, 3.3], [-0.12, 0.35, 0]), 0.9, ease.out, 0.4);
      await move(3.4, (t, s) => fingers((i) => { const p = (s * 1.7 + i * 0.17) % 1, up = p < 0.32 ? Math.sin((p / 0.32) * Math.PI) : 0; return 0.95 - up * 0.6; }));
    }),
    handPoint: gesture(async ({ go, move, fingers, pose, bone, m }) => { // at the record: listen to this
      await go(pose([m.x + 1.9, 2.1, m.z + 2.6], [-0.35, 0.55, 0.1]), 0.9, ease.out, 0.2);
      const curl = (k) => { fingers((i) => (i ? 0.3 + k * 1.75 : 0.12)); bone.thumb1.rotation.y = -0.5 * k; };
      await move(0.35, (t) => curl(t)); await move(1.5, (t, s, at) => { curl(1); at.z -= Math.max(0, Math.sin(s * 9)) * 0.16 * (1 - t); }); await move(0.3, (t) => curl(1 - t));
    }),
    handKnock: gesture(async ({ go, move, fingers, pose, side }) => { // twice, for luck
      await go(pose([side, 1.0, 3.1], [0.05, 0.4, 0]), 0.85, ease.out, 0.2);
      await move(0.3, (t) => fingers(() => 0.25 + t * 1.9));
      await move(1.3, (t, s, at) => { fingers(() => 2.15); const k = [0.15, 0.55].reduce((sum, b) => sum + Math.exp(-(((s - b) / 0.075) ** 2)), 0); at.y -= k * 0.52; });
      await move(0.3, (t) => fingers(() => 2.15 - t * 1.9));
    }),
    handConduct: gesture(async ({ go, move, fingers, pose, bone, group, side }) => {
      await go(pose([side - 0.2, 2.9, 2.0], [0.2, 0.3, 0]), 0.9, ease.out, 0.2);
      const beats = (60 / beatOf());
      await move(beats * 8, (t, s, at) => { const a = (s / beats) * Math.PI, k = swell(t, 0.12); at.x += Math.sin(a) * 0.62 * k; at.y += (Math.abs(Math.cos(a)) - 0.5) * 0.7 * k; turnBy(group, [0, 0, 1], Math.sin(a) * -0.22 * k); fingers((i) => 0.3 + i * 0.16); bone.thumb1.rotation.y = -0.3; });
    }),
    handWalk: gesture(async ({ go, move, fingers, pose, bone, group, m }) => { // two fingers out for a stroll
      const [l, r] = sides(2.9), from = r + 0.8, to = Math.max(l + 2.2, m.x - 1.6), walking = pose([from, 1.12, 2.75], [-0.85, 1.15, 0]);
      await go(walking, 0.7, ease.out, 0.3);
      await move(4.6, (t, s, at) => {
        const there = t < 0.45 ? smooth(0, 0.45, t) : t < 0.58 ? 1 : 1 - smooth(0.58, 1, t), step = s * 10, moving = t < 0.45 || t > 0.58 ? 1 : 0;
        at.x = mix(from, to, there); at.y += Math.abs(Math.sin(step)) * 0.05 * moving;
        fingers((i) => (i < 2 ? 0.3 + Math.sin(step + i * Math.PI) * 0.42 * moving : 2.1)); bone.thumb1.rotation.y = -0.45;
        turnBy(group, [0, 0, 1], Math.sin(step) * 0.05 * moving);
      });
    }),
    handBeat: gesture(async ({ go, move, fingers, pose, side }) => { // one finger, keeping time
      await go(pose([side, 0.6, 3.25], [-0.1, 0.4, 0]), 0.9, ease.out, 0.3);
      const beats = 60 / beatOf(); await move(beats * 8, (t, s) => { const p = (s / beats) % 1, up = Math.sin(Math.min(1, p / 0.85) * Math.PI) * 0.55; fingers((i) => (i ? 0.86 : 0.98 - up)); });
    })
  };

  /* ---------- Light ---------- */

  const dimTo = (from, to, seconds, curve = ease.soft) => tween(seconds, (t) => room.setLight({ dim: mix(from, to, t) }), curve);
  const light = {
    async lampBreath() { for (let i = 0; i < 2; i++) { await dimTo(0, 0.34, 2.4); await dimTo(0.34, 0, 2.6); } room.setLight({ dim: 0 }); },
    async cloudPasses() { const deep = between(0.25, 0.4); await dimTo(0, deep, 3.4); await wait(between(1.5, 3)); await dimTo(deep, 0, 4); room.setLight({ dim: 0 }); },
    async brownout() { await dimTo(0, 0.42, 0.5); await wait(0.7); await dimTo(0.42, 0.3, 0.4); await wait(0.5); await dimTo(0.3, 0.62, 0.7); await wait(1.1); await dimTo(0.62, 0, 1.6, ease.out); room.setLight({ dim: 0 }); }
  };

  /* ---------- Drawing living things, flat ---------- */

  const limb = (x, points, w0, w1) => { x.lineCap = x.lineJoin = "round"; for (let i = 1; i < points.length; i++) { x.lineWidth = mix(w0, w1, (i - 1) / Math.max(1, points.length - 2)); x.beginPath(); x.moveTo(...points[i - 1]); x.lineTo(...points[i]); x.stroke(); } };
  const blob = (x, cx, cy, rx, ry = rx, turn = 0) => { x.beginPath(); x.ellipse(cx, cy, rx, ry, turn, 0, TAU); x.fill(); };
  /** Someone standing or walking: feet at 0,0, one unit tall. */
  function person(x, step, o = {}) {
    const swing = Math.sin(step) * (o.stride ?? 0.24), bob = Math.abs(Math.cos(step)) * 0.012;
    x.save(); x.translate(0, -bob);
    for (const s of [1, -1]) { const a = swing * s; limb(x, [[0, -0.5], [Math.sin(a) * 0.24 + 0.02, -0.26], [Math.sin(a * 1.5) * 0.4, -0.01 - Math.max(0, -Math.cos(step) * s) * 0.03]], 0.095, 0.06); }
    x.beginPath(); x.moveTo(-0.115, -0.8); x.quadraticCurveTo(0, -0.87, 0.115, -0.8); x.lineTo(0.09 + (o.coat || 0), -0.46 + (o.coat || 0) * 1.4); x.lineTo(-0.09 - (o.coat || 0), -0.46 + (o.coat || 0) * 1.4); x.closePath(); x.fill();
    blob(x, 0.012, -0.925, 0.062, 0.075); if (o.hair) blob(x, -0.03, -0.9, 0.075, 0.1); if (o.hat) { blob(x, 0, -0.985, 0.115, 0.014); x.fillRect(-0.06, -1.06, 0.12, 0.075); }
    const arms = o.arms || [[[0.1, -0.77], [0.1 - swing * 0.5, -0.6], [0.13 - swing, -0.46]], [[-0.1, -0.77], [-0.1 + swing * 0.5, -0.6], [-0.07 + swing, -0.46]]];
    for (const arm of arms) limb(x, arm, 0.055, 0.04);
    o.extra?.(x); x.restore();
  }
  /** Any animal on four legs: ground at y 0, facing right, body one unit long. */
  function beast(x, step, o) {
    const { leg = 0.55, deep = 0.17, neck = [0.62, -1.05], stride = 0.32, head = 0.1, snout = 0.16 } = o, top = -leg - deep;
    for (let i = 0; i < 4; i++) { const front = i % 2, a = Math.sin(step + [0, Math.PI, Math.PI * 0.95, 0.05][i]) * stride, hip = [front ? 0.34 : -0.36, -leg - deep * 0.3], lift = Math.max(0, Math.cos(step + [0, Math.PI, Math.PI, 0][i])) * 0.08; limb(x, [hip, [hip[0] + a * leg * 0.4 + (front ? 0.02 : -0.05), -leg * 0.52 - lift], [hip[0] + a * leg, -lift]], o.thick || 0.09, (o.thick || 0.09) * 0.55); }
    blob(x, 0, top + deep * 0.6, 0.5, deep, -0.02); blob(x, -0.32, top + deep * 0.62, deep * 1.12); blob(x, 0.32, top + deep * 0.62, deep * 1.06);
    x.beginPath(); x.moveTo(0.22, top); x.quadraticCurveTo(neck[0] * 0.75, neck[1] * 0.78, neck[0] - head, neck[1]); x.lineTo(neck[0] + head * 0.7, neck[1] + head); x.quadraticCurveTo(neck[0], top + 0.05, 0.42, top + deep * 1.2); x.fill();
    blob(x, neck[0], neck[1], head * 1.25, head, 0.2); x.beginPath(); x.moveTo(neck[0], neck[1] - head * 0.8); x.lineTo(neck[0] + head + snout, neck[1] + head * 0.55); x.lineTo(neck[0], neck[1] + head); x.fill();
    o.more?.(x, neck, top);
  }
  const ear = (x, cx, cy, w, h, lean) => { x.save(); x.translate(cx, cy); x.rotate(lean); x.beginPath(); x.moveTo(-w, 0); x.quadraticCurveTo(-w, -h * 0.7, 0, -h); x.quadraticCurveTo(w, -h * 0.7, w, 0); x.fill(); x.restore(); };
  /** A bird seen from the side or front: wings up or down with flap, -1 to 1. */
  function bird(x, s, flap, o = {}) {
    x.save(); x.scale(s, s); blob(x, 0, 0, 0.16, 0.055, o.tilt || 0);
    for (const side of [1, -1]) { const up = flap * 0.34, tip = flap * 0.5 - (o.droop || 0.05); x.beginPath(); x.moveTo(side * 0.02, -0.03); x.quadraticCurveTo(side * 0.22, -up - 0.08, side * 0.5, -tip); x.quadraticCurveTo(side * 0.24, -up + (o.broad || 0.05), side * 0.02, 0.05); x.fill(); }
    x.restore();
  }

  /* ---------- Shadows across the wall at home ---------- */

  const ink = (x, colour = "rgb(124 76 42)") => { x.fillStyle = x.strokeStyle = colour; };
  const wallPlay = (seconds, draw) => async () => { const x = shadows.getContext("2d"), o = { way: either(1, -1), seed: between(0, 6) }, long = between(...seconds); await shadowPlay(long, (t, wall) => { x.save(); ink(x); draw(x, t, { ...wall, u: wall.unit * (wall.layout === "tall" ? 1.7 : 1), s: t * long, ...o }); x.restore(); }); };
  const walkPast = (x, t, w, size) => { const span = w.width + size * 2.4; x.translate(w.way > 0 ? -size * 1.2 + t * span : w.width + size * 1.2 - t * span, w.horizon + size * 0.02); x.scale(w.way * size, size); return (t * span) / size; };
  const shadow = {
    dogShadow: wallPlay([6, 8], (x, t, w) => { const d = walkPast(x, t, w, w.u * 0.15); beast(x, d * 5.2, { leg: 0.5, deep: 0.17, neck: [0.56, -0.98], head: 0.115, snout: 0.15, more: (c, n, top) => { ear(c, n[0] - 0.08, n[1] - 0.02, 0.05, 0.2, 2.6); limb(c, [[-0.46, top + 0.05], [-0.62, top - 0.1], [-0.66 + Math.sin(w.s * 11) * 0.07, top - 0.34]], 0.06, 0.03); } }); }),
    birdShadow: wallPlay([7, 9], (x, t, w) => { // lands on a wire, looks about, leaves
      const y = w.horizon * 0.62, at = w.width * (0.35 + 0.05 * w.seed), s = w.u * 0.07, there = smooth(0, 0.25, t) * (1 - smooth(0.78, 1, t)), away = 1 - there;
      x.lineWidth = w.u * 0.0022; x.globalAlpha = swell(t, 0.12); x.beginPath(); x.moveTo(-10, y - w.u * 0.02); x.quadraticCurveTo(at, y + w.u * 0.012 + Math.sin(w.s * 5) * 0.8 * there, w.width + 10, y - w.u * 0.03); x.stroke();
      x.translate(at + (t < 0.5 ? -1 : 1) * w.way * away * w.width * 0.7, y - s * 0.42 - Math.sin(away * 1.5) * w.u * 0.12); x.scale((Math.sin(w.s * 1.9) > 0.3 ? -1 : 1) * s, s);
      if (away > 0.02) bird(x, 1.7, Math.sin(w.s * 17)); else { blob(x, 0, 0, 0.3, 0.2, 0.5); blob(x, 0.2, -0.26, 0.13); x.beginPath(); x.moveTo(0.3, -0.3); x.lineTo(0.45, -0.24); x.lineTo(0.3, -0.2); x.fill(); limb(x, [[-0.2, 0.1], [-0.5, 0.42]], 0.12, 0.1); limb(x, [[0, 0.16], [0, 0.42]], 0.03, 0.03); }
    }),
    dancersShadow: wallPlay([10, 13], (x, t, w) => { // a slow waltz past the window
      const size = w.u * 0.27; walkPast(x, ease.soft(t), w, size); const a = w.s * 1.9, near = Math.cos(a) * 0.13;
      x.globalAlpha = 0.9; x.rotate(Math.sin(a) * 0.03);
      x.save(); x.translate(-near, 0); x.scale(Math.cos(a) > 0 ? 1 : -1, 1); person(x, a * 1.5, { stride: 0.14, arms: [[[0.09, -0.77], [0.22, -0.72], [0.3, -0.8]], [[0.08, -0.72], [0.14, -0.62], [0.2, -0.64]]] }); x.restore();
      x.save(); x.translate(near, 0); x.scale(Math.cos(a) > 0 ? -0.94 : 0.94, 0.94); person(x, a * 1.5 + 1, { stride: 0.14, hair: true, coat: 0.09, arms: [[[0.09, -0.77], [0.2, -0.76], [0.28, -0.84]]] }); x.restore();
    }),
    bicycleShadow: wallPlay([4.5, 6], (x, t, w) => {
      const size = w.u * 0.23, d = walkPast(x, t, w, size), r = 0.2, turn = d / r; x.lineWidth = 0.022;
      for (const cx of [-0.31, 0.33]) { x.beginPath(); x.arc(cx, -r, r, 0, TAU); x.stroke(); x.lineWidth = 0.006; for (let i = 0; i < 8; i++) { const a = turn + (i * TAU) / 8; x.beginPath(); x.moveTo(cx, -r); x.lineTo(cx + Math.cos(a) * r, -r + Math.sin(a) * r); x.stroke(); } x.lineWidth = 0.022; }
      const seat = [-0.13, -0.52], bars = [0.25, -0.54], crank = [-0.02, -0.21]; limb(x, [[-0.31, -r], crank, bars, seat, crank], 0.022, 0.022); limb(x, [[-0.31, -r], seat], 0.02, 0.02); limb(x, [[0.33, -r], [0.24, -0.6], [0.31, -0.62]], 0.022, 0.022);
      for (const s of [0, Math.PI]) { const a = turn * 0.45 + s, foot = [crank[0] + Math.cos(a) * 0.075, crank[1] + Math.sin(a) * 0.075]; limb(x, [[-0.13, -0.58], [(foot[0] - 0.13) / 2 + 0.13, (foot[1] - 0.58) / 2 - 0.03], foot], 0.085, 0.05); }
      x.beginPath(); x.moveTo(-0.19, -0.55); x.quadraticCurveTo(-0.14, -0.86, 0.06, -0.9); x.lineTo(0.11, -0.8); x.quadraticCurveTo(-0.02, -0.72, -0.05, -0.54); x.fill(); limb(x, [[0.05, -0.84], [0.17, -0.7], [0.29, -0.63]], 0.05, 0.035); blob(x, 0.14, -0.97, 0.068, 0.08, 0.3);
    }),
    rabbitShadow: wallPlay([6, 8], (x, t, w) => { // made by two hands in the lamplight
      const s = w.u * 0.17, up = swell(t, 0.16), wag = Math.sin(w.s * 5) * 0.12 * (Math.sin(w.s * 0.9) > 0 ? 1 : 0.2); x.translate(w.width * (0.4 + 0.04 * w.seed), w.horizon + s * (1.05 - up)); x.scale(w.way * s, s);
      x.beginPath(); x.moveTo(-0.34, 0.1); x.bezierCurveTo(-0.36, -0.4, -0.2, -0.62, 0.02, -0.62); x.bezierCurveTo(0.26, -0.62, 0.42, -0.44, 0.4, -0.36 + wag * 0.2); x.bezierCurveTo(0.36, -0.26, 0.16, -0.28, 0.12, -0.18); x.bezierCurveTo(0.1, -0.05, 0.2, 0.02, 0.2, 0.1); x.fill();
      ear(x, -0.12, -0.52, 0.065, 0.58, -0.35 - wag); ear(x, 0.04, -0.55, 0.06, 0.56, 0.12 + wag * 1.4); x.globalCompositeOperation = "destination-out"; blob(x, 0.12, -0.45, 0.03, 0.022);
    }),
    fanShadow: wallPlay([9, 12], (x, t, w) => { // an old ceiling fan, its shadow sweeping round
      const k = swell(t, 0.25), turn = w.s * 2.1 + w.seed, r = w.u * 0.3; x.translate(w.width * 0.56, w.horizon * 0.22); x.scale(1, 0.42); x.globalAlpha = 0.5 * k; for (let i = 0; i < 4; i++) { x.save(); x.rotate(turn + (i * Math.PI) / 2); x.beginPath(); x.moveTo(r * 0.12, -r * 0.04); x.lineTo(r, -r * 0.13); x.quadraticCurveTo(r * 1.07, 0, r, r * 0.11); x.lineTo(r * 0.12, r * 0.04); x.fill(); x.restore(); } blob(x, 0, 0, r * 0.13);
    }),
    blindsShadow: wallPlay([9, 12], (x, t, w) => { // afternoon through a venetian blind, tilting
      const k = swell(t, 0.22), gap = w.u * 0.03, open = 0.35 + 0.3 * Math.sin(w.s * 0.5 + w.seed); x.globalAlpha = 0.42 * k; x.translate(w.width * 0.5, 0); x.transform(1, 0.09 * w.way, -0.1, 1, 0, 0); for (let y = -w.horizon * 0.3; y < w.horizon * 1.3; y += gap) x.fillRect(-w.width, y + Math.sin(y * 0.02 + w.s) * 0.8, w.width * 2, gap * open); for (const f of [-0.27, 0.27]) x.fillRect(w.width * f, -w.horizon, w.u * 0.003, w.horizon * 3);
    }),
    butterflyShadow: wallPlay([8, 11], (x, t, w) => {
      const s = w.u * 0.055, a = w.s; x.translate(w.width * (w.way > 0 ? t * 1.2 - 0.1 : 1.1 - t * 1.2) + Math.sin(a * 2.1) * s, w.horizon * (0.5 + 0.22 * Math.sin(a * 0.9 + w.seed)) + Math.sin(a * 5.3) * s * 0.4); x.rotate(Math.sin(a * 1.4) * 0.5); const f = 0.35 + 0.65 * Math.abs(Math.sin(a * 11));
      for (const side of [1, -1]) { x.save(); x.scale(side * s * f, s); x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(0.3, -0.9, 1.15, -0.95, 1.05, -0.35); x.bezierCurveTo(1, 0, 0.5, 0.05, 0.3, 0.05); x.bezierCurveTo(0.9, 0.2, 0.75, 0.85, 0.4, 0.75); x.bezierCurveTo(0.15, 0.65, 0.05, 0.3, 0, 0); x.fill(); x.restore(); } blob(x, 0, s * 0.05, s * 0.06, s * 0.4);
    }),
    rainShadow: wallPlay([10, 13], (x, t, w) => { // drops running down the window, thrown large on the wall
      x.globalAlpha = 0.5 * swell(t, 0.2); for (let i = 0; i < 34; i++) { const h = (n) => { const v = Math.sin(i * 91.7 + n * 47.3 + w.seed) * 4375.5; return v - Math.floor(v); }, speed = 0.05 + h(1) * 0.17, y = ((h(2) + w.s * speed + 0.05 * Math.sin(w.s * (1 + h(3)) + i)) % 1.15) * w.horizon, px = w.width * (0.18 + 0.64 * h(4)) + Math.sin(y * 0.05 + i) * w.u * 0.002, r = w.u * (0.0025 + h(5) * 0.0035); x.globalAlpha = 0.5 * swell(t, 0.2); blob(x, px, y, r, r * 1.35); x.globalAlpha *= 0.45; x.fillRect(px - r * 0.35, y - w.u * (0.02 + speed * 0.5), r * 0.7, w.u * (0.02 + speed * 0.5)); }
    }),
    umbrellaShadow: wallPlay([7, 9], (x, t, w) => { const d = walkPast(x, t, w, w.u * 0.27); person(x, d * 4.4, { coat: 0.06, arms: [[[0.1, -0.77], [0.17, -0.68], [0.11, -0.84]], [[-0.1, -0.77], [-0.12, -0.6], [-0.08, -0.46]]], extra: (c) => { c.save(); c.translate(0.11, -0.84); c.rotate(0.12); limb(c, [[0, 0.03], [0, -0.36]], 0.014, 0.014); c.beginPath(); c.moveTo(-0.34, -0.2); c.quadraticCurveTo(-0.26, -0.44, 0, -0.45); c.quadraticCurveTo(0.26, -0.44, 0.34, -0.2); for (let i = 3; i > -4; i--) c.quadraticCurveTo(i * 0.097 + 0.0485, -0.245, i * 0.097, -0.2); c.fill(); c.restore(); } }); })
  };

  /* ---------- Out in the view ---------- */

  // Where the ground meets the sky in each photograph, as a share of the way down to the table.
  const SKYLINE = { cyberpunk: 0.32, beach: 0.56, rooftop: 0.40, cabin: 0.70 };
  const sheet = far && document.createElement("canvas");
  /** draw(x, t, view) paints one moment. soft: how out of focus it is, as the photograph is. */
  const outside = (seconds, soft, draw, plan = () => ({})) => async () => {
    if (!far) return;
    const long = Array.isArray(seconds) ? between(...seconds) : seconds, o = { way: either(1, -1), seed: between(0, 6), ...plan() }, x = far.getContext("2d"), y = sheet.getContext("2d"), started = kit.place();
    try {
      await still(long, (t) => {
        const wall = clip(far), { width: w, height: h, unit, horizon, top } = wall, tall = wall.layout === "tall", line = (f) => mix(top, horizon, f), high = Math.max(56, top);
        const sw = Math.max(1, Math.round(w / soft)), sh = Math.max(1, Math.round(h / soft));
        if (sheet.width !== sw || sheet.height !== sh) { sheet.width = sw; sheet.height = sh; } else { y.setTransform(1, 0, 0, 1, 0, 0); y.clearRect(0, 0, sw, sh); }
        y.setTransform(sw / w, 0, 0, sh / h, 0, 0); y.globalAlpha = 1; y.globalCompositeOperation = "source-over";
        const ground = line(SKYLINE[wall.place] ?? 1);
        if (wall.place !== started) return;
        draw(y, t, { w, h, at: wall.at, u: unit * (tall ? 1.7 : 1), horizon, line, ground, sky: (f) => mix(high, ground, f), s: t * long, along: (pad = 0.1) => (o.way > 0 ? mix(-pad, 1 + pad, t) : mix(1 + pad, -pad, t)) * w, ...o });
        x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high"; x.drawImage(sheet, 0, 0, w, h);
      });
    } finally { far.width = far.width; sheet.width = sheet.height = 1; }
  };
  /** A point of light with a halo. colour: "r g b". */
  const lampOf = (x, cx, cy, r, colour, a = 1) => { if (a <= 0.003 || r <= 0) return; const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, `rgb(255 255 255 / ${a})`); g.addColorStop(0.12, `rgb(${colour} / ${a * 0.9})`); g.addColorStop(0.4, `rgb(${colour} / ${a * 0.22})`); g.addColorStop(1, `rgb(${colour} / 0)`); x.fillStyle = g; x.fillRect(cx - r, cy - r, r * 2, r * 2); };
  const noise = (i, n = 0) => { const v = Math.sin(i * 127.1 + n * 311.7) * 43758.5453; return v - Math.floor(v); };
  /** An on-and-off light, about once a second and softly. */
  const blink = (s, every = 1.2, phase = 0) => Math.max(0, Math.cos(((s / every + phase) % 1) * TAU)) ** 6;
  const DUSK = "rgb(98 62 66 / .8)", NIGHT = "rgb(10 12 26 / .92)";

  const distant = {
    /* The pub: people, well out of focus */
    pubWaiter: outside([7, 9], 7, (x, t, v) => { const size = v.u * 0.34, px = v.along(0.12); x.fillStyle = x.strokeStyle = "rgb(24 6 18 / .82)"; x.translate(px, v.horizon + size * 0.42); x.scale(v.way * size, size); person(x, v.s * 5.5, { arms: [[[0.1, -0.77], [0.2, -0.7], [0.17, -0.93]], [[-0.1, -0.77], [-0.12, -0.6], [-0.05, -0.5]]], extra: (c) => { c.fillRect(0.02, -0.97, 0.32, 0.018); c.fillStyle = "rgb(255 190 120 / .8)"; for (const g of [0.07, 0.16, 0.25]) c.fillRect(g, -1.06, 0.045, 0.09); } }); }),
    pubDancers: outside([10, 13], 8, (x, t, v) => { const a = 0.75 * swell(t, 0.16); for (let i = 0; i < 5; i++) { const size = v.u * (0.27 + noise(i) * 0.05), beat = v.s * 3.6 + noise(i, 2) * 2; x.save(); x.translate(v.w * (0.06 + 0.065 * i) + Math.sin(beat * 0.5) * v.u * 0.007, v.horizon + size * 0.45 - Math.abs(Math.sin(beat)) * v.u * 0.007); x.scale((i % 2 ? 1 : -1) * size, size); x.fillStyle = x.strokeStyle = `rgb(${i % 2 ? "40 6 26" : "22 6 30"} / ${a})`; const up = 0.12 * Math.sin(beat); person(x, 0.4, { stride: 0.1, hair: i % 2 > 0, arms: [[[0.1, -0.77], [0.2, -0.82], [0.17, -1 - up]], [[-0.1, -0.77], [-0.19, -0.7], [-0.16, -0.88 + up]]] }); x.restore(); } }),
    pubToast: outside(5, 5, (x, t, v) => { // two glasses meet, catch the light, and part
      const meet = smooth(0, 0.35, t) * (1 - smooth(0.65, 1, t)), cx = v.w * 0.63, cy = v.line(0.7), s = v.u * 0.052; for (const d of [-1, 1]) { x.save(); x.translate(cx + d * (s * 0.72 + (1 - meet) * v.u * 0.14), cy + (1 - meet) * v.u * 0.09); x.rotate(-d * 0.22 * meet); x.fillStyle = "rgb(214 128 34 / .85)"; x.beginPath(); x.moveTo(-s * 0.5, -s); x.lineTo(s * 0.5, -s); x.lineTo(s * 0.4, s); x.lineTo(-s * 0.4, s); x.fill(); x.fillStyle = "rgb(255 240 214 / .9)"; x.fillRect(-s * 0.54, -s * 1.3, s * 1.08, s * 0.4); x.strokeStyle = "rgb(38 12 14 / .9)"; x.lineWidth = s * 0.75; x.lineCap = "round"; x.beginPath(); x.moveTo(d * s * 0.6, s * 0.3); x.lineTo(d * s * 3.6, s * 3); x.stroke(); x.restore(); } lampOf(x, cx, cy - s * 0.8, v.u * 0.07, "255 226 170", 0.85 * Math.exp(-(((t - 0.37) / 0.05) ** 2))); }),

    /* The neon city */
    flyingCar: outside([5, 7], 2.2, (x, t, v) => { const px = v.along(0.12), py = v.line(0.46 + 0.05 * v.seed / 6) + Math.sin(v.s * 1.4) * v.u * 0.006, s = v.u * 0.052; x.translate(px, py); x.scale(v.way, 1); const cone = x.createLinearGradient(s * 0.5, 0, s * 3.6, 0); cone.addColorStop(0, "rgb(220 240 255 / .55)"); cone.addColorStop(1, "rgb(200 230 255 / 0)"); x.fillStyle = cone; x.beginPath(); x.moveTo(s * 0.5, 0); x.lineTo(s * 3.6, -s * 0.5); x.lineTo(s * 3.6, s * 0.75); x.fill(); x.fillStyle = NIGHT; x.beginPath(); x.moveTo(-s * 0.6, 0); x.quadraticCurveTo(-s * 0.3, -s * 0.34, s * 0.05, -s * 0.33); x.quadraticCurveTo(s * 0.36, -s * 0.22, s * 0.62, s * 0.02); x.lineTo(s * 0.5, s * 0.17); x.lineTo(-s * 0.5, s * 0.17); x.fill(); x.fillStyle = "rgb(110 220 255 / .75)"; x.beginPath(); x.moveTo(s * 0.02, -s * 0.26); x.lineTo(s * 0.33, -s * 0.1); x.lineTo(-s * 0.08, -s * 0.1); x.fill(); lampOf(x, s * 0.56, s * 0.05, s * 0.4, "220 240 255"); lampOf(x, -s * 0.6, s * 0.04, s * 0.5, "255 50 90"); lampOf(x, -s * 0.3, s * 0.24, s * 0.5, "70 190 255", 0.7); lampOf(x, s * 0.28, s * 0.24, s * 0.5, "70 190 255", 0.7); }),
    airTraffic: outside([11, 14], 2.5, (x, t, v) => { x.globalAlpha = swell(t, 0.14); for (const [lane, dir, f] of [[0, 1, 0.36], [1, -1, 0.43]]) for (let i = 0; i < 15; i++) { const p = (((i + noise(i, lane) * 0.7) / 15 + dir * v.s * 0.045) % 1 + 1) % 1, px = v.w * (p * 1.1 - 0.05), py = v.line(f) + (px - v.w / 2) * 0.05 * dir + Math.sin(i * 4) * v.u * 0.002, r = v.u * 0.009; lampOf(x, px, py, r, dir > 0 ? "255 70 90" : "210 235 255"); x.strokeStyle = dir > 0 ? "rgb(255 70 90 / .3)" : "rgb(210 235 255 / .3)"; x.lineWidth = r * 0.25; x.beginPath(); x.moveTo(px, py); x.lineTo(px - dir * r * 4, py - r * 0.2); x.stroke(); } }),
    droneSwarm: outside(13, 1.8, (x, t, v) => { // a flock of lights that forms a circle, then a heart, then goes
      const n = 60, ring = smooth(0.08, 0.28, t), heart = smooth(0.45, 0.62, t), gone = smooth(0.85, 1, t), cx = v.w * 0.57, cy = v.sky(0.42) + v.u * 0.02, r = v.u * 0.062; for (let i = 0; i < n; i++) { const a = (i / n) * TAU, start = [v.w * noise(i), v.ground], c = [cx + Math.cos(a + v.s * 0.12) * r, cy + Math.sin(a + v.s * 0.12) * r], h = [cx + r * 1.05 * Math.sin(a) ** 3, cy - (r / 15) * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))]; const px = mix(mix(start[0], c[0], ring), h[0], heart), py = mix(mix(start[1], c[1], ring), h[1], heart) - gone * v.u * 0.25; lampOf(x, px + Math.sin(v.s * 2 + i) * 0.8, py, v.u * 0.0075, heart > 0.5 ? "255 80 150" : "90 220 255", swell(t, 0.1)); } }),
    skyTrain: outside([6, 8], 2.4, (x, t, v) => { const y = v.line(0.66), car = v.u * 0.115, n = 5; x.fillStyle = NIGHT; x.globalAlpha = swell(t, 0.1); x.fillRect(0, y + v.u * 0.019, v.w, v.u * 0.004); x.globalAlpha = 1; for (let i = 0; i < n; i++) { const px = v.along(0.75) - v.way * i * car * 1.03; x.fillStyle = "rgb(14 14 30)"; x.beginPath(); x.roundRect(px - car / 2, y - v.u * 0.018, car, v.u * 0.036, v.u * (i ? 0.004 : 0.012)); x.fill(); for (let k = 0; k < 8; k++) { x.fillStyle = noise(i * 9 + k) > 0.16 ? "rgb(255 222 160 / .92)" : "rgb(90 110 150 / .6)"; x.fillRect(px - car * 0.44 + k * car * 0.113, y - v.u * 0.009, car * 0.08, v.u * 0.013); } x.fillStyle = "rgb(40 220 255 / .9)"; x.fillRect(px - car / 2, y + v.u * 0.011, car, v.u * 0.002); } lampOf(x, v.along(0.75) + v.way * car * 0.52, y, v.u * 0.03, "230 240 255"); }),
    cityBlimp: outside([16, 20], 2.4, (x, t, v) => { const s = v.u * 0.115, px = v.along(0.16), py = v.sky(0.45) + Math.sin(v.s * 0.5) * v.u * 0.004; x.translate(px, py); x.scale(v.way, 1); x.fillStyle = "rgb(22 18 42)"; blob(x, 0, 0, s * 0.62, s * 0.2); x.beginPath(); x.moveTo(-s * 0.45, 0); x.lineTo(-s * 0.7, -s * 0.2); x.lineTo(-s * 0.62, 0); x.lineTo(-s * 0.7, s * 0.2); x.fill(); x.fillRect(-s * 0.12, s * 0.18, s * 0.26, s * 0.07); const g = x.createLinearGradient(-s * 0.35, 0, s * 0.35, 0), h = (v.s * 14) % 360; for (let i = 0; i <= 4; i++) g.addColorStop(i / 4, `hsl(${(h + 290 + i * 22) % 360} 90% ${50 + 14 * Math.sin(v.s * 1.3 + i)}%)`); x.fillStyle = g; x.beginPath(); x.roundRect(-s * 0.36, -s * 0.085, s * 0.72, s * 0.17, s * 0.03); x.fill(); lampOf(x, s * 0.62, 0, s * 0.12, "255 70 80", blink(v.s, 1.5)); lampOf(x, -s * 0.66, -s * 0.2, s * 0.1, "255 255 255", blink(v.s, 1.5, 0.5)); }),
    rocketLaunch: outside(11, 2.4, (x, t, v) => { const px = v.w * (0.42 + v.seed * 0.03), up = smooth(0.05, 1, t) ** 1.6, y0 = v.line(0.62), y = mix(y0, -v.u * 0.1, up), lean = up * v.u * 0.05 * v.way, a = swell(t, 0.12); for (let i = 0; i < 26; i++) { const f = i / 26, ty = mix(y, y0, f); lampOf(x, px + lean * (1 - f) + Math.sin(i * 2 + v.s) * v.u * 0.003 * f, ty, v.u * (0.008 + f * 0.016), "210 180 200", 0.13 * a * (1 - f * 0.4)); } lampOf(x, px, y0, v.u * 0.12, "255 160 90", 0.35 * a * (1 - up)); lampOf(x, px + lean, y + v.u * 0.012, v.u * 0.035, "255 180 90", a); x.fillStyle = `rgb(240 240 250 / ${a})`; blob(x, px + lean, y, v.u * 0.0025, v.u * 0.009); }),
    hologramKoi: outside([13, 16], 2, (x, t, v) => { // a carp of light, swimming between the towers
      const n = 22, s = v.u * 0.2, a = swell(t, 0.15) * (0.75 + 0.1 * Math.sin(v.s * 3)); x.globalCompositeOperation = "lighter"; const at = (k) => { const p = v.along(0.2) - v.way * k * s; return [p, v.line(0.36) + Math.sin(v.s * 0.8 + p / v.u * 7) * v.u * 0.02 + Math.sin(v.s * 3.2 - k * 5) * s * 0.055 * (0.3 + k)]; }; for (let i = 0; i < n; i++) { const k = i / n, [px, py] = at(k), r = s * 0.105 * Math.sin(Math.PI * Math.min(1, k * 0.86 + 0.14)) ** 0.8; const koi = Math.sin(k * 13 + 1) > 0.1 ? "255 90 60" : "90 230 255"; x.fillStyle = `rgb(${koi} / ${0.23 * a})`; blob(x, px, py, s * 0.05, r); x.fillStyle = `rgb(200 250 255 / ${0.3 * a})`; blob(x, px, py - r, s * 0.02, s * 0.005); } const [tx, ty] = at(1), f = Math.sin(v.s * 3.2 - 5.6) * s * 0.1; x.fillStyle = `rgb(90 230 255 / ${0.32 * a})`; for (const d of [-1, 1]) { x.beginPath(); x.moveTo(tx, ty); x.quadraticCurveTo(tx - v.way * s * 0.14, ty + d * s * 0.05 + f, tx - v.way * s * 0.27, ty + d * s * 0.15 + f * 1.4); x.quadraticCurveTo(tx - v.way * s * 0.16, ty + f, tx, ty); x.fill(); } const [hx, hy] = at(0.07); lampOf(x, hx, hy - s * 0.02, s * 0.03, "255 255 255", a); }),
    searchlights: outside([11, 14], 3, (x, t, v) => { x.globalCompositeOperation = "lighter"; const a = 0.24 * swell(t, 0.2); [0.3, 0.5, 0.74].forEach((f, i) => { const px = v.w * f, y = v.line(0.8), turn = Math.sin(v.s * (0.45 + i * 0.09) + i * 2 + v.seed) * 0.55, long = v.u * 0.55; x.save(); x.translate(px, y); x.rotate(turn); const g = x.createLinearGradient(0, 0, 0, -long); g.addColorStop(0, `rgb(190 215 255 / ${a})`); g.addColorStop(1, "rgb(190 215 255 / 0)"); x.fillStyle = g; for (const k of [1, 0.55]) { x.beginPath(); x.moveTo(-1, 0); x.lineTo(-long * 0.05 * k, -long); x.lineTo(long * 0.05 * k, -long); x.lineTo(1, 0); x.fill(); } x.restore(); }); }),
    farLightning: outside(6.5, 3, (x, t, v) => { // a storm a long way off: slow, soft, and never more than twice a second
      const glowAt = (when) => Math.exp(-Math.max(0, v.s - when) * 3.2) * smooth(when - 0.09, when, v.s); [[0.8, 0.3], [2.6, 0.62], [4.4, 0.45]].forEach(([when, f], i) => { const k = glowAt(when); if (k < 0.01) return; const px = v.w * f, y = v.sky(0.7); lampOf(x, px, y, v.u * 0.2, "150 160 235", 0.3 * k); if (i !== 1) return; x.strokeStyle = `rgb(224 226 255 / ${0.85 * k})`; x.lineWidth = v.u * 0.0016; x.beginPath(); x.moveTo(px, v.sky(0.02)); for (let j = 1; j < 10; j++) x.lineTo(px + (noise(j, v.seed) - 0.5) * v.u * 0.035, mix(v.sky(0.02), v.ground, j / 9)); x.stroke(); }); }),

    /* By the sea */
    gulls: outside([9, 12], 1.4, (x, t, v) => { x.fillStyle = DUSK; for (let i = 0; i < 6; i++) { const own = v.s + noise(i) * 9, glide = Math.sin(own * 0.7) > -0.1, px = v.along(0.2) - v.way * (i % 3) * v.u * (0.03 + noise(i, 1) * 0.05), py = v.sky(0.3 + noise(i, 2) * 0.45) + Math.sin(own * 0.9) * v.u * 0.012; x.save(); x.translate(px, py); x.rotate(Math.sin(own * 0.8) * 0.16); bird(x, v.u * (0.022 + noise(i, 3) * 0.018), glide ? 0.22 : Math.sin(own * 8) * 0.8, { droop: 0.12, broad: 0.02 }); x.restore(); } }),
    sailingBoat: outside([18, 24], 1.4, (x, t, v) => { const s = v.u * 0.052, px = v.along(0.08), y = v.ground + v.u * 0.007; x.translate(px, y + Math.sin(v.s * 1.1) * v.u * 0.0008); x.save(); x.scale(1, -0.55); x.fillStyle = "rgb(120 70 66 / .22)"; x.fillRect(-s * 0.3 + Math.sin(v.s * 3) * 1.5, -s * 0.9, s * 0.6, s * 0.86); x.restore(); x.rotate(Math.sin(v.s * 0.9) * 0.035 + 0.05 * v.way); x.scale(v.way, 1); x.fillStyle = "rgb(84 48 50 / .9)"; x.beginPath(); x.moveTo(-s * 0.42, -s * 0.1); x.lineTo(s * 0.5, -s * 0.13); x.quadraticCurveTo(s * 0.36, s * 0.05, s * 0.2, s * 0.06); x.lineTo(-s * 0.36, s * 0.06); x.fill(); x.fillStyle = "rgb(255 236 214 / .92)"; x.beginPath(); x.moveTo(0, -s * 0.16); x.lineTo(0, -s * 1.25); x.quadraticCurveTo(-s * 0.36, -s * 0.6, -s * 0.44, -s * 0.18); x.fill(); x.fillStyle = "rgb(246 206 176 / .92)"; x.beginPath(); x.moveTo(s * 0.04, -s * 1.12); x.quadraticCurveTo(s * 0.3, -s * 0.55, s * 0.46, -s * 0.18); x.lineTo(s * 0.04, -s * 0.18); x.fill(); }),
    dolphins: outside(9, 1.4, (x, t, v) => { const s = v.u * 0.05; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const p = (v.s - 0.6 - i * 0.42 - j * 2.5) / 1.35; if (p < 0 || p > 1.25) continue; const px = v.w * 0.5 + v.way * (j * 0.2 - 0.3 + i * -0.045 + p * 0.09) * v.u, y0 = v.line(0.7 + i * 0.02), arc = Math.sin(Math.min(1, p) * Math.PI); if (p < 1) { x.save(); x.beginPath(); x.rect(0, 0, v.w, y0); x.clip(); x.translate(px, y0 + s * 0.12 - arc * s * 0.85); x.scale(v.way, 1); x.rotate((p - 0.5) * 2.1); x.fillStyle = "rgb(74 52 66 / .92)"; x.beginPath(); x.moveTo(s * 0.62, s * 0.02); x.quadraticCurveTo(s * 0.44, -s * 0.05, s * 0.36, -s * 0.09); x.quadraticCurveTo(0, -s * 0.24, -s * 0.5, s * 0.06); x.lineTo(-s * 0.66, -s * 0.04); x.lineTo(-s * 0.6, s * 0.1); x.lineTo(-s * 0.68, s * 0.22); x.lineTo(-s * 0.48, s * 0.12); x.quadraticCurveTo(0, s * 0.16, s * 0.62, s * 0.02); x.fill(); x.beginPath(); x.moveTo(-s * 0.02, -s * 0.13); x.quadraticCurveTo(-s * 0.06, -s * 0.28, -s * 0.18, -s * 0.31); x.lineTo(-s * 0.16, -s * 0.1); x.fill(); x.restore(); } const splash = Math.max(Math.exp(-((p - 0.03) ** 2) * 90), Math.exp(-((p - 1.02) ** 2) * 60)); for (let k = 0; k < 7; k++) { x.fillStyle = `rgb(255 240 230 / ${0.6 * splash})`; blob(x, px + (k - 3) * s * 0.07, y0 - noise(k, i + j) * s * 0.3 * splash, s * 0.03); } } }),
    whaleSpout: outside(10, 1.6, (x, t, v) => { const px = v.w * 0.56, y = v.line(0.66), s = v.u * 0.085, back = swell(t, 0.2) * (1 - smooth(0.6, 0.7, t)), tail = smooth(0.66, 0.76, t) * (1 - smooth(0.88, 0.97, t)); x.save(); x.beginPath(); x.rect(0, 0, v.w, y); x.clip(); x.fillStyle = "rgb(66 48 60 / .92)"; blob(x, px + v.way * t * s, y + s * 0.18 - back * s * 0.18, s * 0.55, s * 0.17); x.translate(px + v.way * s * 0.7, y + s * 0.5 * (1 - tail)); x.rotate(Math.sin(v.s * 1.4) * 0.07); if (tail > 0) { x.beginPath(); x.moveTo(-s * 0.05, s * 0.1); x.quadraticCurveTo(-s * 0.03, -s * 0.3, -s * 0.3, -s * 0.5); x.quadraticCurveTo(-s * 0.1, -s * 0.5, 0, -s * 0.4); x.quadraticCurveTo(s * 0.1, -s * 0.5, s * 0.3, -s * 0.5); x.quadraticCurveTo(s * 0.03, -s * 0.3, s * 0.05, s * 0.1); x.fill(); } x.restore(); for (const when of [0.24, 0.46]) { const p = (t - when) / 0.17; if (p < 0 || p > 1) continue; for (let i = 0; i < 22; i++) { const f = noise(i) * Math.min(1, p * 3); x.fillStyle = `rgb(255 238 228 / ${0.3 * (1 - p)})`; blob(x, px + v.way * (t * s + s * 0.3) + (noise(i, 2) - 0.5) * s * 0.34 * f - v.way * p * s * 0.12, y - s * 0.02 - f * s * 0.75 + p * p * s * 0.2, s * (0.02 + 0.05 * p)); } } }),
    kite: outside([12, 15], 1.3, (x, t, v) => { const a = swell(t, 0.16), s = v.u * 0.034, px = v.w * 0.62 + Math.sin(v.s * 0.8) * v.u * 0.06, py = v.sky(0.42) + Math.sin(v.s * 1.6) * v.u * 0.022 + (1 - a) * -v.u * 0.18, turn = Math.cos(v.s * 0.8) * 0.4; x.strokeStyle = "rgb(90 60 60 / .45)"; x.lineWidth = 0.8; x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px - v.u * 0.1, py + v.u * 0.13, v.w * 0.40, v.horizon); x.stroke(); x.save(); x.translate(px, py); x.rotate(turn); [["#c23a2c", 1, -1], ["#e39a35", -1, -1], ["#e8c46a", 1, 1], ["#a62c26", -1, 1]].forEach(([c, sx, sy]) => { x.fillStyle = c; x.beginPath(); x.moveTo(0, 0); x.lineTo(sx * s * 0.62, 0); x.lineTo(0, sy > 0 ? s * 1.15 : -s * 0.7); x.fill(); }); x.strokeStyle = "#a62c26"; x.lineWidth = s * 0.05; x.beginPath(); x.moveTo(0, s * 1.15); for (let i = 1; i < 16; i++) x.lineTo(Math.sin(v.s * 5 - i * 0.55) * s * 0.035 * i, s * (1.15 + i * 0.14)); x.stroke(); x.restore(); }),
    sunGlitter: outside([8, 11], 1.4, (x, t, v) => { const k = swell(t, 0.25); for (let i = 0; i < 90; i++) { const d = noise(i) ** 1.4, y = mix(v.ground + 2, v.line(0.97), d), px = v.w * 0.5 + (noise(i, 1) - 0.5) * v.u * (0.1 + d * 0.5), tw = Math.max(0, Math.sin(v.s * (1.2 + noise(i, 3)) + i * 5)) ** 5; x.fillStyle = `rgb(255 236 200 / ${0.75 * tw * k})`; blob(x, px, y, v.u * (0.002 + d * 0.006), v.u * (0.0006 + d * 0.0012)); } }),
    pelicans: outside([10, 13], 1.4, (x, t, v) => { x.fillStyle = DUSK; for (let i = 0; i < 7; i++) { const flap = Math.sin(v.s * 4 - i * 0.7) * (Math.sin(v.s * 0.55 - i * 0.12) > 0 ? 0.6 : 0.08), px = v.along(0.35) - v.way * i * v.u * 0.037, py = v.line(0.61) + Math.sin(v.s * 0.8 - i * 0.35) * v.u * 0.006; x.save(); x.translate(px, py); bird(x, v.u * 0.036, flap, { droop: 0.06, broad: 0.06 }); x.fillRect(v.way > 0 ? v.u * 0.004 : -v.u * 0.011, -v.u * 0.002, v.u * 0.007, v.u * 0.0014); x.restore(); } }),
    paraglider: outside([15, 19], 1.4, (x, t, v) => { const s = v.u * 0.042, px = v.along(0.08), py = mix(v.sky(0.18), v.sky(0.6), t) + Math.sin(v.s * 0.8) * v.u * 0.007; x.translate(px, py); x.rotate(Math.sin(v.s * 0.7) * 0.12); x.strokeStyle = "rgb(90 60 60 / .5)"; x.lineWidth = 0.6; for (let i = -3; i < 4; i++) { x.beginPath(); x.moveTo(i * s * 0.24, -s * 0.1 + Math.abs(i) * s * 0.05); x.lineTo(0, s * 0.85); x.stroke(); } x.fillStyle = "#b8452f"; x.beginPath(); x.moveTo(-s * 0.85, s * 0.1); x.quadraticCurveTo(0, -s * 0.62, s * 0.85, s * 0.1); x.quadraticCurveTo(0, -s * 0.3, -s * 0.85, s * 0.1); x.fill(); x.fillStyle = "#f0c98c"; x.beginPath(); x.moveTo(-s * 0.3, -s * 0.2); x.quadraticCurveTo(0, -s * 0.27, s * 0.3, -s * 0.2); x.quadraticCurveTo(0, -s * 0.13, -s * 0.3, -s * 0.09); x.fill(); x.fillStyle = "rgb(70 44 46)"; blob(x, 0, s * 0.92, s * 0.05, s * 0.09); blob(x, 0, s * 0.8, s * 0.035); }),
    bottleAdrift: outside([14, 17], 1.5, (x, t, v) => { const s = v.u * 0.03, px = v.w * 0.42 + v.way * t * v.u * 0.13, y = v.line(0.86) + Math.sin(v.s * 1.5) * v.u * 0.004; x.globalAlpha = swell(t, 0.12); x.save(); x.beginPath(); x.rect(0, 0, v.w, y + s * 0.12); x.clip(); x.translate(px, y); x.rotate(-0.75 + Math.sin(v.s * 1.5 + 0.8) * 0.22); x.fillStyle = "rgb(86 128 104 / .85)"; x.beginPath(); x.roundRect(-s * 0.55, -s * 0.2, s * 0.8, s * 0.4, s * 0.1); x.fill(); x.fillRect(s * 0.2, -s * 0.08, s * 0.36, s * 0.16); x.fillStyle = "rgb(176 124 78)"; x.fillRect(s * 0.54, -s * 0.065, s * 0.13, s * 0.13); x.fillStyle = "rgb(250 232 200 / .85)"; x.fillRect(-s * 0.38, -s * 0.09, s * 0.46, s * 0.17); x.fillStyle = "rgb(255 250 240 / .7)"; x.fillRect(-s * 0.45, -s * 0.15, s * 0.6, s * 0.035); x.restore(); x.strokeStyle = "rgb(255 236 222 / .5)"; x.lineWidth = 1; for (let i = 0; i < 3; i++) { const p = (v.s * 0.4 + i / 3) % 1; x.globalAlpha = (1 - p) * swell(t, 0.12); x.beginPath(); x.ellipse(px, y + s * 0.12, s * (0.4 + p), s * (0.05 + p * 0.1), 0, 0, TAU); x.stroke(); } }),
    hotAirBalloon: outside([20, 26], 1.6, (x, t, v) => { const s = v.u * 0.046, px = v.along(0.08), py = mix(v.sky(0.36), v.sky(0.1), t) + Math.sin(v.s * 0.5) * v.u * 0.003, burn = Math.max(0, Math.sin(v.s * 0.75)) ** 6; x.translate(px, py); const hues = [["#a83628", "#e7b45c", "#c4532f"], ["#28566b", "#ead7ac", "#3f7d86"]][v.seed > 3 ? 1 : 0]; x.save(); x.beginPath(); x.moveTo(-s * 0.13, s * 0.62); x.bezierCurveTo(-s * 0.2, s * 0.4, -s * 0.56, s * 0.25, -s * 0.56, -s * 0.1); x.bezierCurveTo(-s * 0.56, -s * 0.8, s * 0.56, -s * 0.8, s * 0.56, -s * 0.1); x.bezierCurveTo(s * 0.56, s * 0.25, s * 0.2, s * 0.4, s * 0.13, s * 0.62); x.clip(); for (let i = -3; i < 4; i++) { x.fillStyle = hues[(i + 6) % 3]; blob(x, i * s * 0.16, 0, s * (i ? 0.1 : 0.09), s * 0.9); x.fillRect(i * s * 0.16 - s * 0.09, -s, s * 0.18, s * 2); } const g = x.createLinearGradient(-s * 0.5, 0, s * 0.5, 0); g.addColorStop(0, "rgb(255 220 180 / .25)"); g.addColorStop(0.5, "rgb(0 0 0 / 0)"); g.addColorStop(1, "rgb(20 8 20 / .5)"); x.fillStyle = g; x.fillRect(-s, -s, s * 2, s * 2); lampOf(x, 0, s * 0.5, s * 0.8, "255 190 100", 0.55 * burn); x.restore(); x.strokeStyle = "rgb(50 30 26 / .8)"; x.lineWidth = 0.7; for (const d of [-1, 1]) { x.beginPath(); x.moveTo(d * s * 0.12, s * 0.62); x.lineTo(d * s * 0.075, s * 0.8); x.stroke(); } x.fillStyle = "rgb(86 54 32)"; x.fillRect(-s * 0.09, s * 0.8, s * 0.18, s * 0.13); lampOf(x, 0, s * 0.68, s * 0.12, "255 180 80", burn); }),

    /* Up on the roof */
    shootingStar: outside(3.2, 1.2, (x, t, v) => { const p = (t - 0.25) / 0.32; if (p < 0 || p > 1.5) return; const k = ease.out(Math.min(1, p)), x0 = v.w * (0.5 - v.way * 0.26), y0 = v.sky(0.05), px = x0 + v.way * k * v.u * 0.4, py = y0 + k * (v.ground - y0) * 0.65, tail = Math.max(0, k - 0.45 * (1 - Math.max(0, p - 1) * 2)), g = x.createLinearGradient(x0 + v.way * tail * v.u * 0.4, y0 + tail * (v.ground - y0) * 0.65, px, py), a = p > 1 ? 1 - (p - 1) * 2 : 1; g.addColorStop(0, "rgb(200 220 255 / 0)"); g.addColorStop(1, `rgb(255 250 235 / ${a})`); x.strokeStyle = g; x.lineWidth = v.u * 0.0018; x.lineCap = "round"; x.beginPath(); x.moveTo(x0 + v.way * tail * v.u * 0.4, y0 + tail * (v.ground - y0) * 0.65); x.lineTo(px, py); x.stroke(); lampOf(x, px, py, v.u * 0.012, "230 236 255", a); }),
    planeLights: outside([14, 18], 1.4, (x, t, v) => { const px = v.along(0.05), py = mix(v.sky(0.55), v.sky(0.15), t), s = v.u * 0.013; x.fillStyle = "rgb(20 26 50 / .8)"; x.save(); x.translate(px, py); x.scale(v.way, 1); x.rotate(-0.12); blob(x, 0, 0, s, s * 0.1); x.beginPath(); x.moveTo(-s * 0.8, 0); x.lineTo(-s * 1.05, -s * 0.38); x.lineTo(-s * 0.7, 0); x.fill(); x.restore(); lampOf(x, px - s * 0.2, py + s * 0.1, s * 0.8, "255 60 60", 0.25 + 0.75 * blink(v.s, 1.3)); lampOf(x, px + v.way * s, py, s * 0.6, "235 240 255", 0.7); lampOf(x, px - v.way * s, py - s * 0.2, s, "255 255 255", blink(v.s, 1.3, 0.5)); }),
    satellite: outside([13, 16], 1.2, (x, t, v) => { const px = mix(v.w * 0.12, v.w * 0.95, v.way > 0 ? t : 1 - t), py = v.sky(0.15 + 0.35 * t); lampOf(x, px, py, v.u * 0.006, "255 246 226", swell(t, 0.2) * (0.6 + 0.4 * Math.exp(-(((t - 0.55) / 0.05) ** 2)))); }),
    fireworks: outside(13, 1.8, (x, t, v) => { x.globalCompositeOperation = "lighter"; for (let i = 0; i < 9; i++) { const when = 0.8 + i * 1.15, p = v.s - when, px = v.w * (0.3 + 0.48 * noise(i, v.seed)), py = v.sky(0.25 + 0.4 * noise(i, 2)), hue = pick2(i), big = v.u * (0.035 + 0.03 * noise(i, 3)); if (p < 0 && p > -0.8) { lampOf(x, px, mix(py, v.ground, -p / 0.8), v.u * 0.006, "255 210 150", 0.7); continue; } if (p < 0 || p > 2.2) continue; const grow = 1 - Math.exp(-p * 3.4), a = Math.max(0, 1 - p / 2.2) ** 1.4; for (let k = 0; k < 40; k++) { const th = (k / 40) * TAU, r = big * (k % 3 ? 1 : 0.6) * grow * (0.9 + noise(k, i) * 0.2), sx = px + Math.cos(th) * r, sy = py + Math.sin(th) * r + p * p * v.u * 0.006; x.strokeStyle = `rgb(${hue} / ${0.4 * a})`; x.lineWidth = v.u * 0.001; x.beginPath(); x.moveTo(mix(px, sx, 0.72), mix(py, sy, 0.7)); x.lineTo(sx, sy); x.stroke(); x.fillStyle = `rgb(${hue} / ${a * (0.6 + 0.4 * Math.sin(p * 9 + k))})`; blob(x, sx, sy, v.u * 0.0014); } lampOf(x, px, py, big * 1.1, hue, 0.22 * smooth(0, 0.12, p) * Math.exp(-p * 2.2)); } }),
    skyLanterns: outside([16, 20], 1.8, (x, t, v) => { for (let i = 0; i < 9; i++) { const p = t * 1.35 - noise(i) * 0.35; if (p < 0) continue; const s = v.u * (0.008 + 0.007 * noise(i, 1)), px = v.w * (0.28 + 0.46 * noise(i, 2)) + p * v.way * v.u * 0.08 + Math.sin(v.s * 0.6 + i) * v.u * 0.006, py = mix(v.line(0.72), v.sky(-0.2), p); lampOf(x, px, py, s * 3.4, "255 150 60", 0.42 * Math.min(1, p * 8)); const g = x.createLinearGradient(0, py - s, 0, py + s); g.addColorStop(0, "rgb(214 104 40)"); g.addColorStop(1, `rgb(255 ${205 + 20 * Math.sin(v.s * 5 + i)} 130)`); x.globalAlpha = Math.min(1, p * 8); x.fillStyle = g; x.beginPath(); x.moveTo(-s * 0.6 + px, py + s); x.lineTo(px + s * 0.6, py + s); x.lineTo(px + s * 0.8, py - s * 0.6); x.quadraticCurveTo(px, py - s * 1.4, px - s * 0.8, py - s * 0.6); x.fill(); x.globalAlpha = 1; } }),
    helicopter: outside([10, 13], 1.7, (x, t, v) => { const s = v.u * 0.035, px = v.along(0.08), py = v.sky(0.62) + Math.sin(v.s) * v.u * 0.004; x.translate(px, py); x.scale(v.way, 1); const g = x.createLinearGradient(0, 0, 0, s * 4); g.addColorStop(0, "rgb(225 235 255 / .34)"); g.addColorStop(1, "rgb(225 235 255 / 0)"); x.fillStyle = g; const sw = Math.sin(v.s * 0.9) * s; x.beginPath(); x.moveTo(s * 0.2, s * 0.2); x.lineTo(sw - s * 0.6, s * 4); x.lineTo(sw + s * 0.7, s * 4); x.fill(); x.rotate(0.08); x.fillStyle = NIGHT; blob(x, s * 0.08, 0, s * 0.42, s * 0.22); x.beginPath(); x.moveTo(-s * 0.2, -s * 0.14); x.lineTo(-s * 1.05, -s * 0.1); x.lineTo(-s * 1.12, -s * 0.3); x.lineTo(-s, -s * 0.03); x.lineTo(-s * 0.2, s * 0.1); x.fill(); x.fillRect(-s * 0.02, -s * 0.33, s * 0.06, s * 0.15); x.fillStyle = "rgb(150 165 200 / .35)"; blob(x, 0, -s * 0.34, s * (0.8 + 0.1 * Math.sin(v.s * 37)), s * 0.025); x.fillStyle = "rgb(120 180 220 / .5)"; blob(x, s * 0.28, -s * 0.03, s * 0.16, s * 0.12); lampOf(x, 0, s * 0.24, s * 0.35, "255 60 60", blink(v.s, 1.1)); lampOf(x, -s * 1.1, -s * 0.2, s * 0.25, "255 255 255", blink(v.s, 1.1, 0.5)); }),
    windowsWink: outside(12, 2.2, (x, t, v) => { // late workers: rows of windows come on, and go off again
      const px = v.w * (0.44 + 0.05 * v.seed / 6), cols = 6, rows = 9, cell = v.u * 0.0085; for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const on = noise(r * 7 + c, v.seed) * 0.4 + 0.05, off = 0.55 + noise(r * 7 + c, 9) * 0.38, k = smooth(on, on + 0.015, t) * (1 - smooth(off, off + 0.015, t)); if (k > 0) { x.fillStyle = `rgb(${noise(c, r) > 0.25 ? "255 206 130" : "190 215 255"} / ${0.85 * k})`; x.fillRect(px + c * cell * 1.5, v.line(0.62) + r * cell * 1.6, cell, cell * 0.95); } } }),
    bats: outside([6, 8], 1.4, (x, t, v) => { x.fillStyle = "rgb(8 8 18 / .92)"; for (let i = 0; i < 6; i++) { const own = v.s + i * 1.9, px = v.along(0.25) - v.way * i * v.u * 0.045 + Math.sin(own * 2.7) * v.u * 0.03, py = v.sky(0.45) + Math.sin(own * 2.1) * v.u * 0.035 + Math.sin(own * 5.3) * v.u * 0.01, s = v.u * (0.024 + noise(i) * 0.013), f = Math.sin(own * 19); x.save(); x.translate(px, py); x.scale(s, s); blob(x, 0, 0, 0.07, 0.12); ear(x, -0.04, -0.09, 0.025, 0.08, -0.2); ear(x, 0.04, -0.09, 0.025, 0.08, 0.2); for (const d of [1, -1]) { x.beginPath(); x.moveTo(0, -0.06); x.lineTo(d * 0.28, -0.2 - f * 0.2); x.lineTo(d * 0.58, -0.02 - f * 0.34); x.quadraticCurveTo(d * 0.44, 0.02 - f * 0.12, d * 0.38, 0.12 - f * 0.14); x.quadraticCurveTo(d * 0.26, 0.04, d * 0.2, 0.13); x.quadraticCurveTo(d * 0.1, 0.05, 0, 0.09); x.fill(); } x.restore(); } }),

    /* In the snow */
    owl: outside([7, 9], 2, (x, t, v) => { const s = v.u * 0.12, px = v.along(0.15), py = v.line(0.38) + Math.sin(t * 4) * v.u * 0.03, f = Math.sin(v.s * 5) * (Math.sin(v.s * 1.1) > 0 ? 0.75 : 0.12); x.translate(px, py); x.rotate(v.way * 0.06); x.fillStyle = "rgb(214 216 226 / .95)"; bird(x, s, f, { broad: 0.13, droop: 0.02 }); x.fillStyle = "rgb(120 122 140 / .5)"; bird(x, s * 0.92, f - 0.08, { broad: 0.02 }); x.fillStyle = "rgb(232 233 240)"; blob(x, 0, -s * 0.03, s * 0.075, s * 0.07); x.fillStyle = "rgb(40 34 30)"; for (const d of [-1, 1]) blob(x, d * s * 0.026, -s * 0.035, s * 0.011); }),
    deer: outside([14, 18], 2.2, (x, t, v) => { // walks out of the trees, listens, walks on
      const go = t < 0.4 ? t : t < 0.62 ? 0.4 : t - 0.22, s = v.u * 0.088, walk = go / 0.78, px = (v.way > 0 ? mix(-0.08, 1.08, walk) : mix(1.08, -0.08, walk)) * v.w, look = smooth(0.42, 0.46, t) * (1 - smooth(0.58, 0.62, t)); x.translate(px, v.line(0.80)); x.scale(v.way * s, s); x.fillStyle = x.strokeStyle = "rgb(58 44 40 / .94)"; beast(x, walk * v.w / s * 2.6, { leg: 0.72, deep: 0.17, thick: 0.07, neck: [0.66 - look * 0.05, -1.28 - look * 0.07], head: 0.075, snout: 0.15, stride: 0.3, more: (c, n, top) => { ear(c, n[0] - 0.05, n[1] - 0.05, 0.03, 0.14, -1); ear(c, n[0], n[1] - 0.06, 0.03, 0.14, 0.35); if (v.seed > 2.5) for (const d of [0, 0.07]) { limb(c, [[n[0] - 0.02 + d, n[1] - 0.06], [n[0] - 0.12 + d, n[1] - 0.26], [n[0] - 0.04 + d, n[1] - 0.5]], 0.028, 0.02); limb(c, [[n[0] - 0.11 + d, n[1] - 0.25], [n[0] + 0.05 + d, n[1] - 0.36]], 0.02, 0.018); } c.fillStyle = "rgb(226 224 226 / .9)"; blob(c, -0.49, top + 0.1, 0.045, 0.07); } }); }),
    fox: outside([7, 9], 2, (x, t, v) => { const s = v.u * 0.058, px = v.along(0.08); x.translate(px, v.line(0.86)); x.scale(v.way * s, s); x.fillStyle = x.strokeStyle = "rgb(156 74 34 / .95)"; const d = (t * v.w * 1.16) / s; beast(x, d * 4.6, { leg: 0.4, deep: 0.13, thick: 0.065, neck: [0.6, -0.68], head: 0.09, snout: 0.16, stride: 0.45, more: (c, n, top) => { ear(c, n[0] - 0.05, n[1] - 0.05, 0.045, 0.15, -0.25); ear(c, n[0] + 0.03, n[1] - 0.05, 0.04, 0.14, 0.15); c.beginPath(); c.moveTo(-0.44, top + 0.04); c.bezierCurveTo(-0.8, top - 0.05 + Math.sin(d * 4.6) * 0.04, -1.05, top + 0.08, -1.2, top + 0.26); c.bezierCurveTo(-0.95, top + 0.32, -0.65, top + 0.3, -0.42, top + 0.16); c.fill(); c.fillStyle = "rgb(240 236 232 / .95)"; blob(c, -1.13, top + 0.235, 0.09, 0.045, 0.45); } }); }),
    hare: outside([5, 7], 2, (x, t, v) => { const hops = 9, p = (t * hops) % 1, n = Math.floor(t * hops), k = (n + ease.soft(p)) / hops, s = v.u * 0.036, px = (v.way > 0 ? mix(-0.06, 1.06, k) : mix(1.06, -0.06, k)) * v.w, up = Math.sin(p * Math.PI); x.translate(px, v.line(0.90) - up * s * 0.65); x.scale(v.way * s, s); x.rotate((p - 0.5) * 0.7 * up); x.fillStyle = x.strokeStyle = "rgb(222 224 234 / .97)"; blob(x, 0, -0.36, 0.42 + up * 0.09, 0.24 - up * 0.04); blob(x, -0.24, -0.34, 0.26, 0.25); blob(x, 0.46, -0.58, 0.15, 0.12, 0.2); ear(x, 0.38, -0.64, 0.045, 0.42, -0.55 - up * 0.5); ear(x, 0.44, -0.66, 0.045, 0.42, -0.3 - up * 0.5); limb(x, [[-0.24, -0.2], [-0.24 - up * 0.36, -0.02]], 0.11, 0.09); limb(x, [[0.26, -0.24], [0.3 + up * 0.26, -0.02]], 0.08, 0.06); blob(x, -0.5, -0.42, 0.075); x.fillStyle = "rgb(30 26 30)"; blob(x, 0.5, -0.6, 0.022); }),
    aurora: outside([15, 19], 4, (x, t, v) => { x.globalCompositeOperation = "lighter"; const a = swell(t, 0.28), n = 60; for (const [k, hue, f] of [[0, "70 230 150", 0.3], [1, "120 130 240", 0.18]]) for (let i = 0; i < n; i++) { const q = i / n, px = v.w * q, y = v.line(f) + Math.sin(q * 6 + v.s * 0.3 + k * 2) * v.u * 0.035 + Math.sin(q * 15 - v.s * 0.4) * v.u * 0.012, long = v.u * (0.09 + 0.05 * Math.sin(q * 23 + v.s * 0.9 + k)), bright1 = (0.5 + 0.5 * Math.sin(q * 9 - v.s * 0.5 + k)) * a * 0.26, g = x.createLinearGradient(0, y - long, 0, y); g.addColorStop(0, `rgb(${hue} / 0)`); g.addColorStop(0.75, `rgb(${hue} / ${bright1})`); g.addColorStop(1, `rgb(${hue} / 0)`); x.fillStyle = g; x.fillRect(px, y - long, v.w / n + 1, long); } }),
    snowSlips: outside(6, 1.8, (x, t, v) => { // a branch lets go of its snow
      const px = v.w * (v.way > 0 ? 0.30 : 0.62), y0 = v.line(0.2), floor = v.line(0.88); for (let i = 0; i < 80; i++) { const p = v.s - 0.5 - noise(i) * 0.9; if (p < 0) continue; const heavy = noise(i, 1), y = y0 + noise(i, 2) * v.u * 0.02 + p * v.u * 0.05 + (heavy > 0.55 ? p * p * v.u * 0.11 : p * p * v.u * 0.018), sx = px + (noise(i, 3) - 0.5) * v.u * (0.05 + p * 0.03) + Math.sin(p * 3 + i) * v.u * 0.004; if (y > floor) continue; x.fillStyle = `rgb(235 240 252 / ${(heavy > 0.55 ? 0.8 : 0.35) * (1 - smooth(3.5, 5.2, p))})`; blob(x, sx, y, v.u * (heavy > 0.55 ? 0.0035 : 0.007) * (1 + p * 0.3)); } const settle = v.s - 2.1; if (settle > 0) for (let i = 0; i < 10; i++) lampOf(x, px + (i - 4.5) * v.u * 0.007 * (1 + settle * 0.5), floor - v.u * 0.005, v.u * 0.018 * (1 + settle * 0.5), "226 232 250", 0.16 * Math.exp(-settle * 1.1)); }),
    lampsInWoods: outside([14, 18], 2.4, (x, t, v) => { // people coming home by lantern light, in and out of the trees
      const walk = v.along(0.12); for (let i = 0; i < 3; i++) { const px = walk - v.way * i * v.u * 0.055, tree = smooth(-0.35, 0.15, Math.sin(px / v.u * 46 + 1)), y = v.line(0.74), s = v.u * 0.05; x.save(); x.globalAlpha = tree; x.translate(px, y); x.scale(v.way * s, s); x.fillStyle = x.strokeStyle = "rgb(22 24 38 / .95)"; person(x, v.s * 4.6 + i * 2, { coat: 0.05, hat: i === 1 }); x.restore(); lampOf(x, px + v.way * s * 0.16, y - s * 0.42 + Math.sin(v.s * 9 + i) * 0.7, v.u * 0.05, "255 176 84", (0.5 + 0.06 * Math.sin(v.s * 7 + i)) * tree); } }),
    eyesInWoods: outside(9, 1.6, (x, t, v) => { const px = v.w * (v.way > 0 ? 0.30 : 0.67), y = v.line(0.66), a = swell(t, 0.1); for (const [i, dx, dy] of [[0, 0, 0], [1, 0.035, 0.03]]) { const shut = [0.32, 0.5, 0.72].some((b) => Math.abs(t - b - i * 0.05) < 0.012) ? 0 : 1, turn = Math.sin(v.s * 0.6 + i) * v.u * 0.002; if (!shut || t < i * 0.2) continue; for (const d of [-1, 1]) lampOf(x, px + dx * v.u + turn + d * v.u * 0.0042, y + dy * v.u, v.u * 0.0055, "240 214 120", 0.85 * a); } }),
    robin: outside([9, 12], 1.3, (x, t, v) => { // on the window ledge, for a moment
      const there = smooth(0, 0.13, t) * (1 - smooth(0.88, 1, t)), hops = Math.floor(t * 9), hop = Math.max(0, Math.sin(((t * 9) % 1) * Math.PI * 3)) * ((t * 9) % 1 < 0.33 ? 1 : 0), s = v.u * 0.036, px = v.w * 0.44 + (hops % 4) * v.u * 0.012 - v.way * (1 - there) * v.w * 0.55, y = v.horizon; x.translate(px, y - s * 0.05 - (1 - there) * v.u * 0.16 - hop * s * 0.4); x.scale((noise(hops) > 0.5 ? 1 : -1) * s, s); if (there < 0.98) { x.fillStyle = "rgb(92 74 58)"; bird(x, 1.9, Math.sin(v.s * 26), { broad: 0.12 }); x.fillStyle = "#b8502a"; blob(x, 0, 0.02, 0.18, 0.12); return; } x.strokeStyle = "rgb(60 44 34)"; limb(x, [[-0.05, -0.25], [-0.03, 0]], 0.03, 0.03); limb(x, [[0.07, -0.25], [0.09, 0]], 0.03, 0.03); x.fillStyle = x.strokeStyle = "rgb(98 80 62)"; limb(x, [[-0.25, -0.4], [-0.62, -0.3]], 0.15, 0.1); blob(x, -0.02, -0.46, 0.33, 0.26, -0.35); x.fillStyle = "rgb(224 216 204)"; blob(x, 0.05, -0.33, 0.22, 0.14, -0.3); x.fillStyle = "#bb5328"; blob(x, 0.17, -0.54, 0.19, 0.2, -0.3); blob(x, 0.24, -0.73, 0.13, 0.11); x.fillStyle = "rgb(98 80 62)"; blob(x, 0.15, -0.8, 0.14, 0.1, -0.2); x.fillStyle = "#1c1512"; blob(x, 0.25, -0.79, 0.026); x.beginPath(); x.moveTo(0.35, -0.79); x.lineTo(0.47, -0.75); x.lineTo(0.35, -0.72); x.fill(); }),

    /* The café */
    passersBy: outside([10, 13], 6, (x, t, v) => { // outside the window on the right
      x.beginPath(); x.rect(v.at(0.88), 0, v.w, v.horizon); x.clip(); for (let i = 0; i < 3; i++) { const p = t * 2 - i * 0.42; if (p < 0 || p > 1) continue; const dir = i % 2 ? 1 : -1, s = v.u * 0.24, px = mix(v.at(0.84), v.at(1.04), dir > 0 ? p : 1 - p); x.save(); x.translate(px, v.line(0.98)); x.scale(dir * s, s); x.fillStyle = x.strokeStyle = ["rgb(70 48 42 / .72)", "rgb(48 58 72 / .72)", "rgb(110 60 44 / .72)"][i]; person(x, v.s * 5.2 + i, { coat: 0.05, hat: i === 2, hair: i === 1 }); x.restore(); } }),
    cafeWaiter: outside([8, 10], 6, (x, t, v) => { const s = v.u * 0.4, px = v.along(0.14); x.translate(px, v.horizon + s * 0.42); x.scale(v.way * s, s); x.fillStyle = x.strokeStyle = "rgb(52 32 24 / .8)"; person(x, v.s * 5, { arms: [[[0.1, -0.77], [0.18, -0.66], [0.28, -0.7]], [[-0.1, -0.77], [-0.12, -0.6], [-0.06, -0.48]]], extra: (c) => { c.fillStyle = "rgb(238 228 212 / .85)"; c.fillRect(-0.05, -0.66, 0.13, 0.26); c.fillRect(0.22, -0.73, 0.2, 0.016); c.fillRect(0.27, -0.79, 0.07, 0.06); } }); }),
    lostSparrow: outside(8, 3, (x, t, v) => { // a sparrow that has come in by mistake, up on the lamp and out again
      const spot = [v.at(0.422), v.line(0.17)], there = smooth(0, 0.22, t) * (1 - smooth(0.8, 1, t)), px = mix(t < 0.5 ? v.w * 1.06 : -v.w * 0.06, spot[0], there), py = mix(v.line(0.5), spot[1], there) - Math.sin(there * Math.PI) * v.u * 0.03, s = v.u * 0.034; x.translate(px, py); x.fillStyle = x.strokeStyle = "rgb(84 58 40 / .92)"; if (there < 0.98) return bird(x, s * 1.8, Math.sin(v.s * 24), { broad: 0.1 }); x.scale(Math.sin(v.s * 2.3) > 0 ? s : -s, s); blob(x, 0, -0.3, 0.3, 0.21, -0.35); blob(x, 0.2, -0.56, 0.14, 0.13); limb(x, [[-0.22, -0.22], [-0.56, -0.05]], 0.13, 0.09); x.fillStyle = "rgb(200 178 150 / .9)"; blob(x, 0.08, -0.24, 0.17, 0.11, -0.3); })
  };
  function pick2(i) { return ["255 190 90", "120 200 255", "255 110 140", "190 255 170", "230 170 255"][i % 5]; }

  /* ---------- Things that belong to one place ---------- */

  const local = {
    beerMat: props(async (group) => { const r = 0.46, map = picture(256, 256, (x) => { x.fillStyle = "#e6d4ab"; x.fillRect(0, 0, 256, 256); x.strokeStyle = "#7a1d1d"; x.lineWidth = 9; x.beginPath(); x.arc(128, 128, 112, 0, 7); x.stroke(); x.fillStyle = "#7a1d1d"; x.beginPath(); for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU, k = i % 2 ? 40 : 78; x.lineTo(128 + Math.cos(a) * k, 128 + Math.sin(a) * k); } x.fill(); x.strokeStyle = "rgb(120 70 30 / .35)"; x.lineWidth = 6; x.beginPath(); x.arc(150, 118, 70, 0.4, 5.4); x.stroke(); }), card = solid("#fff", { map, roughness: 0.95 }), disc = mesh(new THREE.Group(), new THREE.CylinderGeometry(r, r, 0.03, 56), [solid("#cbb78c", { roughness: 1 }), card, card]); await spinDown(group, disc, r, 0.03, 3.4); }),
    bottleCap: props(async (group) => { const cap = new THREE.Group(), tin = metal(pick("#b5302a", "#c9a24a", "#2f6a4d"), 0.35), ridge = new THREE.Shape(); for (let i = 0; i <= 84; i++) { const a = (i / 84) * TAU, k = 0.165 + 0.009 * Math.cos(a * 21); ridge[i ? "lineTo" : "moveTo"](Math.cos(a) * k, Math.sin(a) * k); } mesh(cap, extrude(ridge, 0.045), tin); mesh(cap, new THREE.CylinderGeometry(0.135, 0.158, 0.02, 40), tin, [0, 0.052, 0]); group.add(cap); await toss(cap, { ...thrown(), floor: 0.01, bounce: 0.5, slide: 1.8, seconds: 3.2, rest: flatDown }); await wait(1.5); await fade(group); }),
    champagneCork: props(async (group) => { const cork = new THREE.Group(), bark = solid("#b98b58", { roughness: 1 }), lay = new THREE.Quaternion().setFromAxisAngle(v3(0, 0, 1), Math.PI / 2); mesh(cork, new THREE.LatheGeometry([[0, -0.2], [0.13, -0.2], [0.105, -0.02], [0.1, 0.06], [0.15, 0.1], [0.15, 0.17], [0.09, 0.22], [0, 0.23]].map(([a, b]) => new THREE.Vector2(a, b)), 28), bark); mesh(cork, new THREE.CylinderGeometry(0.1, 0.12, 0.012, 24), metal("#d9b45a"), [0, 0.225, 0]); group.add(cork); const [l, r] = sides(2.5), way = either(1, -1); const drops = many(16, () => { const d = mesh(group, new THREE.SphereGeometry(between(0.012, 0.03), 8, 6), new THREE.MeshPhysicalMaterial({ color: "#fff1cc", roughness: 0.05, transparent: true, opacity: 0.75, envMapIntensity: 5 })); d.castShadow = false; return toss(d, { from: v3(way > 0 ? l - 0.2 : r + 0.2, between(1, 1.6), 2.5), v: [way * between(3, 8), between(4, 9), between(-0.6, 0.6)], floor: 0.01, bounce: 0.05, slide: 9, seconds: 2 }); }); await Promise.all([toss(cork, { from: v3(way > 0 ? l - 0.4 : r + 0.4, 1.4, 2.5), v: [way * (r - l) * 0.42, 9.5, 0.1], spin: [2, 3, -way * 17], floor: 0.12, bounce: 0.5, slide: 1.5, seconds: 3.4, rest: lay }), ...drops]); await wait(1.4); await fade(group); }),
    peanuts: props(async (group) => { const nut = new THREE.CapsuleGeometry(0.052, 0.05, 6, 12), roast = [solid("#c08a4c", { roughness: 0.6 }), solid("#a8743c", { roughness: 0.6 })], t0 = thrown(); await Promise.all(many(11, () => toss(mesh(group, nut, pick(...roast)), { from: t0.from.clone().add(v3(between(-0.3, 0.3), between(-0.3, 0.3), between(-0.3, 0.3))), v: [t0.v[0] * between(0.7, 1.4), between(0, 2), between(-0.3, 0.9)], spin: [between(-14, 14), between(-9, 9), between(-14, 14)], floor: 0.05, bounce: 0.34, slide: 4, seconds: 2.6, rest: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, between(0, 6), 0, "YXZ")) }))); await wait(1.8); await fade(group); }),
    poolBall: props(async (group) => { const n = pick("#c9991c", "#123f8c", "#a51d1d", "#0f0f10", "#1c6b3c"), stripe = Math.random() < 0.4, map = picture(256, 128, (x) => { x.fillStyle = stripe ? "#f1e9d6" : n; x.fillRect(0, 0, 256, 128); if (stripe) { x.fillStyle = n; x.fillRect(0, 34, 256, 60); } x.fillStyle = "#f4ecd9"; for (const cx of [64, 192]) { x.beginPath(); x.arc(cx, 64, 15, 0, 7); x.fill(); } }); await rollBy(mesh(group, new THREE.SphereGeometry(0.285, 48, 32), new THREE.MeshPhysicalMaterial({ map, roughness: 0.08, clearcoat: 1, envMapIntensity: 4 })), 0.285); }),
    dartThrow: props(async (group) => { const dart = new THREE.Group(), steel = metal("#c9c5bd"), flight = solid(pick("#c2282a", "#2b7fb0", "#e0b030"), { side: THREE.DoubleSide, roughness: 0.6 }), lay = [Math.PI / 2, 0, 0]; mesh(dart, new THREE.CylinderGeometry(0.012, 0.002, 0.28, 10), steel, [0, 0, -0.44], [-Math.PI / 2, 0, 0]); mesh(dart, new THREE.CylinderGeometry(0.036, 0.036, 0.42, 18), metal("#b58a44"), [0, 0, -0.1], lay); mesh(dart, new THREE.CylinderGeometry(0.014, 0.014, 0.4, 10), solid("#16120f"), [0, 0, 0.3], lay); for (const a of [0, Math.PI / 2]) { const f = new THREE.PlaneGeometry(0.26, 0.24).rotateX(Math.PI / 2); mesh(dart, f, flight, [0, 0, 0.42], [0, 0, a]); } group.add(dart); const at = inFront(), way = either(1, -1), [l, r] = sides(2.5), from = v3(way > 0 ? l - 1 : r + 1, 3.4, 3.4), tip = v3(at.x, 0.36, at.z), aim = tip.clone().sub(from).setY(-(3.4 - 0.36) - 1.4); await still(0.55, (t) => { dart.position.lerpVectors(from, tip, t); dart.position.y += Math.sin(t * Math.PI) * 0.35; dart.lookAt(dart.position.clone().sub(aim)); dart.rotateZ(t * 5); }); const q = dart.quaternion.clone(); await still(0.9, (t) => { dart.quaternion.copy(q); dart.rotateX(Math.sin(t * 42) * 0.09 * (1 - t) ** 2); }); await wait(2); await fade(group); }),
    streamers: props(async (group) => { const [l, r] = sides(2); await Promise.all(many(5, async (i) => { const n = 90, geo = new THREE.BufferGeometry(), at = new Float32Array(n * 6), idx = []; for (let k = 0; k < n - 1; k++) idx.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2); geo.setAttribute("position", new THREE.BufferAttribute(at, 3)); geo.setIndex(idx); const ribbon = mesh(group, geo, solid(["#e0457f", "#3aa0d8", "#f0b83a", "#7ac25a", "#e9e2d2"][i], { side: THREE.DoubleSide, roughness: 0.7 })), x = between(l + 0.8, r - 0.8), z = between(0.9, 2.6), a = between(0, 6), dir = either(1, -1); ribbon.frustumCulled = false; ribbon.visible = false; await wait(0.05 + i * 0.35); ribbon.visible = true; await still(4.6, (t) => { const long = Math.min(1, t * 2.2), top = 8.6 - smooth(0.35, 1, t) * 11.5; for (let k = 0; k < n; k++) { const f = k / n, y = top - f * 4.6 * long, tight = 0.1 + 0.16 * f, th = f * 24 + a + t * 3; for (let s = 0; s < 2; s++) at.set([x + dir * f * 0.5 + Math.cos(th) * tight, y + s * 0.11, z + Math.sin(th) * tight], (k * 2 + s) * 3); } geo.attributes.position.needsUpdate = true; geo.computeVertexNormals(); }); ribbon.visible = false; })); }),

    foilUnicorn: props(async (group) => { // somebody has left a small foil figure on the desk
      const foil = solid("#d9dbe2", { metalness: 1, roughness: 0.22, flatShading: true, side: THREE.DoubleSide, envMapIntensity: 6 }), u = new THREE.Group(), tri = (...p) => { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p.flat(), 3)); g.computeVertexNormals(); mesh(u, g, foil); };
      for (const s of [1, -1]) { const w = s * 0.07; tri([-0.3, 0.36, w], [0.26, 0.4, w * 0.8], [0, 0.56, 0], [-0.3, 0.36, w], [-0.34, 0.54, 0], [0, 0.56, 0], [0.26, 0.4, w * 0.8], [0.34, 0.56, 0], [0, 0.56, 0], [0.26, 0.42, w * 0.8], [0.44, 0.86, 0], [0.24, 0.58, 0], [0.42, 0.88, 0], [0.62, 0.7, w * 0.3], [0.38, 0.72, w * 0.5], [-0.3, 0.38, w], [-0.36, 0, w], [-0.22, 0.38, w], [0.14, 0.4, w], [0.2, 0, w], [0.27, 0.42, w * 0.8]); } tri([0.44, 0.86, 0.012], [0.66, 1.16, 0], [0.48, 0.82, -0.012]); tri([-0.33, 0.52, 0.01], [-0.56, 0.3, 0], [-0.33, 0.42, -0.01]);
      group.add(u); const at = inFront(), face = between(-0.6, 0.6); await still(1.5, (t) => { u.position.set(at.x, 0, at.z + (1 - ease.out(t)) * 2.6); u.rotation.y = face + (1 - ease.out(t)) * 0.7; }); await still(4.2, (t) => { u.rotation.y = face + Math.sin(t * 3) * 0.05; }); await fade(group, 1.8); }),
    cableSparks: props(async (group) => { const at = v3(sides(2)[either(0, 1)] * 0.92, 0.15, 2.3), dir = Math.sign(-at.x) || 1; for (let burst = 0; burst < 3; burst++) { await Promise.all(many(16, async () => { const s = puff(group, pick("#ffd08a", "#cfeaff", "#ffb060")), size = between(0.07, 0.15), life = between(0.5, 1); s.scale.setScalar(size); await toss(s, { from: at, v: [dir * between(0.5, 4.5), between(2, 7), between(-0.6, 1.2)], floor: 0.03, bounce: 0.4, slide: 1.5, seconds: life }).then(() => { s.visible = false; }); })); await wait(between(0.5, 0.9)); } }),
    lightCube: props(async (group, clock) => { // a little projector's idle picture
      const cube = new THREE.Group(), lines = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.62, 0.62, 0.62)), new THREE.LineBasicMaterial({ color: "#5fe3ff", transparent: true, toneMapped: false })), inner = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.OctahedronGeometry(0.3)), new THREE.LineBasicMaterial({ color: "#ff5fb4", transparent: true, toneMapped: false })), puck = mesh(group, new THREE.CylinderGeometry(0.2, 0.23, 0.07, 40), metal("#2a2a30", 0.4)), cone = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.75, 32, 1, true).rotateX(Math.PI), bright("#38c8ff", { opacity: 0.07, side: THREE.DoubleSide })); cube.add(lines, inner); group.add(cube, cone); const at = inFront(); await still(9, (t) => { const k = smooth(0.14, 0.24, t) * (1 - smooth(0.82, 0.9, t)), slide = t < 0.12 ? 1 - ease.out(t / 0.12) : t > 0.9 ? ease.in((t - 0.9) / 0.1) : 0; puck.position.set(at.x, 0.035, at.z + slide * 3); cone.position.set(at.x, 0.45, at.z); cube.position.set(at.x, 1.05 + Math.sin(clock.time * 1.6) * 0.05, at.z); cube.rotation.set(clock.time * 0.5, clock.time * 0.8, 0); inner.rotation.y = -clock.time * 1.7; lines.material.opacity = k * 0.9; inner.material.opacity = k * 0.8; cone.material.opacity = k * 0.07; cube.scale.setScalar(0.2 + 0.8 * k); }); }),
    scoutDrone: props(async (group, clock) => { const d = new THREE.Group(), shell = solid("#23242b", { roughness: 0.35, metalness: 0.5, envMapIntensity: 4 }), eye = new THREE.Mesh(new THREE.SphereGeometry(0.07, 18, 12), bright("#ff3b4e")); mesh(d, new THREE.SphereGeometry(0.2, 28, 20), shell).scale.set(1, 0.6, 1.2); eye.position.set(0, 0, 0.2); d.add(eye); const rotors = many(4, (i) => { const a = (i + 0.5) * Math.PI / 2, x = Math.cos(a) * 0.38, z = Math.sin(a) * 0.38; mesh(d, new THREE.CylinderGeometry(0.018, 0.018, 0.4, 8), shell, [x / 2, 0.03, z / 2], [Math.PI / 2, 0, -a + Math.PI / 2]).rotation.set(0, -a, Math.PI / 2); mesh(d, new THREE.TorusGeometry(0.17, 0.012, 8, 36).rotateX(Math.PI / 2), shell, [x, 0.06, z]); const b = mesh(d, new THREE.BoxGeometry(0.3, 0.006, 0.025), shell, [x, 0.07, z]); return b; }); const halo = puff(d, "#ff4a5c", { opacity: 0.5 }); halo.scale.setScalar(0.4); halo.position.set(0, 0, 0.26); group.add(d); const m = middle(), [l, r] = sides(1.6), way = either(1, -1), path = new THREE.CatmullRomCurve3([v3(way > 0 ? l - 1 : r + 1, 4.6, 1), v3(m.x - way * 1.8, 3.1, 1.8), v3(m.x, 2.7, 2.3), v3(m.x + way * 0.6, 2.9, 2.2), v3(m.x + way * 2, 3.6, 1.6), v3(way > 0 ? r + 1.4 : l - 1.4, 5.2, 1)]); let bx = 0; await still(9, (t) => { path.getPoint(Math.min(1, smooth(0, 0.4, t) * 0.38 + t * 0.12 + smooth(0.6, 1, t) * 0.5), d.position); d.position.y += Math.sin(clock.time * 3) * 0.05; const v = d.position.x - bx; bx = d.position.x; d.rotation.set(0.12, Math.sin(t * 9) * 0.5, Math.max(-0.35, Math.min(0.35, -v * 6))); rotors.forEach((b, i) => { b.rotation.y = clock.time * (i % 2 ? 53 : -53); }); const k = 0.65 + 0.35 * Math.sin(clock.time * 3.2); eye.material.opacity = k; halo.material.opacity = 0.45 * k; }); }),

    crab: props(async (group, clock) => { const c = new THREE.Group(), shell = new THREE.MeshPhysicalMaterial({ color: "#c2542c", roughness: 0.45, clearcoat: 0.5, envMapIntensity: 2 }), dark = solid("#16100d", { roughness: 0.15 }); mesh(c, new THREE.SphereGeometry(0.26, 28, 18), shell, [0, 0.2, 0]).scale.set(1.25, 0.5, 0.85); const legs = many(6, (i) => { const s = i % 2 ? 1 : -1, leg = new THREE.Group(); mesh(leg, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v3(0, 0, 0), v3(s * 0.18, 0.1, 0), v3(s * 0.3, -0.18, 0.02)]), 10, 0.024, 7), shell); leg.position.set(s * 0.24, 0.19, -0.08 + Math.floor(i / 2) * 0.12); c.add(leg); return leg; }), claws = [1, -1].map((s) => { const k = new THREE.Group(); mesh(k, new THREE.CapsuleGeometry(0.035, 0.16, 4, 8), shell, [s * 0.06, 0, 0.08], [1.1, 0, -s * 0.5]); mesh(k, new THREE.SphereGeometry(0.1, 16, 12), shell, [s * 0.1, 0.05, 0.22]).scale.set(0.7, 0.6, 1.15); const nip = mesh(k, new THREE.ConeGeometry(0.035, 0.16, 10), shell, [s * 0.06, 0.07, 0.35], [Math.PI / 2, 0, 0]); mesh(k, new THREE.ConeGeometry(0.035, 0.15, 10), shell, [s * 0.14, 0.05, 0.34], [Math.PI / 2, 0, 0]); k.position.set(s * 0.26, 0.2, 0.12); k.userData.nip = nip; c.add(k); return k; }); for (const s of [1, -1]) { mesh(c, new THREE.CylinderGeometry(0.012, 0.012, 0.1, 6), shell, [s * 0.07, 0.34, 0.14]); mesh(c, new THREE.SphereGeometry(0.03, 10, 8), dark, [s * 0.07, 0.4, 0.14]); } group.add(c); const way = either(1, -1), z = 2.7, [l, r] = sides(z), at = (f) => (way > 0 ? mix(l - 0.7, r + 0.7, f) : mix(r + 0.7, l - 0.7, f)); const scuttle = (a, b, s) => tween(s, (t) => { c.position.set(at(mix(a, b, t)), Math.abs(Math.sin(clock.time * 26)) * 0.02, z); c.rotation.y = Math.sin(clock.time * 3) * 0.1; legs.forEach((leg, i) => { leg.rotation.z = Math.sin(clock.time * 24 + i * 1.9) * 0.28; }); }, ease.soft); await scuttle(0, 0.45, 2.4); await still(1.8, (t) => { claws.forEach((k, i) => { k.rotation.x = -0.7 * Math.sin(t * Math.PI); k.userData.nip.rotation.z = Math.abs(Math.sin(t * 14 + i)) * 0.45; }); }); await scuttle(0.45, 1, 2.2); }),
    shell: props(async (group) => { const n = 260, w = 22, at = [], idx = []; for (let i = 0; i <= n; i++) { const th = (i / n) * TAU * 3.6, k = Math.exp(th * 0.105) * 0.034, r = k * 1.05, y = 0.42 - k * 1.9; for (let j = 0; j <= w; j++) { const a = (j / w) * TAU, bump = 1 + 0.05 * Math.cos(th * 9); at.push(Math.cos(th) * (r + Math.cos(a) * k * bump), y + Math.sin(a) * k * 1.25 * bump, Math.sin(th) * (r + Math.cos(a) * k * bump)); if (i < n && j < w) { const q = i * (w + 1) + j; idx.push(q, q + 1, q + w + 1, q + 1, q + w + 2, q + w + 1); } } } const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(at, 3)); geo.setIndex(idx); geo.computeVertexNormals(); const s = mesh(group, geo, new THREE.MeshPhysicalMaterial({ color: "#e8c4a4", roughness: 0.4, clearcoat: 0.4, side: THREE.DoubleSide, envMapIntensity: 2 })), land = inFront(), way = either(1, -1); s.scale.setScalar(1.15); const lay = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, between(0, 6), 1.75, "YXZ")); await still(2.2, (t) => { const g = ease.out(t); s.position.set(land.x + way * (1 - g) * 1.4, 0.3, land.z + (1 - g) * 2.4); s.quaternion.copy(lay); s.rotateY((1 - g) * 7 * way); s.rotateX(Math.sin(t * 16) * 0.12 * (1 - t)); }); await wait(2.6); await fade(group); }),
    seaSpray: props(async (group) => { const drop = new THREE.SphereGeometry(1, 8, 6), wet = new THREE.MeshPhysicalMaterial({ color: "#fff3ea", roughness: 0.02, transparent: true, opacity: 0.6, envMapIntensity: 6 }), [l, r] = sides(2); const mist = many(12, () => { const p = puff(group, "#fff0e6", { opacity: 0 }), x = between(l, r); return still(3.4, (t) => { p.position.set(x + t * 0.8, 0.4 + ease.out(t) * 2.2, 0.8); p.scale.setScalar(0.8 + t * 1.8); p.material.opacity = 0.11 * swell(t, 0.3); }); }); await Promise.all([...mist, ...many(46, async () => { const d = mesh(group, drop, wet); d.castShadow = false; d.scale.setScalar(between(0.012, 0.035)); d.visible = false; await wait(between(0.02, 0.6)); d.visible = true; await toss(d, { from: v3(between(l, r), between(0.2, 1), between(-0.5, 1.4)), v: [between(-1, 1.6), between(5, 11), between(0.4, 2.2)], floor: 0.012, bounce: 0, slide: 20, seconds: between(1.5, 2.2) }); })]); await wait(0.6); await fade(group, 1.6); }),
    sandDrift: props(async (group, clock) => { const n = 420, at = new Float32Array(n * 3), own = many(n, () => [between(0, 1), between(1.9, 3.5), between(0.5, 1.3), between(0, 6)]), [l, r] = sides(2.6), way = either(1, -1), geo = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(at, 3)), grains = new THREE.PointsMaterial({ color: "#c79a6a", size: 0.03, transparent: true, depthWrite: false }), cloud = new THREE.Points(geo, grains); cloud.frustumCulled = false; group.add(cloud); await still(7, (t) => { const wind = clock.time * 0.24 + Math.sin(clock.time * 1.3) * 0.04; for (let i = 0; i < n; i++) { const [a, z, v, s] = own[i], p = (a + wind * v) % 1, snake = Math.sin(p * 9 + z * 2); at.set([way > 0 ? mix(l - 1, r + 1, p) : mix(r + 1, l - 1, p), 0.015 + Math.max(0, Math.sin(clock.time * 5 * v + s)) * 0.08, z + snake * 0.12], i * 3); } geo.attributes.position.needsUpdate = true; grains.opacity = 0.75 * swell(t, 0.22); }); }),

    nightBreeze: props(async (group) => { // a paper napkin goes by on the wind
      const flat = new THREE.PlaneGeometry(1.1, 1.1, 10, 10).rotateX(-Math.PI / 2), base = flat.attributes.position.array.slice(), napkin = mesh(group, flat, solid("#ece8e2", { side: THREE.DoubleSide, roughness: 0.95 })), p = flat.attributes.position; await fly(napkin, across(1.8, [1.4, 4.4]), 4.6, (t) => { const s = t * 20; for (let i = 0; i < p.count; i++) { const x = base[i * 3], z = base[i * 3 + 2]; p.setY(i, Math.sin(x * 3.4 + s) * 0.14 + Math.cos(z * 3 - s * 0.8) * 0.12 + x * z * 0.25); } p.needsUpdate = true; flat.computeVertexNormals(); napkin.rotateX(Math.sin(t * 8) * 0.9); napkin.rotateZ(t * 5); }); }),

    snowBlowsIn: props(async (group, clock) => { const n = 150, at = new Float32Array(n * 3), own = many(n, () => [between(0, 1), between(0, 1), between(-0.5, 3.4), between(0.6, 1.3), between(0, 6)]), [l, r] = sides(1.5), geo = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(at, 3)), flakes = new THREE.PointsMaterial({ map: spark, color: "#f4f7ff", size: 0.15, transparent: true, depthWrite: false, toneMapped: false }), cloud = new THREE.Points(geo, flakes); cloud.frustumCulled = false; group.add(cloud); await still(8.5, (t) => { for (let i = 0; i < n; i++) { const [a, b, z, v, s] = own[i], p = (b + clock.time * 0.14 * v) % 1; at.set([mix(l - 1, r + 1, (a + p * 0.35) % 1) + Math.sin(clock.time * 1.7 * v + s) * 0.3, 6.2 * (1 - p), z], i * 3); } geo.attributes.position.needsUpdate = true; flakes.opacity = 0.8 * swell(t, 0.25); }); }),
    embers: props(async (group) => { const [l, r] = sides(2.4), x0 = either(l + 0.4, r - 0.4); await Promise.all(many(24, async () => { const e = puff(group, pick("#ff9a3c", "#ffb45e", "#ff7a2a"), { opacity: 0 }), a = between(0, 6), size = between(0.06, 0.13), up = between(3.5, 6.5); await wait(between(0.02, 3.2)); await still(between(2.4, 4), (t) => { e.position.set(x0 + Math.sin(t * 6 + a) * 0.5 * (0.3 + t) + Math.sign(-x0) * t * 1.1, -0.5 + t * up, 2.4 + Math.cos(t * 5 + a) * 0.4); e.scale.setScalar(size * (1 - t * 0.5)); e.material.opacity = swell(t, 0.2) * (0.65 + 0.35 * Math.sin(t * 9 + a)); }); })); }),
    pineCone: props(async (group) => { const cone = new THREE.Group(), scale = new THREE.SphereGeometry(0.085, 8, 6), bark = [solid("#6b4426", { roughness: 0.95 }), solid("#84583a", { roughness: 0.95 })]; mesh(cone, new THREE.SphereGeometry(0.2, 16, 12), bark[0]).scale.set(0.8, 1.5, 0.8); for (let i = 0; i < 64; i++) { const f = i / 64, a = i * 2.39996, r = 0.23 * Math.sin(Math.PI * Math.min(1, f * 0.88 + 0.12)) ** 0.8; const s = mesh(cone, scale, bark[i % 2], [Math.cos(a) * r, -0.3 + f * 0.64, Math.sin(a) * r]); s.scale.set(0.95, 0.42, 1); s.rotation.set(0.5 * Math.sin(a), -a + Math.PI / 2, 0.5); } group.add(cone); await toss(cone, { ...thrown(), floor: 0.25, bounce: 0.3, slide: 1.7, seconds: 3.2, rest: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, between(0, 6), 1.45, "YXZ")) }); await wait(2); await fade(group); }),
    acorn: props(async (group) => { const a = new THREE.Group(); mesh(a, new THREE.LatheGeometry([[0, -0.2], [0.02, -0.19], [0.09, -0.12], [0.125, 0], [0.12, 0.08], [0, 0.1]].map(([x, y]) => new THREE.Vector2(x, y)), 28), new THREE.MeshPhysicalMaterial({ color: "#a8682c", roughness: 0.3, clearcoat: 0.6, envMapIntensity: 2 })); mesh(a, new THREE.SphereGeometry(0.145, 24, 12, 0, TAU, 0, Math.PI / 2), solid("#5c3f22", { roughness: 1 }), [0, 0.06, 0]).scale.y = 0.65; mesh(a, new THREE.CylinderGeometry(0.012, 0.016, 0.08, 6), solid("#4a321b"), [0, 0.18, 0]); group.add(a); await rollThenRest(a); await wait(1.6); await fade(group); }),

    coffeeBeans: props(async (group) => { const bean = new THREE.SphereGeometry(0.075, 16, 12); bean.scale(1, 0.62, 0.72); const roast = [solid("#3a1f10", { roughness: 0.4, envMapIntensity: 2 }), solid("#2c160b", { roughness: 0.4, envMapIntensity: 2 })], slit = new THREE.BoxGeometry(0.13, 0.006, 0.012), dark = solid("#140903"), t0 = thrown(); await Promise.all(many(15, () => { const b = mesh(group, bean, pick(...roast)); mesh(b, slit, dark, [0, 0.045, 0]).castShadow = false; return toss(b, { from: t0.from.clone().add(v3(between(-0.3, 0.3), between(-0.4, 0.4), between(-0.3, 0.3))), v: [t0.v[0] * between(0.6, 1.5), between(0, 2), between(-0.3, 1)], spin: [between(-14, 14), between(-9, 9), between(-14, 14)], floor: 0.045, bounce: 0.36, slide: 3.4, seconds: 2.7, rest: new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), between(0, 6)) }); })); await wait(2); await fade(group); }),
    sugarCubes: props(async (group) => { const grain = picture(64, 64, (x) => { x.fillStyle = "#f3ede2"; x.fillRect(0, 0, 64, 64); for (let i = 0; i < 700; i++) { x.fillStyle = pick("#ffffff", "#e2d9ca", "#d5cbbb"); x.fillRect(Math.random() * 64, Math.random() * 64, 1.4, 1.4); } }), white = solid("#fff", { map: grain, roughness: 0.75 }), s = 0.24, cube = new THREE.BoxGeometry(s, s, s), t0 = thrown(); await Promise.all(many(3, (i) => toss(mesh(group, cube, white), { ...t0, from: t0.from.clone().add(v3(i * 0.35, i * 0.4, i * 0.24)), v: t0.v.map((a) => a * (0.8 + i * 0.2)), spin: t0.spin.map((a) => a * (0.5 + i * 0.3)), floor: s / 2, bounce: 0.22, slide: 4, seconds: 2.6, rest: new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), between(0, 1.5)) }))); await wait(1.8); await fade(group); }),
    teaspoon: props(async (group) => { const spoon = new THREE.Group(), silver = metal("#d6d2ca", 0.16), bowl = new THREE.SphereGeometry(0.15, 28, 14, 0, TAU, Math.PI / 2, Math.PI / 2); silver.side = THREE.DoubleSide; mesh(spoon, bowl, silver, [-0.5, 0.075, 0]).scale.set(1.45, 0.5, 1); mesh(spoon, new THREE.TubeGeometry(new THREE.CatmullRomCurve3([v3(-0.3, 0.07, 0), v3(-0.1, 0.1, 0), v3(0.3, 0.05, 0), v3(0.62, 0.035, 0)]), 24, 0.026, 10), silver).scale.z = 1.5; mesh(spoon, new THREE.SphereGeometry(0.06, 14, 10), silver, [0.64, 0.035, 0]).scale.set(1.5, 0.4, 1); group.add(spoon); const at = inFront(), face = between(-0.5, 0.5), way = either(1, -1); await still(1.3, (t) => { const g = ease.out(t); spoon.position.set(at.x, (1 - g) * 0.6, at.z + (1 - g) * 2.2); spoon.rotation.set(0, face + way * (1 - g) * 2.4, 0); }); await still(1.6, (t) => { const k = Math.exp(-t * 4); spoon.rotation.set(Math.sin(t * 46) * 0.16 * k, face, Math.abs(Math.sin(t * 40)) * 0.09 * k); }); await wait(2); await fade(group); }),
    coffeeCup: props(async (group, clock) => { // someone sets a coffee down, thinks better of it, and takes it back
      const cup = new THREE.Group(), glaze = new THREE.MeshPhysicalMaterial({ color: "#efe7da", roughness: 0.18, clearcoat: 1, side: THREE.DoubleSide, envMapIntensity: 2.5 }), lathe = (p) => new THREE.LatheGeometry(p.map(([a, b]) => new THREE.Vector2(a, b)), 56); mesh(cup, lathe([[0, 0.02], [0.3, 0.03], [0.62, 0.09], [0.64, 0.11], [0.6, 0.11], [0.3, 0.055], [0, 0.05]]), glaze); mesh(cup, lathe([[0, 0.07], [0.19, 0.07], [0.21, 0.1], [0.33, 0.27], [0.39, 0.5], [0.4, 0.56], [0.38, 0.56], [0.36, 0.48], [0.3, 0.28], [0, 0.12]]), glaze); mesh(cup, new THREE.TorusGeometry(0.13, 0.032, 10, 28, Math.PI * 1.25), glaze, [0.41, 0.34, 0], [0, 0, -Math.PI * 0.62]);
      const latte = picture(128, 128, (x) => { x.fillStyle = "#7a4520"; x.fillRect(0, 0, 128, 128); x.fillStyle = "#e9cfa6"; x.beginPath(); x.moveTo(64, 104); x.bezierCurveTo(10, 66, 26, 22, 64, 44); x.bezierCurveTo(102, 22, 118, 66, 64, 104); x.fill(); x.strokeStyle = "#8f5a2e"; x.lineWidth = 4; for (const k of [0.7, 0.42]) { x.beginPath(); x.moveTo(64, 64 + 34 * k); x.bezierCurveTo(64 - 44 * k, 64, 64 - 32 * k, 64 - 34 * k, 64, 64 - 14 * k); x.bezierCurveTo(64 + 32 * k, 64 - 34 * k, 64 + 44 * k, 64, 64, 64 + 34 * k); x.stroke(); } }); mesh(cup, new THREE.CircleGeometry(0.365, 40).rotateX(-Math.PI / 2), solid("#fff", { map: latte, roughness: 0.3 }), [0, 0.49, 0]).castShadow = false;
      group.add(cup); const steam = many(14, () => puff(cup, "#fff4e4", { opacity: 0 })), at = inFront(), seeds = steam.map(() => [between(0, 1), between(0, 6)]); cup.rotation.y = -0.6; clock.step = (_, time) => steam.forEach((p, i) => { const [o, a] = seeds[i], f = (time * 0.33 + o) % 1; p.position.set(Math.sin(f * 5 + a) * 0.14 * (0.4 + f), 0.55 + f * 1.5, Math.cos(f * 4 + a) * 0.09); p.scale.setScalar(0.24 + f * 0.55); p.material.opacity = 0.12 * Math.sin(f * Math.PI); }); const slide = (from, to, s, curve) => tween(s, (t) => { cup.position.set(at.x, 0, at.z + mix(from, to, t)); }, curve); await slide(3, 0, 1.6, ease.out); await wait(6); await slide(0, 3.2, 1.3, ease.in); }),
    macaron: props(async (group) => { const m = new THREE.Group(), hue = pick("#d98a96", "#a9b978", "#d9b46a", "#a98ab8"), crust = solid(hue, { roughness: 0.7 }), half = [[0, 0.17], [0.16, 0.165], [0.27, 0.12], [0.3, 0.06], [0.29, 0.045]].map(([a, b]) => new THREE.Vector2(a, b)); for (const s of [0, Math.PI]) { mesh(m, new THREE.LatheGeometry(half, 40), crust, null, [s, 0, 0]).material.side = THREE.DoubleSide; mesh(m, new THREE.TorusGeometry(0.28, 0.022, 7, 48).rotateX(Math.PI / 2), crust, [0, s ? -0.045 : 0.045, 0]); } mesh(m, new THREE.CylinderGeometry(0.265, 0.265, 0.075, 40), solid("#f3e6d0")); const on = new THREE.Group().add(m); m.rotation.x = Math.PI / 2; group.add(on); await rollBy(on, 0.3, { seconds: 4.4, wander: 0.15 }); })
  };
  async function rollThenRest(thing) {
    const t0 = thrown();
    await toss(thing, { ...t0, floor: 0.12, bounce: 0.36, slide: 1.4, seconds: 3.2, rest: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, between(0, 6), 1.35, "YXZ")) });
  }

  return { ...table, ...air, ...hands, ...light, ...shadow, ...distant, ...local };
}
