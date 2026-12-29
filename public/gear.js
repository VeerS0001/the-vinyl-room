// What the music comes from when it isn't the turntable, and everything else on the table a hand
// can work: the radio's knob, the laptop, the cassette deck, the lamp and a pair of earphones.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { createCord } from "./cord.js";
import { ease } from "./stage.js";
import { glow } from "./paint.js";
import { stationOf, LOW, HIGH } from "./gear-math.js";

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const LAMP_FOOT = { wide: { at: [0.5, 0.195, 0], s: 1 }, tall: { at: [0.2, 0.335, 0.15], s: 0.92 } };

function sheet(width, height) {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return { canvas, x: canvas.getContext("2d"), map, done() { map.needsUpdate = true; } };
}
/** A flat face from its four corners (top left, top right, bottom right, bottom left). */
function facing(corners, material) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(corners.flatMap((c) => c.toArray()), 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
  geometry.setIndex([0, 3, 2, 0, 2, 1]);
  return new THREE.Mesh(geometry, material);
}
const lit = (map, more) => new THREE.MeshBasicMaterial({ map, transparent: true, toneMapped: false, depthWrite: false, ...more });
/** Fits words on a line, or says how far they have to slide. */
function fit(x, words, font, sizes, width) {
  for (const size of sizes) { x.font = font(size); if (x.measureText(words).width <= width) return { size, slide: 0 }; }
  return { size: sizes.at(-1), slide: x.measureText(words).width - width };
}

/** about(): what's playing now, as { title, artist, position, duration, playing, knock }. sound(name): a small noise. */
export function createGear({ stage, room, about, sound = () => {} }) {
  const { hand, tween, wait, glide, scene, camera, toStage } = stage;
  const holder = new THREE.Group();
  scene.add(holder);
  let player = "turntable", marks = null, layout = "wide", place = null, live = null, cover = null, shown = { title: "", artist: "", key: "" };
  let stop = null, aim = "next";

  /* ---------- Reaching for things ---------- */

  /** Where the hand has to be for that finger to touch a spot, held at that angle. */
  function reach(pose, finger, target, [pitch, yaw, roll], back = V()) {
    const kept = hand.shape, { position, quaternion } = hand.group, at = position.clone(), turned = quaternion.clone();
    hand.setPose(pose);
    position.set(0, 0, 0);
    quaternion.setFromEuler(new THREE.Euler(pitch, yaw, roll, "YXZ"));
    const goal = { position: target.clone().add(back).sub(hand.tip(finger)), quaternion: quaternion.clone() };
    position.copy(at); quaternion.copy(turned);
    hand.setPose(kept);
    return goal;
  }
  function put({ position, quaternion }) { hand.group.position.copy(position); hand.group.quaternion.copy(quaternion); }
  const away = (from = V(3, 0, 0)) => ({ position: from.clone().add(V(4.6, 0.6, 7.2)), quaternion: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.1, 0.75, -0.25, "YXZ")) });
  /** Moves the hand there, changing the shape of its fingers on the way. */
  function go(to, seconds, { curve = ease.both, pose, arc = 0, during } = {}) {
    const from = { position: hand.group.position.clone(), quaternion: hand.group.quaternion.clone() }, shape = hand.shape;
    return tween(seconds, (t) => {
      hand.group.position.lerpVectors(from.position, to.position, t);
      hand.group.position.y += Math.sin(t * Math.PI) * arc;
      hand.group.quaternion.slerpQuaternions(from.quaternion, to.quaternion, t);
      if (pose) hand.blendPose(shape, pose, Math.min(1, t * 1.15));
      during?.(t);
    }, curve);
  }
  function enter(near, pose = "open") {
    stage.record.visible = false;
    hand.setPose(pose);
    put(away(near));
    hand.group.visible = true;
  }
  async function exit(near) {
    await go(away(near), 0.8, { curve: ease.leave, pose: "open", arc: 0.15 });
    hand.setGrip(0);
    hand.group.visible = false;
  }
  /** Presses something with one finger, and lets it go. */
  async function press(spot, angle, { deep = 0.05, from = V(0, 0.25, 0.7), onDown } = {}) {
    const down = reach("point", "index", spot, angle, from.clone().multiplyScalar(-deep / from.length()));
    await glide([reach("point", "index", spot, angle, from), reach("point", "index", spot, angle, from.clone().multiplyScalar(0.12)), down], 0.95, { curve: ease.reach, pose: "point", posed: 0.6 });
    onDown?.();
    await wait(0.07);
    await go(reach("point", "index", spot, angle, from.clone().multiplyScalar(0.6)), 0.26, { curve: ease.out });
  }

  /* ---------- The machines ---------- */

  const at = (name) => toStage(marks.spots[name]);
  const face = (name, out = 0.012) => {
    const corners = marks.faces[name].map(toStage);
    const normal = corners[1].clone().sub(corners[0]).cross(corners[3].clone().sub(corners[0])).normalize().multiplyScalar(-out);
    return corners.map((c) => c.add(normal));
  };
  const place3 = (corners, u, v) => corners[3].clone().lerp(corners[2], u).lerp(corners[0].clone().lerp(corners[1], u), v);

  /** A thin line on a face, standing at u (0 to 1), from height a to height b. */
  function needle(corners, colour, wide, a, b) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: colour, toneMapped: false }));
    line.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(corners[1].clone().sub(corners[0]).normalize(), corners[0].clone().sub(corners[3]).normalize(), corners[1].clone().sub(corners[0]).cross(corners[0].clone().sub(corners[3])).normalize()));
    line.scale.set(wide, corners[0].distanceTo(corners[3]) * (b - a), 1);
    line.setAt = (u) => line.position.copy(place3(corners, u, (a + b) / 2)).addScaledVector(V(0, 0, 1), 0.004);
    return line;
  }
  /** Words on a lit strip: they slide along when there's no room for all of them. */
  function strip(corners, [u0, v0, u1, v1], paint, [w, h]) {
    const { canvas, x, map, done } = sheet(w, h);
    const box = [place3(corners, u0, v1), place3(corners, u1, v1), place3(corners, u1, v0), place3(corners, u0, v0)];
    const mesh = facing(box, lit(map));
    let last = "";
    return {
      mesh,
      draw(clock, force) {
        const sliding = paint.slides ? Math.round(clock * 40) : 0, key = `${shown.title}|${shown.artist}|${paint.state?.() ?? ""}|${sliding}`;
        if (key === last && !force) return;
        last = key;
        x.clearRect(0, 0, w, h);
        paint(x, w, h, clock);
        done();
      },
      free() { map.dispose(); mesh.geometry.dispose(); mesh.material.dispose(); canvas.width = 0; }
    };
  }
  const slideAt = (clock, far) => { const t = (clock * 26) % (far * 2 + 160); return t < 80 ? 0 : t < 80 + far ? t - 80 : t < 160 + far ? far : far * 2 + 160 - t; };

  const machines = {
    radio() {
      const dial = face("dial"), hold = new THREE.Group();
      const paint = (x, w, h, clock) => {
        x.textBaseline = "middle"; x.fillStyle = "#3a1606";
        if (tune.quiet) { x.font = "italic 34px 'Libre Caslon Text', serif"; x.textAlign = "center"; x.fillText("· · ·", w / 2, h * 0.36); return; }
        const inner = w - 40, title = shown.title || "No station", big = fit(x, title, (s) => `600 ${s}px Figtree, sans-serif`, [76, 66, 58], inner);
        const small = fit(x, shown.artist, (s) => `500 ${s}px Figtree, sans-serif`, [44, 38], inner);
        paint.slides = Boolean(big.slide || small.slide);
        x.save(); x.beginPath(); x.rect(16, 0, w - 32, h); x.clip(); x.textAlign = big.slide ? "left" : "center";
        x.font = `600 ${big.size}px Figtree, sans-serif`; x.fillText(title, big.slide ? 20 - slideAt(clock, big.slide) : w / 2, h * 0.33);
        x.globalAlpha = 0.78; x.textAlign = small.slide ? "left" : "center";
        x.font = `500 ${small.size}px Figtree, sans-serif`; x.fillText(shown.artist, small.slide ? 20 - slideAt(clock, small.slide) : w / 2, h * 0.74);
        x.restore();
      };
      const tune = { at: stationOf(shown.key), quiet: false };
      paint.state = () => tune.quiet;
      const words = strip(dial, [0.02, 0.02, 0.98, 0.37], paint, [720, 128]);
      const line = needle(dial, "#c4240c", 0.012, 0.36, 0.97);
      const setAt = (station) => { tune.at = station; line.setAt(0.0793 + ((station - LOW) / (HIGH - LOW)) * 0.8462); }; // 88 and 108 on the printed scale
      setAt(tune.at);
      hold.add(words.mesh, line);
      return {
        group: hold, moving: () => paint.slides,
        step(clock) { words.draw(clock); },
        free: words.free,
        /** The knob is turned until the needle finds the next song's own spot on the dial. */
        async change(arrive, ready) {
          const knob = at("knob"), angle = [-0.1, 0.24, 0], start = tune.at;
          enter(knob);
          const grip = reach("knob", "pinch", knob, angle);
          await glide([reach("knob", "pinch", knob, angle, V(0.05, 0.06, 0.6)), grip], 1.15, { curve: ease.reach, pose: "knob", posed: 1 });
          const next = arrive().then((found) => { cover = found.source; return found; });
          tune.quiet = true;
          sound("tune");
          const axis = V(0, 0, 1), turn = new THREE.Quaternion(), offset = V();
          const twist = (a) => { // round the knob's own middle, with the wrist following
            turn.setFromAxisAngle(axis, a);
            hand.group.quaternion.copy(turn).multiply(grip.quaternion);
            hand.group.position.copy(knob).add(offset.copy(grip.position).sub(knob).applyQuaternion(turn));
          };
          const sweep = async (to, seconds, way) => { const from = tune.at; await tween(seconds, (t) => { twist(way * (t - 0.5) * 1.1); setAt(from + (to - from) * t); }, ease.soft); };
          const { view } = await next, goal = stationOf(view?.uri || view?.id || ""), way = goal > start ? -1 : 1;
          const past = Math.max(LOW, Math.min(HIGH, goal + (goal > start ? 1.3 : -1.3)));
          await tween(0.16, (t) => twist(-way * 0.55 * t), ease.soft);
          await sweep(past, 0.75 + Math.abs(past - start) * 0.055, way);
          sound("knob");
          await sweep(goal, 0.6, -way); // a little too far, and back
          tune.quiet = false;
          name(view);
          words.draw(0, true);
          sound("tuned");
          ready();
          await wait(0.25);
          await go(reach("knob", "pinch", knob, angle, V(0.1, 0.1, 0.8)), 0.4, { curve: ease.soft, pose: "open" });
          await exit(knob);
        },
        quick() { setAt(stationOf(shown.key)); words.draw(0, true); }
      };
    },

    laptop() {
      const corners = face("screen", 0.006), { x, map, done } = sheet(1280, 790);
      const mesh = facing(corners, lit(map, { transparent: false }));
      const heights = new Float32Array(48);
      const BUTTONS = { previous: [812, 668], play: [917, 668], next: [1012, 668] }; // where they are on the laptop's screen
      let pressed = 0, pointer = [0.56, 0.50], sliding = false, last = -1, ringAt = BUTTONS.next, blurred = null;
      const window2 = document.createElement("canvas"); window2.width = 320; window2.height = 198;
      const line = (words, weight, size, y, colour, width) => {
        x.font = `${weight} ${size}px Figtree, sans-serif`; x.fillStyle = colour;
        let text = words;
        while (text.length > 3 && x.measureText(text).width > width) text = `${text.slice(0, -2).trimEnd()}…`;
        x.fillText(text, 640, y);
      };
      const clockText = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
      function paint(clock) {
        const w = 1280, h = 790, now = about();
        x.fillStyle = "#101014"; x.fillRect(0, 0, w, h);
        if (cover) { // the cover's own colours fill the window, out of focus
          if (blurred !== cover) { // once for each cover: blurring is slow
            const soft = window2.getContext("2d"); blurred = cover;
            soft.filter = "blur(15px) saturate(1.4)"; soft.drawImage(cover, -25, -75, 370, 370); soft.filter = "none";
          }
          x.save(); x.globalAlpha = 0.5; x.drawImage(window2, 0, 0, w, h); x.restore();
          x.fillStyle = "rgb(10 10 14 / .42)"; x.fillRect(0, 0, w, h);
        }
        x.fillStyle = "rgb(8 8 12 / .55)"; x.fillRect(0, 0, w, 52);
        ["#ff5f57", "#febc2e", "#28c840"].forEach((c, i) => { x.fillStyle = c; x.beginPath(); x.arc(34 + i * 30, 26, 9, 0, 7); x.fill(); });
        x.textAlign = "center"; x.textBaseline = "alphabetic"; x.font = "500 22px Figtree, sans-serif"; x.fillStyle = "rgb(255 255 255 / .75)"; x.fillText("The Vinyl Room", w / 2, 34);
        x.textAlign = "left";
        if (cover) { x.save(); x.shadowColor = "rgb(0 0 0 / .6)"; x.shadowBlur = 50; x.shadowOffsetY = 18; x.drawImage(cover, 90, 150, 460, 460); x.restore(); }
        line(shown.title || "Nothing playing", 600, 66, 270, "#fff", 560);
        line(shown.artist, 500, 36, 330, "rgb(255 255 255 / .72)", 560);
        // The rhythm, in bars
        for (let i = 0; i < heights.length; i++) {
          const goal = now.playing ? 0.12 + now.knock * Math.exp(-i * 0.09) * 0.8 + 0.3 * Math.abs(Math.sin(clock * (2.1 + (i % 7) * 0.6) + i * 1.7)) : 0.04;
          heights[i] += (goal - heights[i]) * 0.35;
          const tall = Math.max(4, Math.min(1, heights[i]) * 120);
          x.fillStyle = "rgb(255 255 255 / .62)"; x.fillRect(640 + i * 11.6, 500 - tall, 7, tall);
        }
        const ratio = now.duration ? Math.min(1, now.position / now.duration) : 0;
        x.fillStyle = "rgb(255 255 255 / .22)"; x.beginPath(); x.roundRect(640, 548, 550, 8, 4); x.fill();
        x.fillStyle = "#fff"; x.beginPath(); x.roundRect(640, 548, Math.max(8, 550 * ratio), 8, 4); x.fill();
        x.font = "500 24px Figtree, sans-serif"; x.fillStyle = "rgb(255 255 255 / .7)";
        x.fillText(clockText(now.position), 640, 592); x.textAlign = "right"; x.fillText(clockText(now.duration), 1190, 592); x.textAlign = "left";
        // Previous, play, next
        const cy = 668; x.fillStyle = "#fff";
        const tri = (cx, s) => { x.beginPath(); x.moveTo(cx - s, cy - Math.abs(s)); x.lineTo(cx + s, cy); x.lineTo(cx - s, cy + Math.abs(s)); x.fill(); };
        tri(820, -20); x.fillRect(792, cy - 20, 6, 40);
        if (now.playing) { x.fillRect(899, cy - 25, 11, 50); x.fillRect(920, cy - 25, 11, 50); } else tri(917, 24);
        tri(1008, 20); x.fillRect(1030, cy - 20, 6, 40);
        if (pressed) { x.strokeStyle = `rgb(255 255 255 / ${pressed})`; x.lineWidth = 4; x.beginPath(); x.arc(...ringAt, 26 + (1 - pressed) * 30, 0, 7); x.stroke(); }
        // The pointer
        x.save(); x.translate(pointer[0] * w, pointer[1] * h); x.scale(1.5, 1.5); x.fillStyle = "#fff"; x.strokeStyle = "#111"; x.lineWidth = 1.5;
        x.beginPath(); x.moveTo(0, 0); x.lineTo(0, 24); x.lineTo(5.500, 19); x.lineTo(9.500, 28); x.lineTo(13, 26.500); x.lineTo(9.300, 17.600); x.lineTo(16.500, 17); x.closePath(); x.fill(); x.stroke(); x.restore();
        done();
      }
      const group = new THREE.Group().add(mesh);
      return {
        group, moving: () => true,
        step(clock) { if (clock - last < 1 / 14 && clock >= last && !pressed && !sliding) return; last = clock; paint(clock); },
        free() { map.dispose(); mesh.geometry.dispose(); mesh.material.dispose(); },
        /** A finger slides the pointer to a button and taps. onTap may take its time; the pointer is then left somewhere else. */
        async click(which, onTap, { swift = false } = {}) {
          const pad = at("pad"), angle = [-0.10, 0.26, 0.02], pace = swift ? 0.6 : 1;
          const goal = [BUTTONS[which][0] / 1280, BUTTONS[which][1] / 790];
          const over = (v, up = 0) => reach("tap", "index", pad, angle, V(v[0], up, v[1]));
          // The finger goes the way the pointer goes
          const slide = async (from, to, seconds, before) => {
            const way = [Math.max(-0.5, Math.min(0.5, (to[0] - from[0]) * 1.5)), Math.max(-0.26, Math.min(0.26, (to[1] - from[1]) * 0.8))], half = way.map((v) => v / 2);
            if (before) await before(half.map((v) => -v));
            else await go(over(half.map((v) => -v), 0.05), 0.16, { curve: ease.soft });
            sliding = true;
            await go(over(half), seconds, { curve: ease.soft, during: (t) => { pointer = [from[0] + way0(t, 0), from[1] + way0(t, 1)]; } });
            sliding = false;
            return half;
            function way0(t, i) { return (to[i] - from[i]) * t; }
          };
          enter(pad);
          const spot = await slide([...pointer], goal, 0.55 * pace, (first) => glide([over(first, 0.5), over(first)], 0.95 * pace, { curve: ease.reach, pose: "tap", posed: 0.7 }));
          await go(over(spot, 0.13), 0.10 * pace, { curve: ease.soft });
          await go(over(spot, -0.01), 0.08, { curve: ease.in });
          sound("click");
          ringAt = BUTTONS[which];
          tween(0.45, (t) => { pressed = 1 - t; }, ease.linear);
          await onTap();
          await wait(0.12);
          await slide([...pointer], [0.44 + Math.random() * 0.16, 0.36 + Math.random() * 0.24], 0.45);
          await exit(pad);
        },
        async change(arrive, ready) {
          const which = aim;
          aim = "next";
          await this.click(which, async () => {
            const { view, source } = await arrive();
            cover = source;
            name(view);
            ready();
          });
        },
        quick() { paint(0); }
      };
    },

    stereo() {
      const s = marks.scale * 1, group = new THREE.Group(), U = 10 * s; // decimetres for each metre of the model
      const [left, right] = ["left", "right"].map((side) => face(side, 0.01)), window = face("tuner", 0.012), counter = face("counter", 0.006);
      const needles = [left, right].map((corners) => {
        const pivot = new THREE.Group(), stick = new THREE.Mesh(new THREE.PlaneGeometry(0.008 * s, 0.27 * s).translate(0, 0.135 * s, 0), new THREE.MeshBasicMaterial({ color: "#1a0d08", toneMapped: false }));
        pivot.position.copy(place3(corners, 0.5, 0.06)).z += 0.004;
        pivot.add(stick); group.add(pivot);
        return { pivot, value: 0 };
      });
      const paint = (x, w, h, clock) => {
        x.textBaseline = "middle"; x.fillStyle = "#dff3ff"; x.shadowColor = "#7fd0ff"; x.shadowBlur = 12;
        if (deck.changing) { x.textAlign = "center"; x.font = "600 72px Figtree, sans-serif"; x.fillText("TAPE", w / 2, h * 0.5); return; }
        const inner = w - 40, title = shown.title || "No tape", big = fit(x, title, (z) => `600 ${z}px Figtree, sans-serif`, [88, 76, 66], inner), small = fit(x, shown.artist, (z) => `500 ${z}px Figtree, sans-serif`, [52, 44], inner);
        paint.slides = Boolean(big.slide || small.slide);
        x.save(); x.beginPath(); x.rect(12, 0, w - 24, h); x.clip();
        x.textAlign = "left";
        x.font = `600 ${big.size}px Figtree, sans-serif`; x.fillText(title, 20 - (big.slide ? slideAt(clock, big.slide) : 0), h * 0.32);
        x.globalAlpha = 0.8; x.font = `500 ${small.size}px Figtree, sans-serif`; x.fillText(shown.artist, 20 - (small.slide ? slideAt(clock, small.slide) : 0), h * 0.78);
        x.restore();
      };
      const deck = { changing: false, turns: 0 };
      paint.state = () => deck.changing;
      const words = strip(window, [0.01, 0.02, 0.99, 0.70], paint, [720, 146]);
      const digits = (x, w, h) => {
        x.fillStyle = "#0a0908"; x.fillRect(0, 0, w, h); x.fillStyle = "#e6dfcd"; x.textAlign = "center"; x.textBaseline = "middle"; x.font = "600 50px Figtree, sans-serif";
        String(Math.floor(deck.turns) % 1000).padStart(3, "0").split("").forEach((d, i) => x.fillText(d, w * (0.25 + i * 0.25), h * 0.54));
      };
      digits.state = () => Math.floor(deck.turns);
      const count = strip(counter, [0, 0, 1, 1], digits, [192, 66]);
      group.add(words.mesh, count.mesh);

      /* The tape, and the door it sits in */
      const tapeSpot = at("tape"), doorSpot = at("door"), wellW = 0.114 * U, wellH = 0.074 * U;
      const hinge = new THREE.Group();
      hinge.position.set(doorSpot.x, doorSpot.y - wellH / 2, doorSpot.z);
      const pane = sheet(456, 296), px = pane.x;
      px.fillStyle = "rgb(16 13 12 / .30)"; px.fillRect(0, 0, 456, 296);
      px.strokeStyle = "rgb(24 21 20 / .96)"; px.lineWidth = 34; px.strokeRect(17, 17, 422, 262);
      px.strokeStyle = "rgb(170 160 150 / .5)"; px.lineWidth = 2; px.strokeRect(35, 35, 386, 226);
      const shine = px.createLinearGradient(0, 0, 456, 296); shine.addColorStop(0.18, "rgb(255 255 255 / 0)"); shine.addColorStop(0.32, "rgb(255 255 255 / .16)"); shine.addColorStop(0.44, "rgb(255 255 255 / .03)"); shine.addColorStop(0.5, "rgb(255 255 255 / 0)");
      px.fillStyle = shine; px.fillRect(34, 34, 388, 228); pane.done();
      const door = new THREE.Mesh(new THREE.PlaneGeometry(wellW * 0.985, wellH * 0.985).translate(0, wellH / 2, 0.02), new THREE.MeshStandardMaterial({ map: pane.map, transparent: true, roughness: 0.2, depthWrite: false, emissive: "#ffffff", emissiveMap: pane.map, emissiveIntensity: 0.12 }));
      door.renderOrder = 3;
      const tape = cassette(s);
      const home = V(0, tapeSpot.y - hinge.position.y, tapeSpot.z - hinge.position.z);
      hinge.add(door, tape.group);
      tape.group.position.copy(home);
      group.add(hinge);
      tape.dress(cover, shown);

      /** Lifts the tape between the door and the hand without it jumping. */
      function give(to) { group.updateMatrixWorld(true); hand.group.updateMatrixWorld(true); to.attach(tape.group); }
      const open = 0.5, swing = (from, to, seconds) => tween(seconds, (t) => { hinge.rotation.x = from + (to - from) * t; }, ease.out);
      return {
        group, moving: () => true,
        step(clock, dt) {
          const now = about(), on = now.playing && !deck.changing;
          needles.forEach((n, i) => {
            const goal = on ? 0.3 + now.knock * 0.55 + 0.16 * Math.sin(clock * (5.1 + i * 1.3)) + 0.1 * Math.sin(clock * 11.7 + i * 2) : 0;
            n.value += (Math.max(0, Math.min(1.05, goal)) - n.value) * (1 - Math.exp(-dt * (goal > n.value ? 16 : 6)));
            n.pivot.rotation.z = 0.78 - n.value * 1.56;
          });
          if (on) { deck.turns += dt * 0.9; tape.turn(dt); }
          words.draw(clock); count.draw(clock);
        },
        free() { words.free(); count.free(); pane.map.dispose(); tape.free(); },
        /** The door opens, one tape comes out and the next goes in, the door shuts, and Play goes down. */
        async change(arrive, ready) {
          deck.changing = true;
          const near = doorSpot.clone().add(V(1, 0, 0)), angle = tapeAngle();
          enter(near);
          sound("doorOpen");
          await Promise.all([swing(0, open, 0.5), go(edge(V(0.35, 0.35, 0.6)), 0.85, { curve: ease.out, arc: 0.2 })]);
          await go(edge(V()), 0.34, { pose: "pinch" });
          give(hand.group);
          sound("tapeOut");
          await glide([edge(V(0.12, 0.62, 0.45)), away(near)], 1.0, { curve: ease.leave });
          const { view, source } = await arrive();
          cover = source;
          tape.dress(source, view || {});
          await glide([edge(V(0.12, 0.62, 0.45)), edge(V(0.02, 0.12, 0.08)), edge(V())], 1.3, { curve: ease.reach });
          give(hinge);
          tape.group.position.copy(home); tape.group.quaternion.identity(); tape.group.scale.setScalar(1);
          sound("tapeIn");
          await go(edge(V(0.35, 0.2, 0.5)), 0.32, { curve: ease.soft, pose: "point" });
          // Push the door shut, then Play
          const shut = doorSpot.clone().add(V(0.3, 0.2, 0.05));
          await go(reach("point", "index", shut, [-0.12, 0.3, 0], V(0, 0.02, 0.42)), 0.3, { pose: "point" });
          await Promise.all([swing(open, 0, 0.24), go(reach("point", "index", shut, [-0.12, 0.3, 0]), 0.24, { curve: ease.in })]);
          sound("doorShut");
          deck.turns = 0;
          await press(at("play"), [-0.14, 0.28, 0], { from: V(0, 0.22, 0.4), deep: 0.03, onDown: () => { sound("play"); deck.changing = false; name(view); words.draw(0, true); ready(); } });
          await exit(near);

          function tapeAngle() {
            const along = V(-0.93, -0.06, -0.36).normalize(), back = V(0, 0, -1).addScaledVector(along, along.z).normalize();
            const e = new THREE.Euler().setFromRotationMatrix(new THREE.Matrix4().makeBasis(back.clone().cross(along.clone().negate()), back, along.clone().negate()), "YXZ");
            return [e.x, e.y, e.z];
          }
          /** The tape's top right corner, as it sits in the open door, and that far away from it. */
          function edge(off) {
            const spot = V(0.47 * s, home.y + 0.10 * s, home.z).applyAxisAngle(V(1, 0, 0), open).add(hinge.position);
            return reach("pinch", "pinch", spot, angle, off);
          }
        },
        quick() { deck.changing = false; tape.dress(cover, shown); words.draw(0, true); }
      };
    }
  };

  /** A cassette with the album's cover on its label. */
  function cassette(s) {
    const group = new THREE.Group(), w = 1.0 * s, h = 0.635 * s, d = 0.1 * s;
    const shell = new THREE.MeshPhysicalMaterial({ color: "#2b2725", roughness: 0.38, clearcoat: 0.4, clearcoatRoughness: 0.3 });
    const body = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, 0.022 * s), shell);
    body.castShadow = body.receiveShadow = true;
    const front = sheet(960, 610), sticker = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.985, h * 0.98), new THREE.MeshStandardMaterial({ map: front.map, roughness: 0.62, transparent: true, emissive: "#ffffff", emissiveMap: front.map, emissiveIntensity: 0.16 }));
    sticker.position.z = d / 2 + 0.002;
    const hub = sheet(96, 96), hx = hub.x;
    hx.translate(48, 48); hx.fillStyle = "#e9e2d2"; hx.beginPath(); hx.arc(0, 0, 46, 0, 7); hx.arc(0, 0, 29, 0, 7, true); hx.fill();
    for (let i = 0; i < 6; i++) { hx.rotate(Math.PI / 3); hx.fillRect(-4.500, 18, 9, 16); }
    hub.done();
    const reels = [-0.213, 0.213].map((at) => {
      const reel = new THREE.Mesh(new THREE.PlaneGeometry(0.115 * s, 0.115 * s), new THREE.MeshStandardMaterial({ map: hub.map, transparent: true, roughness: 0.5, emissive: "#ffffff", emissiveMap: hub.map, emissiveIntensity: 0.2 }));
      reel.position.set(at * s, 0.03 * s, d / 2 + 0.005);
      return reel;
    });
    group.add(body, sticker, ...reels);
    return {
      group,
      turn(dt) { for (const reel of reels) reel.rotation.z += dt * 2.6; },
      dress(source, { title = "", artist = "" }) {
        const { x } = front, W = 960, H = 610;
        x.clearRect(0, 0, W, H);
        // The label: the cover runs across it, with a written strip along the top
        x.save(); x.beginPath(); x.roundRect(42, 38, W - 84, 440, 16); x.clip();
        x.fillStyle = "#efe6d2"; x.fillRect(0, 0, W, H);
        if (source) { const cut = source.width * 0.36; x.drawImage(source, 0, source.height * 0.3, source.width, cut, 42, 158, W - 84, 320); }
        x.fillStyle = "#efe6d2"; x.fillRect(42, 38, W - 84, 122);
        x.fillStyle = "#b9402a"; x.fillRect(42, 152, W - 84, 7);
        x.fillStyle = "#26180f"; x.textBaseline = "middle";
        x.font = "700 60px Figtree, sans-serif"; x.fillText("A", 72, 98);
        const words = [title, artist].filter(Boolean).join(", "), { size } = fit(x, words, (z) => `${z}px 'Reenie Beanie', cursive`, [92, 80, 68, 58], 700);
        x.save(); x.beginPath(); x.rect(140, 40, 750, 110); x.clip(); x.font = `${size}px 'Reenie Beanie', 'Segoe Print', cursive`; x.fillText(words, 146, 98); x.restore();
        x.restore();
        // The window, with the tape wound on its two reels
        x.save(); x.beginPath(); x.roundRect(188, 196, W - 376, 162, 80); x.fillStyle = "#141110"; x.fill(); x.clip();
        for (const [cx, r] of [[275, 190], [685, 120]]) { x.fillStyle = "#3b2417"; x.beginPath(); x.arc(cx, 277, r, 0, 7); x.fill(); x.strokeStyle = "rgb(255 220 190 / .07)"; for (let k = 62; k < r; k += 9) { x.beginPath(); x.arc(cx, 277, k, 0, 7); x.stroke(); } }
        x.restore();
        x.strokeStyle = "rgb(255 255 255 / .28)"; x.lineWidth = 3; x.beginPath(); x.roundRect(188, 196, W - 376, 162, 80); x.stroke();
        // The thicker part along the bottom, and its screws
        x.fillStyle = "rgb(255 255 255 / .05)"; x.beginPath(); x.moveTo(200, 604); x.lineTo(236, 496); x.lineTo(724, 496); x.lineTo(760, 604); x.fill();
        for (const [cx, cy] of [[34, 576], [926, 576], [480, 552]]) { x.fillStyle = "#8b857c"; x.beginPath(); x.arc(cx, cy, 10, 0, 7); x.fill(); x.fillStyle = "#3a3632"; x.fillRect(cx - 7, cy - 1.5, 14, 3); x.fillRect(cx - 1.5, cy - 7, 3, 14); }
        front.done();
      },
      free() { front.map.dispose(); hub.map.dispose(); }
    };
  }

  function name(view) { shown = { title: view?.title || "", artist: view?.artist || "", key: view?.uri || view?.id || "" }; }

  /** Puts the machine's moving parts where they are in this picture. */
  function build() {
    stop?.(); stop = null;
    live?.free(); holder.clear(); live = null;
    stage.standFor(marks ? player : "turntable", marks || {});
    if (player === "turntable") holder.add(brassSocket());
    if (!machines[player] || !marks) return;
    live = machines[player]();
    live.show = (view, source) => { name(view); cover = source; live.quick(); };
    holder.add(live.group);
    let clock = 0;
    live.step(0, 0.016);
    stop = stage.act(null, (dt) => { clock += dt; if (live?.moving() || stage.busy) live?.step(clock, dt); });
  }

  /* ---------- The lamp ---------- */

  let lampOn = true;
  const setLamp = (level) => { room.setLamp(level); stage.setLamp(level); };
  const lampSpot = ([x, y, z] = place.lamp.touch) => { const { at: foot, s } = LAMP_FOOT[layout]; return toStage([foot[0] + x * s, foot[1] + y * s, foot[2] + z * s]); };

  const flameMap = (() => {
    const { x, map, done } = sheet(64, 128);
    for (const [wide, tall, colour] of [[26, 112, "rgb(255 120 24 / .55)"], [19, 92, "rgb(255 176 60 / .85)"], [11, 62, "rgb(255 240 200 / 1)"]]) {
      x.fillStyle = colour; x.shadowColor = colour; x.shadowBlur = 8;
      x.beginPath(); x.moveTo(32, 122 - tall); x.bezierCurveTo(32 + wide * 0.4, 122 - tall * 0.6, 32 + wide, 122 - tall * 0.36, 32, 122); x.bezierCurveTo(32 - wide, 122 - tall * 0.36, 32 - wide * 0.4, 122 - tall * 0.6, 32, 122 - tall); x.fill();
    }
    x.shadowBlur = 0; x.fillStyle = "rgb(70 110 255 / .5)"; x.beginPath(); x.ellipse(32, 116, 6, 7, 0, 0, 7); x.fill();
    done();
    return map;
  })();
  const matchLight = new THREE.PointLight("#ff9a45", 0, 0, 2);
  scene.add(matchLight);

  /** A thread of smoke that climbs, curls and thins out. */
  function smoke(from, seconds = 5, amount = 1) {
    const map = glow([214, 206, 198], 0.5), group = new THREE.Group(), seed = Math.random() * 9;
    const puffs = Array.from({ length: 46 }, (_, i) => {
      const puff = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, opacity: 0 }));
      puff.userData.born = (i / 46) * 0.62;
      group.add(puff);
      return puff;
    });
    const stopIt = stage.act(group, () => {});
    return tween(seconds, (t) => {
      for (const puff of puffs) {
        const age = (t - puff.userData.born) / 0.38;
        puff.visible = age > 0 && age < 1;
        if (!puff.visible) continue;
        const up = age * 2.7, curl = up * up * 0.05;
        puff.position.set(from.x + Math.sin(up * 2.9 - t * 9 + seed) * curl + 0.05 * up, from.y + up, from.z + Math.cos(up * 2.1 - t * 6) * curl * 0.5);
        puff.scale.setScalar(0.05 + age * 0.42);
        puff.material.opacity = 0.30 * amount * Math.sin(Math.min(1, age * 6) * Math.PI / 2) * (1 - age) ** 1.4 * (1 - t * 0.5);
      }
    }, ease.linear).then(() => { stopIt(); map.dispose(); puffs.forEach((p) => p.material.dispose()); });
  }

  /** A match, ready lit, for the hand to hold. */
  function match() {
    const group = new THREE.Group();
    const stick = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, 0.52).translate(0, 0, -0.2), new THREE.MeshStandardMaterial({ color: "#d9b98a", roughness: 0.8 }));
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.021, 12, 10).scale(1, 1, 1.5).translate(0, 0, -0.46), new THREE.MeshStandardMaterial({ color: "#2a1a14", roughness: 0.95 }));
    const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: flameMap, transparent: true, depthWrite: false, toneMapped: false }));
    flame.center.set(0.5, 0.05);
    flame.position.set(0, 0, -0.46);
    group.add(stick, head, flame);
    const end = V(), clock = { t: 0 };
    let burning = 0;
    const stopIt = stage.act(null, (dt) => {
      clock.t += dt;
      const flick = 1 + Math.sin(clock.t * 23) * 0.06 + Math.sin(clock.t * 37 + 1) * 0.05;
      flame.scale.set(0.13 * burning, 0.27 * burning * flick, 1);
      flame.visible = burning > 0.01;
      head.getWorldPosition(end); flame.getWorldPosition(end);
      matchLight.position.copy(end).y += 0.15;
      matchLight.intensity = burning * 5 * flick;
    });
    return { group, end: () => flame.getWorldPosition(V()), set burning(v) { burning = v; }, free() { stopIt(); matchLight.intensity = 0; group.removeFromParent(); } };
  }

  async function lampOff() {
    const { way, neon } = place.lamp, spot = lampSpot();
    if (way === "match") { // blown out: the flame leans, fights, and goes
      sound("blow");
      for (const [level, seconds] of [[0.62, 0.12], [0.95, 0.10], [0.4, 0.14], [0.7, 0.08], [0.12, 0.12], [0.3, 0.06], [0, 0.10]]) { const from = room.lampLevel; await tween(seconds, (t) => setLamp(from + (level - from) * t), ease.soft); }
      smoke(spot.clone().add(V(0, 0.04, 0)), 6);
      return;
    }
    enter(spot);
    if (way === "pull") await pull(spot, () => { sound("chain"); setLamp(0); });
    else await press(spot, [-0.12, 0.32, 0], { from: V(0.1, 0.35, 0.6), onDown: () => { sound("switch"); if (!neon) tween(0.16, (t) => setLamp((1 - t) ** 2), ease.linear); else setLamp(0); } });
    await exit(spot);
  }
  async function pull(spot, onClick) {
    const angle = [-0.05, 0.5, 0.1];
    await glide([reach("hold", "pinch", spot, angle, V(0.12, 0.1, 0.4)), reach("hold", "pinch", spot, angle)], 1.05, { curve: ease.reach, pose: "hold", posed: 1 });
    await go(reach("hold", "pinch", spot, angle, V(0, -0.2, 0.02)), 0.2, { curve: ease.in });
    onClick();
    await go(reach("hold", "pinch", spot, angle), 0.16, { curve: ease.out });
    await go(reach("open", "pinch", spot, angle, V(0.15, 0.1, 0.5)), 0.3, { curve: ease.soft, pose: "open" });
  }
  async function lampBack() {
    const { way, neon } = place.lamp, spot = lampSpot();
    if (way === "match") {
      const lucifer = match(), angle = [-0.18, 0.62, 0.05];
      enter(spot, "hold");
      hand.group.add(lucifer.group);
      // The match sits between finger and thumb, its head ahead of them
      const held = (off) => { const goal = reach("hold", "pinch", spot, angle, off); return goal; };
      lucifer.group.scale.setScalar(1 / hand.group.scale.x);
      lucifer.group.position.copy(hand.group.worldToLocal(hand.tip("pinch")));
      const nose = V(0, 0, 0.46).applyQuaternion(held(V()).quaternion); // from the head of the match back to the fingers
      sound("strike");
      tween(0.35, (t) => { lucifer.burning = t < 0.4 ? t * 3.6 : 1.44 - (t - 0.4) * 0.73; }, ease.linear);
      await glide([held(nose.clone().add(V(0.45, 0.5, 0.55))), held(nose.clone().add(V(0, 0.05, 0.02)))], 1.55, { curve: ease.reach });
      await wait(0.35);
      await tween(0.9, (t) => setLamp(t * t * (0.75 + 0.25 * Math.sin(t * 21))), ease.linear);
      setLamp(1);
      await go(held(nose.clone().add(V(0.45, 0.35, 0.7))), 0.45, { curve: ease.soft });
      // Shaken out
      const kept = hand.group.quaternion.clone(), turn = new THREE.Quaternion();
      await tween(0.5, (t) => { hand.group.quaternion.copy(kept).multiply(turn.setFromAxisAngle(V(0, 1, 0), Math.sin(t * Math.PI * 5) * 0.16)); lucifer.burning = Math.max(0, 1 - t * 1.6); }, ease.linear);
      smoke(lucifer.end(), 3, 0.6);
      await exit(spot);
      lucifer.free();
      return;
    }
    const on = async () => {
      if (neon) { // the tubes stutter before they catch
        sound("neon");
        for (const [level, seconds] of [[0.7, 0.05], [0.05, 0.16], [0.5, 0.06], [0.12, 0.38], [0.85, 0.07], [0.3, 0.30], [1, 0.22]]) { const from = room.lampLevel; await tween(seconds, (t) => setLamp(from + (level - from) * t), ease.linear); }
      } else await tween(0.3, (t) => setLamp(1 - (1 - t) ** 3), ease.linear);
    };
    enter(spot);
    if (way === "pull") await pull(spot, () => { sound("chain"); on(); });
    else await press(spot, [-0.12, 0.32, 0], { from: V(0.1, 0.35, 0.6), onDown: () => { sound("switch"); on(); } });
    await exit(spot);
  }

  /* ---------- Earphones ---------- */

  const ears = { on: false, set: null };
  const AHEAD = V(0, 0, 1);
  /** The socket: where it is, which way it faces, and how a hand comes to it. The laptop's is in its side. */
  function socket() {
    const { x, y, z } = (() => {
      if (player !== "turntable" && marks?.spots.jack) return at("jack");
      const { plinth } = stage.space;
      return toStage([plinth[0] + 0.158, plinth[1] - 0.177, 0.046]);
    })();
    const side = player === "laptop", turn = (player !== "turntable" && marks?.turn) || 0;
    const out = (side ? V(1, 0, 0) : V(0, 0, 1)).applyAxisAngle(V(0, 1, 0), turn);
    return { spot: V(x, y, z).addScaledVector(out, side ? -0.03 : 0.018), out, turned: new THREE.Quaternion().setFromUnitVectors(AHEAD, out), angle: side ? [-0.30, 0.95, 0.05] : [-0.06, 0.28 + turn, 0] };
  }
  /** The turntable's photograph has no socket for earphones, so here is one. */
  function brassSocket() {
    const { spot } = socket(), group = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.LatheGeometry([[0.021, 0], [0.021, 0.014], [0.027, 0.020], [0.040, 0.020], [0.050, 0.010], [0.050, 0]].map(([r, h]) => new THREE.Vector2(r, h)), 48).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#b98a4a", metalness: 1, roughness: 0.32 }));
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.024, 32).translate(0, 0, 0.003), new THREE.MeshBasicMaterial({ color: "#050404" }));
    group.add(ring, hole);
    group.position.copy(spot).add(V(0, 0, -0.018));
    return group;
  }
  /** Somewhere past the edge of the picture, that near to us: where our own ear is. */
  function nearby(u, v, distance) {
    const spot = V(u, v, 0.5).unproject(camera).sub(camera.position).normalize();
    return camera.position.clone().addScaledVector(spot, distance);
  }
  const PLUG = 0.40; // from its shoulder to where the lead comes out
  function earphones() {
    const group = new THREE.Group(), white = new THREE.MeshPhysicalMaterial({ color: "#ece7df", roughness: 0.32, clearcoat: 0.6 }), dark = new THREE.MeshStandardMaterial({ color: "#2b2a2c", roughness: 0.7 });
    const mesh = new THREE.MeshStandardMaterial({ color: "#8d8a86", metalness: 0.9, roughness: 0.42 }), gold = new THREE.MeshStandardMaterial({ color: "#d9b060", metalness: 1, roughness: 0.22 });
    const round = (points, material, n = 32) => new THREE.Mesh(new THREE.LatheGeometry(points.map(([r, h]) => new THREE.Vector2(r, h)), n).rotateX(Math.PI / 2), material);
    const bud = () => {
      const b = new THREE.Group();
      const shell = round([[0, 0.066], [0.040, 0.062], [0.066, 0.046], [0.083, 0.016], [0.086, -0.006], [0.074, -0.030], [0.050, -0.046], [0.036, -0.052]], white, 40);
      const grille = round([[0, 0.0675], [0.030, 0.0655], [0.038, 0.0625]], mesh, 28);
      const tip = round([[0.034, -0.044], [0.058, -0.058], [0.062, -0.076], [0.052, -0.104], [0.034, -0.120], [0.020, -0.118], [0.018, -0.094]], dark, 32);
      const stem = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.17, 6, 16).translate(0, -0.135, 0.012), white), relief = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.013, 0.07, 14).translate(0, -0.27, 0.012), dark);
      b.add(shell, grille, tip, stem, relief);
      return b;
    };
    const buds = [bud(), bud()], plug = new THREE.Group();
    // Tip, two black rings and a sleeve; a shoulder; the grip; then rubber ribs where the lead bends
    const pin = round([[0, -0.155], [0.010, -0.150], [0.0165, -0.136], [0.012, -0.124], [0.0172, -0.114], [0.0172, 0]], gold, 24);
    const bands = [-0.106, -0.070].map((z) => { const band = round([[0.0176, z - 0.004], [0.0176, z + 0.004]], dark, 24); return band; });
    const grip = round([[0.017, 0], [0.036, 0], [0.041, 0.006], [0.042, 0.020], [0.042, 0.185], [0.038, 0.210], [0.030, 0.224]], white, 40), shoulder = round([[0.0425, 0.022], [0.0435, 0.027], [0.0425, 0.032]], gold, 40);
    const ribs = round([[0.030, 0.222], ...Array.from({ length: 7 }, (_, i) => { const z = 0.232 + i * 0.024, r = 0.029 - i * 0.0018; return [[r, z], [r, z + 0.013], [r - 0.006, z + 0.016], [r - 0.006, z + 0.021]]; }).flat(), [0.0135, PLUG]], dark, 28);
    const tail = new THREE.Group();
    tail.add(pin, ...bands);
    plug.add(tail, grip, shoulder, ribs);
    const lead = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshPhysicalMaterial({ color: "#e4ded5", roughness: 0.45, clearcoat: 0.2 }));
    const branches = buds.map(() => new THREE.Mesh(new THREE.BufferGeometry(), lead.material)), join = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.09, 6, 14), white);
    for (const part of [lead, ...branches]) part.frustumCulled = false;
    group.add(...buds, plug, lead, ...branches, join);
    group.traverse((o) => { o.castShadow = true; });

    const cord = createCord(), points = Array.from({ length: cord.count }, () => V()), curve = new THREE.CatmullRomCurve3(points, false, "centripetal");
    const thread = (part, path, n) => { part.geometry.dispose(); part.geometry = new THREE.TubeGeometry(path, n, 0.0135, 8); };
    const draw = () => {
      points.forEach((p, i) => cord.point(i, p));
      thread(lead, curve, 110);
      const worn = !group.userData.carried;
      join.visible = !worn;
      branches.forEach((branch, i) => {
        branch.visible = !worn;
        if (worn) return;
        const top = buds[i].localToWorld(V(0, -0.30, 0.012)), end = points.at(-1), sag = Math.min(1.4, top.distanceTo(end) * 0.12);
        thread(branch, new THREE.CatmullRomCurve3([top, top.clone().lerp(end, 0.33).add(V(0, -sag, 0)), top.clone().lerp(end, 0.7).add(V(0, -sag, 0)), end.clone()]), 36);
      });
      if (!worn) { join.position.copy(points.at(-1)); join.quaternion.setFromUnitVectors(V(0, 1, 0), points.at(-1).clone().sub(points.at(-3)).normalize()); }
    };
    const stopIt = stage.act(null, (dt) => { if (cord.move(dt) || group.userData.carried) draw(); });
    return {
      group, buds, plug, pin: tail, cord, draw,
      /** The lead comes straight out of the plug before it may bend. */
      hang() {
        const back = V(0, 0, 1).applyQuaternion(plug.quaternion), gap = 0.09;
        cord.pin(0, plug.position.clone().addScaledVector(back, PLUG - 0.02)); cord.pin(1, plug.position.clone().addScaledVector(back, PLUG - 0.02 + gap));
      },
      free() { stopIt(); group.removeFromParent(); group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); }
    };
  }
  /** Our end of it: up past the bottom of the picture, to our ear. */
  const ourEnd = () => nearby(0.72, -1.42, 8);
  const longEnough = (from, to) => from.distanceTo(to) * 1.10 + 0.5;
  /** Plugged in already, and the lead at rest. */
  function settle() {
    const { spot, turned, out } = socket(), { set } = ears, end = ourEnd(), start = spot.clone().addScaledVector(out, PLUG);
    set.plug.position.copy(spot); set.plug.quaternion.copy(turned); set.plug.visible = true; set.pin.visible = false;
    set.buds.forEach((b) => { b.visible = false; });
    set.cord.lay([start, start.clone().addScaledVector(out, 0.5).setY(0.05), start.clone().lerp(end, 0.4).setY(0.03).addScaledVector(out, 0.5), end], longEnough(start, end));
    set.hang(); set.cord.pin(-1, end);
    set.cord.rest(); set.draw();
  }
  /** One earpiece goes in the left ear, the other in the right, then the plug into the machine: onEar("left"), onEar("right"), onPlug(). */
  async function plugIn({ onEar = () => {}, onPlug = () => {} } = {}) {
    if (ears.on) return;
    ears.on = true;
    const set = ears.set = earphones(), { cord, plug, buds } = set;
    scene.add(set.group);
    const angle = [0.42, 0.5, -0.15], showAt = nearby(0.10, -0.12, 12.5), left = nearby(-1.22, -0.42, 4.4), right = nearby(1.28, -0.46, 4.2);
    // The earpieces hang from the fingers, the lead from them, and the plug swings at the end of it
    const swing = V(), lastTip = V(), tipNow = V(), down = V(), near = V(), joint = V();
    let inLeft = false;
    set.group.userData.carried = true;
    const carry = () => {
      tipNow.copy(hand.tip("pinch"));
      swing.multiplyScalar(0.88).addScaledVector(near.copy(tipNow).sub(lastTip), -0.55); lastTip.copy(tipNow);
      const [first, second] = buds; // the first goes in the left ear, the second in the right
      if (!inLeft) { first.position.copy(tipNow).add(V(0, 0.01, 0)); first.rotation.set(0.25 + swing.z, 0.75, 0.12 - swing.x); }
      if (inLeft) { second.position.copy(tipNow).add(V(0, 0.01, 0)); second.rotation.set(0.25 + swing.z, -0.75, 0.12 - swing.x); }
      else { second.position.copy(tipNow).add(V(0.16, -0.17, 0.04)).addScaledVector(swing, 0.8); second.rotation.set(0.35 + swing.z * 2, -0.4, -0.18 - swing.x * 2); }
      set.group.updateMatrixWorld();
      // Their two short leads meet a hand's width below, or midway once one of them is worn
      if (inLeft) near.copy(first.position).lerp(tipNow, 0.6).add(V(0, -1.5, -0.2)); else near.copy(tipNow).add(V(0.06, -1.05, 0.05)).addScaledVector(swing, 1.4);
      joint.lerp(near, 0.22);
      cord.pin(-1, joint);
      cord.point(0, plug.position); cord.point(3, down);
      down.sub(plug.position).normalize();
      plug.quaternion.slerp(new THREE.Quaternion().setFromUnitVectors(AHEAD, down), 0.5);
      plug.position.addScaledVector(V(0, 0, 1).applyQuaternion(plug.quaternion), -PLUG + 0.02);
      plug.position.y = Math.max(0.045, plug.position.y);
    };
    enter(nearby(1.1, -1.25, 11), "hold");
    put(reach("hold", "pinch", nearby(1.15, -1.3, 11), angle));
    lastTip.copy(hand.tip("pinch")); joint.copy(lastTip).add(V(0.06, -1.05, 0.05));
    cord.lay([joint.clone().add(V(0.2, -2.6, 0.3)), joint], 2.7);
    carry();
    await go(reach("hold", "pinch", showAt, angle), 1.05, { curve: ease.out, during: carry });
    await go(reach("hold", "pinch", showAt.clone().add(V(-0.05, 0.07, 0)), [0.46, 0.56, -0.12]), 0.5, { curve: ease.soft, during: carry });
    // Across to the left ear, a small push and a twist until it sits
    const fit = async (ear, turnedTo, side) => {
      const inward = V(side === "left" ? -0.14 : 0.14, 0, 0.05);
      await go(reach("hold", "pinch", ear, turnedTo), 0.9, { curve: ease.both, during: carry, arc: 0.2 });
      sound("ear");
      onEar(side);
      await go(reach("hold", "pinch", ear.clone().add(inward), [turnedTo[0], turnedTo[1], turnedTo[2] + 0.22]), 0.22, { curve: ease.in, during: carry });
    };
    await fit(left, [0.70, 0.95, 0.10], "left");
    inLeft = true;
    await tween(0.35, carry, ease.linear);
    await glide([reach("hold", "pinch", nearby(0.02, -0.40, 8.5), [0.55, 0.6, -0.1]), reach("hold", "pinch", right.clone().add(V(-0.1, 0, 0)), [0.72, 0.85, -0.5])], 1.25, { during: carry });
    await fit(right, [0.75, 0.9, -0.5], "right");
    set.group.userData.carried = false;
    buds.forEach((b) => { b.visible = false; });
    await wait(0.6);
    // Now the other end, out of sight until the hand brings it
    const { spot, out, turned, angle: level } = socket(), end = ourEnd(), held = 0.13;
    const straight = new THREE.Quaternion().setFromEuler(new THREE.Euler(...level, "YXZ")).invert();
    const bring = () => {
      plug.quaternion.copy(hand.group.quaternion).multiply(straight).multiply(turned);
      plug.position.copy(hand.tip("pinch")).addScaledVector(V(0, 0, 1).applyQuaternion(plug.quaternion), -held);
      set.hang();
    };
    const to = (back, lift = 0, aside = 0) => reach("hold", "pinch", spot, level, out.clone().multiplyScalar(back + held).add(V(aside, lift, 0)));
    put(away(spot));
    bring();
    cord.lay([plug.position.clone(), plug.position.clone().lerp(end, 0.5).add(V(0, -1, 0)), end], longEnough(spot.clone().addScaledVector(out, PLUG), end));
    set.hang(); cord.pin(-1, end); cord.rest(160);
    await glide([to(0.62, 0.16, 0.05), to(0.26, 0.02)], 1.35, { curve: ease.reach, during: bring });
    await wait(0.12); // lining it up
    await go(to(0.13), 0.24, { curve: ease.soft, during: bring });
    await go(to(0), 0.12, { curve: ease.in, during: bring });
    plug.position.copy(spot); plug.quaternion.copy(turned); set.pin.visible = false; set.hang();
    sound("plug");
    onPlug();
    await wait(0.22);
    await go(reach("open", "pinch", spot, level, out.clone().multiplyScalar(held + 0.10).add(V(0.10, 0.12, 0.10))), 0.32, { curve: ease.soft, pose: "open" });
    await exit(spot);
  }
  async function unplug({ onOut = () => {}, onEar = () => {} } = {}) {
    if (!ears.on) return;
    const { set } = ears, { spot, out, turned, angle: level } = socket(), held = 0.13;
    const straight = new THREE.Quaternion().setFromEuler(new THREE.Euler(...level, "YXZ")).invert();
    const to = (back, lift = 0, pose = "hold") => reach(pose, "pinch", spot, level, out.clone().multiplyScalar(back + held).add(V(0, lift, 0)));
    const bring = () => {
      set.plug.quaternion.copy(hand.group.quaternion).multiply(straight).multiply(turned);
      set.plug.position.copy(hand.tip("pinch")).addScaledVector(V(0, 0, 1).applyQuaternion(set.plug.quaternion), -held);
      set.hang();
    };
    enter(spot);
    await glide([to(0.12, 0.14), to(0)], 1.05, { curve: ease.reach, pose: "hold", posed: 1 });
    await wait(0.08);
    set.pin.visible = true;
    sound("unplug");
    onOut();
    await go(to(0.2), 0.16, { curve: ease.out, during: bring });
    await glide([to(0.5, 0.2), away(spot)], 1.0, { curve: ease.leave, during: bring });
    onEar("left"); sound("ear");
    await wait(0.45);
    onEar("right"); sound("ear");
    hand.setGrip(0);
    hand.group.visible = false;
    set.free();
    Object.assign(ears, { on: false, set: null });
  }

  return {
    get player() { return player; },
    /** The machine that changes songs itself, or null for the turntable. */
    get machine() { return live && player !== "turntable" ? live : null; },
    setPlace(next) { place = next; },
    /** Which of the laptop's buttons brings the next song: previous, play or next. */
    aim(which) { aim = which; },
    setPlayer(next, view, source) { player = next; name(view); cover = source; marks = null; },
    setView(view) {
      layout = view.layout;
      marks = view.marks;
      build();
      live?.quick();
      if (ears.on && ears.set && !stage.busy) settle();
    },
    get lampOn() { return lampOn; },
    /** animate: with the hand, or at once. */
    async setLamp(on, animate = true) {
      if (on === lampOn) return;
      lampOn = on;
      if (!animate) return setLamp(on ? 1 : 0);
      await (on ? lampBack() : lampOff());
      setLamp(on ? 1 : 0);
    },
    get plugged() { return ears.on; },
    plugIn, unplug,
    /** Without the hand: they're simply there, or gone. */
    setPlugged(on) {
      if (on === ears.on) return;
      if (on) { ears.on = true; ears.set = earphones(); scene.add(ears.set.group); settle(); } else { ears.set.free(); Object.assign(ears, { on: false, set: null }); }
    }
  };
}
