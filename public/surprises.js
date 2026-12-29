// Every so often something small happens in the room. Which one, when, and how it
// goes are all left to chance; none comes round again until the others have had a turn.
import * as THREE from "three";
import { ease } from "./stage.js";
import { glow } from "./paint.js";
import { shuffleBag } from "./shuffle-bag.js";
import { drawCat } from "./cat.js";
import { EVENTS, createEvents } from "./events.js";

const between = (a, b) => a + Math.random() * (b - a);
const either = (a, b) => (Math.random() < 0.5 ? a : b);
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Rises from 0 to 1 and back over t = 0..1. */
const swell = (t, edge = 0.2) => smooth(0, edge, t) * (1 - smooth(1 - edge, 1, t));

// The photograph is on another canvas, and a browser drops light that has no opacity of
// its own. So glowing things are drawn as bright, see-through paint.
const glowing = { transparent: true, depthWrite: false, toneMapped: false };

/** far: a canvas between the photograph and the live layer, for things out in the view. */
export function createSurprises({ stage, room, shadows, far = null }) {
  const { tween, act } = stage;
  const spark = glow([255, 255, 255]);
  const lampAt = () => stage.toStage(stage.space.lamp);
  const middle = () => stage.toStage(stage.space.spindle);
  const wallZ = () => -stage.space.wall * 10;
  /** How far left and right of the centre can be seen, this deep into the room. */
  function sides(z) {
    const from = new THREE.Vector3(), at = (x) => {
      from.set(x, 0, 0.5).unproject(stage.camera).sub(stage.camera.position);
      return stage.camera.position.x + from.x * ((z - stage.camera.position.z) / from.z);
    };
    return [at(-1), at(1)];
  }

  /* ---------- Shadows on the wall, drawn flat and blurred ---------- */

  const x = shadows.getContext("2d");
  let onScreen = null, here = { id: "home" };
  /** The other players stand taller than the turntable. Their outlines, on screen: [x, y, z, width, depth, height] each. */
  const BODIES = {
    dial: { at: [0.015, 0.02], boxes: [[0, 0, 0.01, 0.39, 0.135, 0.205], [0, 0, 0.21, 0.26, 0.02, 0.035]] },
    screen: { at: [0.02, -0.01], boxes: [[0, 0.147, 0.014, 0.345, 0.07, 0.218]] },
    tuner: { at: [0.03, 0.02], boxes: [[-0.208, -0.015, 0, 0.128, 0.15, 0.236], [0.208, -0.015, 0, 0.128, 0.15, 0.236], [0, 0.008, 0, 0.268, 0.2, 0.216]] }
  };
  function playerOutlines() {
    const { marks, geometry, layout } = onScreen, body = marks && Object.entries(BODIES).find(([name]) => marks.marks?.[name])?.[1];
    if (!body) return [];
    const [px, py] = geometry.space.plinth, { turn = 0, scale = 1 } = marks, c = Math.cos(turn), s = Math.sin(turn), dx = body === BODIES.tuner && layout === "tall" ? 0 : body.at[0], corner = new THREE.Vector3();
    return body.boxes.map(([bx, by, bz, w, d, h]) => {
      const points = [];
      for (const i of [-0.5, 0.5]) for (const j of [-0.5, 0.5]) for (const k of [0, 1]) {
        const lx = bx + i * w, ly = by + j * d;
        corner.copy(stage.toStage([px + dx + (lx * c - ly * s) * scale, py + body.at[1] + (lx * s + ly * c) * scale, (bz + k * h) * scale])).project(stage.camera);
        points.push([(corner.x * 0.5 + 0.5) * shadows.clientWidth, (0.5 - corner.y * 0.5) * shadows.clientHeight]);
      }
      return hull(points);
    });
  }
  function hull(points) {
    const sorted = points.sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (all) => {
      const line = [];
      for (const p of all) {
        while (line.length > 1 && (line.at(-1)[0] - line.at(-2)[0]) * (p[1] - line.at(-2)[1]) <= (line.at(-1)[1] - line.at(-2)[1]) * (p[0] - line.at(-2)[0])) line.pop();
        line.push(p);
      }
      return line.slice(0, -1);
    };
    return [...half(sorted), ...half([...sorted].reverse())];
  }
  /** Wipes a canvas, and keeps what's drawn next on the wall, or in the view, behind everything on the table. */
  function clip(canvas, scale = 1) {
    const x = canvas.getContext("2d"), { toScreen, geometry, layout } = onScreen, width = canvas.clientWidth, height = canvas.clientHeight;
    const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    x.restore();
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, w, h);
    x.save();
    x.scale(w / width, h / height);
    const [left, top] = toScreen([0, 0]), [right, bottom] = toScreen([1, 1]), unit = right - left, tall = bottom - top; // the photograph's size on screen
    const horizon = onScreen.horizon[1] - (here.sill?.[layout] || 0) * tall, lamp = toScreen(onScreen.lamp), sleeve = geometry.sleeve.map(toScreen);
    x.beginPath();
    x.rect(0, 0, width, horizon);
    x.clip();
    const without = (draw) => { x.beginPath(); x.rect(0, 0, width, height); draw(); x.clip("evenodd"); };
    const shape = (points) => () => { x.moveTo(...points[0]); for (const p of points.slice(1)) x.lineTo(...p); x.closePath(); };
    without(shape(sleeve));
    const r = unit * (layout === "tall" ? 0.082 : 0.046);
    if (canvas === far) without(() => { x.moveTo(lamp[0] + tall * 0.115, lamp[1]); x.ellipse(lamp[0], lamp[1], tall * 0.115, tall * 0.16, 0, 0, 7); });
    else without(() => x.rect(lamp[0] - r, lamp[1] - r * 1.45, r * 2, r * 9));
    for (const outline of playerOutlines()) without(shape(outline));
    const screen = canvas === far && document.getElementById("screen");
    if (screen && !screen.hidden) { // the display stands in the room, so the view passes behind it
      const box = screen.getBoundingClientRect(), base = canvas.getBoundingClientRect(), rim = box.height * 0.085;
      if (box.width) without(() => x.rect(box.left - base.left - rim, box.top - base.top - rim, box.width + rim * 2, box.height + rim * 2));
    }
    return { horizon, unit, width, height, top, layout, place: here.id, at: (f) => left + f * unit };
  }
  async function shadowPlay(seconds, draw) {
    const started = here.id;
    await tween(seconds, (t) => {
      const wall = clip(shadows, 0.5);
      if (here.id === started) draw(t, wall);
    }, ease.linear);
    shadows.width = shadows.width; // wipes it
  }

  const events = {
    /** The lamp falters, thinks about it, and comes back. */
    async flicker() {
      const beats = Array.from({ length: 3 + Math.floor(Math.random() * 5) }, () => between(0.12, 0.75));
      for (const depth of beats) {
        await tween(between(0.03, 0.09), (t) => room.setLight({ dim: depth * t }), ease.linear);
        await tween(between(0.04, 0.22), (t) => room.setLight({ dim: depth * (1 - t) }), ease.linear);
        await stage.wait(between(0.02, 0.3));
      }
      if (Math.random() < 0.35) {
        await tween(0.12, (t) => room.setLight({ dim: 0.85 * t }), ease.linear);
        await stage.wait(between(0.4, 1.1));
        await tween(0.7, (t) => room.setLight({ dim: 0.85 * (1 - t) }), ease.out);
      }
      room.setLight({ dim: 0 });
    },

    /** Headlights from the street slide the window's shape along the wall. */
    async passingCar() {
      const [from, to] = either([-0.45, 1.15], [1.15, -0.45]);
      await tween(between(3.2, 5.5), (t) => room.setLight({ beam: [from + (to - from) * t, 0.85 * swell(t, 0.3)] }), ease.soft);
      room.setLight({ beam: [0, 0] });
    },

    /** Someone has hung up a mirror ball. */
    async mirrorBall() {
      const way = either(-1, 1), start = between(0, 50), seconds = between(9, 13);
      await tween(seconds, (t) => room.setLight({ ball: [start + way * t * seconds, swell(t, 0.18)] }), ease.linear);
      room.setLight({ ball: [0, 0] });
    },

    /** The shadow of a cat crosses the wall, stopping once to listen. */
    async catShadow() {
      const way = either(1, -1), pauseAt = between(0.35, 0.6);
      let step = 0, before = 0;
      await shadowPlay(between(10, 13), (t, { horizon, unit, width }) => {
        // Walk, stand still for a moment, walk on.
        const going = t < pauseAt ? t : t < pauseAt + 0.18 ? pauseAt : t - 0.18;
        const along = going / 0.82, size = unit * (onScreen.layout === "tall" ? 0.2 : 0.105);
        step += (along - before) * (width / size) * 7.5;
        before = along;
        const look = smooth(pauseAt, pauseAt + 0.03, t) * (1 - smooth(pauseAt + 0.15, pauseAt + 0.18, t));
        x.translate(way > 0 ? -size * 1.3 + along * (width + size * 2.6) : width + size * 1.3 - along * (width + size * 2.6), horizon + size * 0.03);
        x.scale(way, 1);
        x.fillStyle = x.strokeStyle = "rgb(124 76 42)";
        drawCat(x, step, size, { tail: Math.sin(t * 34), look });
      });
    },

    /** A branch outside stirs, and its shadow with it. */
    async branches() {
      const left = Math.random() < 0.6, lean = between(-0.15, 0.2), seconds = between(9, 13);
      const twigs = Array.from({ length: 9 }, (_, i) => ({ at: 0.18 + i * 0.09, side: i % 2 ? 1 : -1, long: between(0.12, 0.24), phase: between(0, 6) }));
      await shadowPlay(seconds, (t, { unit, width }) => {
        const wind = Math.sin(t * seconds * 1.1) * 0.05 + Math.sin(t * seconds * 2.7) * 0.022;
        x.globalAlpha = swell(t, 0.25);
        x.translate(left ? 0 : width, 0);
        x.scale(left ? unit : -unit, unit);
        x.rotate(0.35 + lean + wind * 0.6);
        x.strokeStyle = x.fillStyle = "rgb(168 116 72)";
        x.lineCap = "round";
        x.lineWidth = 0.007;
        x.beginPath(); x.moveTo(-0.1, 0); x.quadraticCurveTo(0.3, -0.03, 0.62, 0.07); x.stroke();
        for (const twig of twigs) {
          x.save();
          x.translate(twig.at * 0.66, twig.at * twig.at * 0.09 - 0.01);
          x.rotate(twig.side * (0.75 + Math.sin(t * seconds * 1.9 + twig.phase) * 0.09) + wind);
          x.lineWidth = 0.003;
          x.beginPath(); x.moveTo(0, 0); x.lineTo(twig.long * 0.7, 0); x.stroke();
          for (let i = 1; i < 5; i++) {
            x.save();
            x.translate(twig.long * 0.18 * i, 0);
            x.rotate((i % 2 ? 0.7 : -0.7) + Math.sin(t * seconds * 3.1 + twig.phase + i) * 0.16);
            x.beginPath(); x.ellipse(0.026, 0, 0.028, 0.0095, 0, 0, 7); x.fill();
            x.restore();
          }
          x.restore();
        }
      });
    },

    /** A moth finds the lamp. */
    async moth() {
      const moth = new THREE.Group();
      const outline = new THREE.Shape(); // a forewing and a hindwing, in one piece
      outline.moveTo(0, 0.05);
      outline.bezierCurveTo(0.07, 0.13, 0.18, 0.15, 0.2, 0.11);
      outline.bezierCurveTo(0.21, 0.05, 0.16, 0, 0.12, -0.01);
      outline.bezierCurveTo(0.16, -0.05, 0.12, -0.13, 0.07, -0.12);
      outline.bezierCurveTo(0.03, -0.11, 0.01, -0.06, 0, -0.03);
      const wing = new THREE.ShapeGeometry(outline, 8).rotateX(-Math.PI / 2);
      const dusty = new THREE.MeshStandardMaterial({ color: "#a98256", roughness: 1, side: THREE.DoubleSide });
      const right = new THREE.Mesh(wing, dusty), left = new THREE.Mesh(wing, dusty);
      left.scale.x = -1;
      const thorax = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.13, 4, 8).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#5f4126", roughness: 1 }));
      moth.add(right, left, thorax);
      const shadow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow([45, 18, 4], 0.8), transparent: true, depthWrite: false, opacity: 0.4 }));
      const group = new THREE.Group().add(moth, shadow);
      const light = lampAt(), seconds = between(9, 14), seed = between(0, 20), way = either(1, -1);
      const [near, far] = sides(1), start = new THREE.Vector3(either(near - 1, far + 1), between(3, 5), 1);
      const at = new THREE.Vector3(), before = new THREE.Vector3().copy(start);
      let time = 0, yaw = 0;
      moth.scale.setScalar(1.5);
      const stop = act(group, (dt) => { time += dt; });
      await tween(seconds, (t) => {
        const a = way * time * 2.7 + seed, wide = 1.15 + Math.sin(time * 1.9 + seed) * 0.35;
        at.set(light.x + Math.cos(a) * wide, light.y + 0.3 + Math.sin(time * 3.3 + seed) * 0.55 + Math.sin(time * 7.1) * 0.12, light.z + 0.5 + Math.sin(a) * wide * 0.8);
        const there = smooth(0, 0.2, t) * (1 - smooth(0.82, 1, t));
        at.lerpVectors(start, at, there);
        moth.position.copy(at);
        // Back towards us, turning lazily to where it's heading
        const heading = Math.atan2(before.x - at.x, before.z - at.z);
        yaw += Math.atan2(Math.sin(heading - yaw), Math.cos(heading - yaw)) * 0.06;
        moth.rotation.set(0.85, yaw, 0, "YXZ");
        before.copy(at);
        right.rotation.z = 0.35 + Math.sin(time * 46) * 0.75; left.rotation.z = -right.rotation.z;
        // The lamp throws the moth's shadow outwards, larger the nearer it flies.
        const reach = (wallZ() + 0.05 - light.z) / Math.min(-0.25, at.z - light.z);
        shadow.visible = at.z < light.z - 0.05 && reach < 9;
        shadow.position.set(light.x + (at.x - light.x) * reach, light.y + (at.y - light.y) * reach, wallZ() + 0.05);
        shadow.scale.setScalar(0.3 + reach * 0.1);
      }, ease.linear);
      stop();
    },

    /** A paper plane, from nobody in particular. */
    async paperPlane() {
      const fold = new THREE.BufferGeometry();
      fold.setAttribute("position", new THREE.Float32BufferAttribute([
        0, 0, -0.62, -0.42, 0.06, 0.4, -0.05, 0.02, 0.4, 0, 0, -0.62, 0.05, 0.02, 0.4, 0.42, 0.06, 0.4,
        0, 0, -0.62, -0.05, 0.02, 0.4, 0, -0.17, 0.4, 0, 0, -0.62, 0, -0.17, 0.4, 0.05, 0.02, 0.4], 3));
      fold.computeVertexNormals();
      const plane = new THREE.Mesh(fold, new THREE.MeshStandardMaterial({ color: "#f3e4c6", roughness: 0.9, side: THREE.DoubleSide }));
      plane.castShadow = true;
      const way = either(1, -1), [l, r] = sides(2), m = middle();
      const path = new THREE.CatmullRomCurve3([
        [way * -1, between(4, 5), 3.4], [way * -0.45, between(2.9, 3.6), 1.6], [way * 0.05, between(3.8, 4.8), 0.4], [way * 0.5, between(2.8, 3.8), 1.6], [way, between(3.2, 4.8), 3.6]
      ].map(([f, y, z]) => new THREE.Vector3((l + r) / 2 + f * ((r - l) / 2 + 1.6), y + m.y - 1.2, z)));
      const stop = act(plane, () => {});
      const ahead = new THREE.Vector3(), side = new THREE.Vector3();
      const loop = Math.random() < 0.35;
      await tween(between(3.6, 5), (t) => {
        path.getPointAt(t, plane.position);
        path.getTangentAt(t, ahead);
        path.getTangentAt(Math.min(1, t + 0.04), side);
        plane.lookAt(plane.position.x - ahead.x, plane.position.y - ahead.y, plane.position.z - ahead.z);
        plane.rotateZ((side.x * ahead.z - side.z * ahead.x) * 5 + Math.sin(t * 17) * 0.08 + (loop ? smooth(0.38, 0.62, t) * Math.PI * 2 : 0));
      }, ease.linear);
      stop();
      fold.dispose();
    },

    /** A few leaves come in on the breeze and settle on the table. */
    async leaves() {
      const outline = new THREE.Shape();
      outline.moveTo(0, -0.24);
      outline.bezierCurveTo(0.2, -0.12, 0.16, 0.14, 0, 0.28);
      outline.bezierCurveTo(-0.16, 0.14, -0.2, -0.12, 0, -0.24);
      const flat = new THREE.ShapeGeometry(outline, 10);
      const p = flat.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, Math.abs(p.getX(i)) * 0.35 + p.getY(i) ** 2 * 0.5);
      flat.computeVertexNormals();
      flat.rotateX(-Math.PI / 2);
      const [l, r] = sides(2);
      await Promise.all(Array.from({ length: 4 + Math.floor(Math.random() * 5) }, async () => {
        const material = new THREE.MeshStandardMaterial({ color: ["#b5541c", "#c98a2b", "#8d3414", "#a56a24"][Math.floor(Math.random() * 4)], roughness: 0.8, side: THREE.DoubleSide, transparent: true });
        const leaf = new THREE.Mesh(flat, material);
        leaf.castShadow = true;
        leaf.scale.setScalar(between(0.75, 1.25));
        // In front of the turntable, where there is table to land on.
        const land = new THREE.Vector3(between(l + 0.8, r - 0.8), 0.05, between(2.1, 3.3)), high = between(5.5, 7), drift = between(-2.5, 2.5), seed = between(0, 6), turns = between(-4, 4);
        await stage.wait(between(0, 3));
        const stop = act(leaf, () => {});
        await tween(between(4, 6), (t) => {
          const airborne = 1 - smooth(0.88, 1, t);
          leaf.position.set(land.x + drift * (1 - t) + Math.sin(t * 13 + seed) * 0.6 * (1 - t), land.y + high * (1 - t), land.z);
          leaf.rotation.set(Math.sin(t * 13 + seed) * 0.8 * airborne, turns * t + seed, Math.cos(t * 11 + seed) * 0.9 * airborne);
        }, ease.linear);
        await stage.wait(between(3, 6));
        await tween(1.6, (t) => { material.opacity = 1 - t; leaf.castShadow = t < 0.4; }, ease.linear);
        stop();
        material.dispose();
      }));
      flat.dispose();
    },

    /** Soap bubbles rise past the record. */
    async bubbles() {
      const ball = new THREE.SphereGeometry(1, 40, 28);
      const [l, r] = sides(1.5);
      await Promise.all(Array.from({ length: 9 + Math.floor(Math.random() * 7) }, async () => {
        const film = new THREE.ShaderMaterial({
          ...glowing, uniforms: { seed: { value: between(0, 9) }, time: { value: 0 }, show: { value: 1 } },
          vertexShader: "varying vec3 n, e; void main(){ vec4 p = modelViewMatrix * vec4(position, 1.); n = normalize(normalMatrix * normal); e = normalize(-p.xyz); gl_Position = projectionMatrix * p; }",
          fragmentShader: `varying vec3 n, e; uniform float seed, time, show;
            void main(){ vec3 q = normalize(n); float rim = pow(1. - max(dot(q, normalize(e)), 0.), 2.4);
              vec3 hue = .5 + .5 * cos(6.283 * (rim * 1.5 + q.y * .45 + sin(q.x * 3. + time) * .12 + seed + vec3(0., .33, .67)));
              float window = smoothstep(.965, .985, dot(q, normalize(vec3(-.5, .62, .6)))) + .5 * smoothstep(.975, .99, dot(q, normalize(vec3(.62, -.3, .72))));
              vec3 light = mix(vec3(1., .84, .64), hue, .55) * rim * .95 + window * vec3(1., .93, .8);
              float strength = clamp(max(light.r, max(light.g, light.b)), .001, 1.);
              gl_FragColor = vec4(light / strength, strength * show); }`
        });
        const bubble = new THREE.Mesh(ball, film);
        const size = between(0.12, 0.4), from = new THREE.Vector3(between(l, r), -1.2, between(0.5, 3)), seed = between(0, 6), rise = between(6, 8.5), popAt = Math.random() < 0.5 ? between(0.45, 0.85) : 1;
        await stage.wait(between(0, 3.5));
        const stop = act(bubble, (dt) => { film.uniforms.time.value += dt; });
        await tween(between(6, 10) * popAt, (t) => {
          const up = t * popAt;
          bubble.position.set(from.x + Math.sin(up * 9 + seed) * 0.45, from.y + up * rise, from.z);
          const wobble = Math.sin(up * 44 + seed) * 0.035;
          bubble.scale.set(size * (1 + wobble), size * (1 - wobble), size);
        }, ease.linear);
        if (popAt < 1) await tween(0.12, (t) => { bubble.scale.setScalar(size * (1 + t * 0.5)); film.uniforms.show.value = 1 - t; }, ease.linear);
        stop();
        film.dispose();
      }));
      ball.dispose();
    },

    /** Fireflies wander in, winking. */
    async fireflies() {
      const seconds = between(9, 13), [l, r] = sides(1);
      const group = new THREE.Group();
      const flies = Array.from({ length: 7 + Math.floor(Math.random() * 7) }, () => {
        const fly = new THREE.Sprite(new THREE.SpriteMaterial({ map: spark, color: either("#f4ffb0", "#fff0b0"), ...glowing }));
        fly.userData = { x: between(l, r), y: between(0.9, 5.4), z: between(-2, 3), a: between(0, 6), b: between(0.3, 0.8), wink: between(1.2, 2.6) };
        group.add(fly);
        return fly;
      });
      let time = 0;
      const stop = act(group, (dt) => { time += dt; });
      await tween(seconds, (t) => {
        for (const fly of flies) {
          const f = fly.userData;
          fly.position.set(f.x + Math.sin(time * f.b + f.a) * 1.1, f.y + Math.sin(time * f.b * 1.7 + f.a * 2) * 0.5, f.z);
          const wink = Math.max(0, Math.sin(time * f.wink + f.a)) ** 2;
          fly.material.opacity = wink * swell(t, 0.15);
          fly.scale.setScalar(0.3 + wink * 0.45);
        }
      }, ease.linear);
      stop();
      flies.forEach((fly) => fly.material.dispose());
    },

    /** A gust lifts the dust into the lamplight. */
    async dust() {
      const count = 190, place = new Float32Array(count * 3), pace = [];
      const [l, r] = sides(1), way = either(1, -1);
      for (let i = 0; i < count; i++) {
        place.set([between(l, r), between(-0.5, 5.5), between(-3, 3.5)], i * 3);
        pace.push([between(0.5, 1.8), between(0, 6)]);
      }
      const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(place, 3));
      const material = new THREE.PointsMaterial({ map: spark, color: "#fff1d2", size: 0.24, ...glowing });
      const cloud = new THREE.Points(geometry, material);
      cloud.frustumCulled = false;
      let time = 0, gust = 0;
      const stop = act(cloud, (dt) => {
        time += dt;
        for (let i = 0; i < count; i++) {
          place[i * 3] += way * pace[i][0] * gust * dt;
          place[i * 3 + 1] += (Math.sin(time * pace[i][0] + pace[i][1]) * 0.22 + gust * 0.12) * dt;
        }
        geometry.attributes.position.needsUpdate = true;
      });
      await tween(between(7, 10), (t) => { gust = 0.15 + 1.6 * (1 - smooth(0.05, 0.5, t)); material.opacity = 0.75 * swell(t, 0.3); }, ease.linear);
      stop();
      geometry.dispose();
      material.dispose();
    }
  };

  Object.assign(events, createEvents({ stage, room, far, shadows, kit: { between, either, smooth, swell, ease, sides, middle, lampAt, clip, shadowPlay, glow, spark, place: () => here.id } }));

  // These need a plain wall to fall on.
  const INDOORS = ["passingCar", "mirrorBall", "catShadow", "branches"];
  const bags = {};
  /** Everything that could happen in this place. */
  const possible = (id) => Object.keys(events).filter((name) => (EVENTS[name]
    ? (!EVENTS[name].places || EVENTS[name].places.includes(id)) && (far || EVENTS[name].kind !== "far")
    : id === "home" || !INDOORS.includes(name)));
  let next = (bags.home = shuffleBag(possible("home")));
  let timer, on = false, busy = false;
  async function play(name = next()) {
    if (busy || !onScreen) return;
    busy = true;
    try { await events[name](); } catch (error) { console.error(error); } finally {
      if (far) far.width = far.width; // wipes it
      busy = false;
    }
  }
  function plan(least = 8, most = 20) {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      // Never while the hand is at work, or with nobody watching.
      if (!document.hidden && !stage.hand.group.visible) await play();
      if (on) plan();
    }, between(least, most) * 1000);
  }
  return {
    names: Object.keys(events), play, possible,
    setPlace(place) { here = place; next = bags[place.id] ||= shuffleBag(possible(place.id)); },
    setView(view) { onScreen = view; },
    start() { if (!on) { on = true; plan(4, 8); } },
    stop() { on = false; clearTimeout(timer); }
  };
}
