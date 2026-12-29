// Draws the listening room: photographs of a 3D scene, with the live album cover,
// turning record and moving tonearm composited in the photographs' own light.
import { homography, pickLayout, placeView, armTarget, stepTowards, project } from "./room-math.js";

const VERTEX = `#version 300 es
in vec2 a; out vec2 screen;
void main() { screen = a * .5 + .5; screen.y = 1. - screen.y; gl_Position = vec4(a, 0., 1.); }`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 screen; out vec4 color;
uniform sampler2D dark, light, arm, coverA, coverB, paper, bare;
uniform mat3 toSleeve, toRecord, toPaper;
uniform vec4 view, armBox, bareBox;
uniform float fade, turn, labelRadius, seed, hasPaper, lifted, dim, aspect, horizon;
uniform vec2 lamp, beam, ball; // lamp: where it stands. beam, ball: position or time, then strength
uniform vec2 pixels;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
vec2 plane(mat3 m, vec2 p) { vec3 q = m * vec3(p, 1.); return q.xy / q.z; }
// 1 inside the unit square, with a one-pixel soft edge
float inside(vec2 uv) {
  vec2 d = min(uv, 1. - uv), w = max(fwidth(uv), 1e-5);
  vec2 e = clamp(d / w + .5, 0., 1.);
  return e.x * e.y;
}
// How much of a cropped photograph to use here, feathered at its border
float within(vec2 b, float soft) {
  vec2 m = min(b, 1. - b);
  return smoothstep(0., soft, m.x) * smoothstep(0., soft, m.y);
}
// Light thrown through a window with four panes
float panes(vec2 q) {
  q.x += q.y * .28;
  vec2 cell = abs(fract(q * vec2(2.)) - .5), on = step(abs(q - .5), vec2(.5));
  vec2 pane = 1. - smoothstep(.34, .5, cell);
  return pane.x * pane.y * on.x * on.y;
}
// Spots from a turning mirror ball
vec3 spots(vec2 q, float time) {
  q.x += time * .055;
  q *= 7.5;
  vec2 cell = floor(q);
  q -= cell + .5 + (vec2(hash(cell), hash(cell + 7.)) - .5) * .5;
  float size = .13 + hash(cell + 3.) * .09;
  float spot = 1. - smoothstep(size * .45, size, length(q * vec2(1., 1.25)));
  float hue = hash(cell + 11.);
  return spot * (hue < .3 ? vec3(1., .55, .35) : hue < .5 ? vec3(.5, .75, 1.) : vec3(1., .92, .74));
}
vec3 art(vec2 uv) { return mix(texture(coverA, uv).rgb, texture(coverB, uv).rgb, fade); }

void main() {
  vec2 p = view.xy + screen * view.zw;
  vec3 pressed = texture(dark, p).rgb;
  vec3 lit = max(texture(light, p).rgb - pressed, 0.);

  // With the record lifted off, the bare platter shows
  vec2 o = (p - bareBox.xy) / bareBox.zw;
  float off = lifted * within(o, .03);
  vec3 scene = off > 0. ? mix(pressed, texture(bare, clamp(o, 0., 1.)).rgb, off) : pressed;

  // Tonearm frame, feathered at its border
  vec2 b = (p - armBox.xy) / armBox.zw;
  float inArm = 0., armHere = 0.;
  if (b.x > 0. && b.y > 0. && b.x < 1. && b.y < 1.) {
    inArm = within(b, .03);
    vec3 withArm = texture(arm, b).rgb;
    armHere = smoothstep(.02, .07, length(withArm - pressed)) * inArm;
    scene = mix(scene, withArm, mix(inArm, armHere, off));
  }

  // Record: the reflections stay still while the pressing's small flaws travel through them
  vec2 q = plane(toRecord, p) * 2. - 1.;
  float r = length(q), edge = fwidth(r);
  float s = sin(turn), c = cos(turn);
  vec2 spun = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  if (r < .985 && r > labelRadius) {
    vec2 dir = spun / r;
    float warp = noise(dir * 1.7 + 4.) * .6 + noise(dir * 5. + r * 2.) * .4 - .5;
    float cell = hash(floor(spun * 170.));
    float dust = step(.9994, cell) * smoothstep(.985, .9, r);
    scene *= 1. + (warp * .42 + dust * 1.6) * (1. - armHere) * (1. - off);
  }

  // What the light falls on: the cover, the label, or their colour bouncing around the room
  vec3 bounce = mix(textureLod(coverA, vec2(.5), 9.).rgb, textureLod(coverB, vec2(.5), 9.).rgb, fade);
  vec3 ink = bounce;
  vec2 sleeve = plane(toSleeve, p);
  ink = mix(ink, art(clamp(sleeve, 0., 1.)), inside(sleeve));
  vec2 lab = spun / labelRadius;
  float onLabel = 1. - smoothstep(labelRadius - edge, labelRadius + edge, r);
  if (r < labelRadius + .05) {
    vec3 printed = art(lab * .47 + .5);
    float l = r / labelRadius;
    printed *= 1. - .35 * smoothstep(.016, .0, abs(l - .335));
    ink = mix(ink, printed, onLabel);
  }
  float onRecord = 1. - smoothstep(.99, 1.01, r);
  scene += lit * ink * (1. - armHere * onLabel) * (1. - off * onRecord);

  // Handwriting on the liner notes
  if (hasPaper > .5) {
    vec2 sheet = plane(toPaper, p);
    float on = inside(sheet);
    if (on > 0.) scene *= mix(vec3(1.), texture(paper, sheet).rgb, on);
  }

  // Passing moods: the lamp falters, a car goes by, someone sets a mirror ball turning
  vec2 away = (p - lamp) * vec2(aspect, 1.);
  scene *= 1. - dim * (.36 + .5 / (1. + dot(away, away) * 6.)) * vec3(.9, 1., 1.12);
  float wall = 1. - smoothstep(horizon - .04, horizon + .02, p.y);
  if (beam.y > 0.) scene *= 1. + beam.y * panes((p - vec2(beam.x, horizon - .5)) / vec2(.62 / aspect, .44)) * mix(.12, 1., wall) * vec3(1., .9, .72);
  if (ball.y > 0.) scene *= 1. - ball.y * .34 + ball.y * 1.25 * spots(p * vec2(aspect, 1.), ball.x) * mix(.6, 1., wall);

  // Lens falloff and film grain
  vec2 v = screen - .5;
  scene *= 1. - dot(v, v) * .42;
  vec2 g = floor(screen * pixels / 1.25);
  float grain = hash(g + seed) + hash(g * 1.7 + seed + 9.) - 1.;
  float luma = dot(scene, vec3(.3, .59, .11));
  scene += grain * mix(.014, .030, smoothstep(.0, .45, luma));
  color = vec4(scene, 1.);
}`;

const REVOLUTION = (Math.PI * 2 * (100 / 3)) / 60; // 33 1/3 rpm, in radians a second
const FRAMES_PER_SECOND = 24;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${url}`));
    image.src = url;
  });
}

/** The sleeve shown when there is no cover: nothing playing, or a local file without artwork. */
function plainSleeve(title, artist) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 640;
  const x = canvas.getContext("2d");
  x.fillStyle = "#6b4426";
  x.fillRect(0, 0, 640, 640);
  for (let i = 0; i < 9000; i++) {
    x.fillStyle = `rgba(${Math.random() < 0.5 ? "30,14,4" : "214,160,104"},${Math.random() * 0.09})`;
    x.fillRect(Math.random() * 640, Math.random() * 640, 1 + Math.random() * 9, 1);
  }
  if (title) {
    x.fillStyle = "#23120a";
    x.font = "500 46px 'Libre Caslon Text', Georgia, serif";
    x.fillText(title, 44, 92, 552);
    x.font = "30px 'Libre Caslon Text', Georgia, serif";
    x.fillText(artist || "", 44, 138, 552);
  }
  return canvas;
}

export async function createRoom(canvas, { onView, reducedMotion = false } = {}) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" });
  if (!gl) throw new Error("This browser can't draw the room (WebGL 2 is off).");

  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(gl.getAttribLocation(program, "a"));
  gl.vertexAttribPointer(gl.getAttribLocation(program, "a"), 2, gl.FLOAT, false, 0, 0);
  const uniform = (name) => gl.getUniformLocation(program, name);
  const at = Object.fromEntries(["toSleeve", "toRecord", "toPaper", "view", "armBox", "fade", "turn", "labelRadius", "seed", "pixels", "hasPaper", "bareBox", "lifted", "dim", "aspect", "horizon", "lamp", "beam", "ball"].map((n) => [n, uniform(n)]));

  const sharp = gl.getExtension("EXT_texture_filter_anisotropic");
  const units = ["dark", "light", "arm", "coverA", "coverB", "paper", "bare"];
  const textures = {};
  units.forEach((name, unit) => {
    textures[name] = gl.createTexture();
    gl.uniform1i(uniform(name), unit);
  });
  function upload(name, source, mipmap = false) {
    gl.activeTexture(gl.TEXTURE0 + units.indexOf(name));
    gl.bindTexture(gl.TEXTURE_2D, textures[name]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mipmap ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (mipmap) {
      gl.generateMipmap(gl.TEXTURE_2D);
      if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    }
  }

  const state = {
    layout: null, geometry: null, frames: [], frame: 0, shownFrame: -1, decoding: false,
    playing: false, loaded: false, progress: 0, speed: 0, turn: 0.6, fade: 1, seed: 1, last: 0, running: false,
    held: false, lifted: 0, settled: [], light: { dim: 0, beam: [0, 0], ball: [0, 0] }
  };
  const blank = plainSleeve();
  upload("coverA", blank, true);
  upload("coverB", blank, true);
  let front = blank;
  let coverRequest = 0;

  /* ---------- Photographs ---------- */

  async function useLayout(name) {
    if (state.layout === name) return;
    state.layout = name;
    const geometry = await (await fetch(`room/${name}.json`)).json();
    const { swing, drop, track } = geometry.arm;
    const total = swing + drop + track;
    const [dark, light, first, bare] = await Promise.all([
      loadImage(`room/${name}-dark.webp`), loadImage(`room/${name}-light.webp`), loadImage(`room/${name}-arm-00.webp`), loadImage(`room/${name}-bare.webp`)
    ]);
    if (state.layout !== name) return;
    state.geometry = geometry;
    upload("dark", dark, true);
    upload("light", light, true);
    upload("arm", first);
    upload("bare", bare);
    state.frames = [];
    state.frame = state.shownFrame = 0;
    const [w, h] = geometry.size;
    const [x, y, bw, bh] = geometry.arm.box;
    gl.uniform4f(at.armBox, x / w, y / h, bw / w, bh / h);
    const [ox, oy, ow, oh] = geometry.bareBox;
    gl.uniform4f(at.bareBox, ox / w, oy / h, ow / w, oh / h);
    gl.uniform1f(at.aspect, w / h);
    state.lamp = project(geometry, geometry.space.lamp);
    state.horizon = project(geometry, [0, geometry.space.wall, name === "tall" ? 0.15 : 0])[1];
    gl.uniform2fv(at.lamp, state.lamp);
    gl.uniform1f(at.horizon, state.horizon);
    gl.uniform1f(at.labelRadius, geometry.labelRadius);
    gl.uniformMatrix3fv(at.toSleeve, true, homography(geometry.sleeve));
    gl.uniformMatrix3fv(at.toRecord, true, homography(geometry.record));
    gl.uniform1f(at.hasPaper, geometry.paper ? 1 : 0);
    if (geometry.paper) gl.uniformMatrix3fv(at.toPaper, true, homography(geometry.paper));
    state.loaded = true;
    resize();
    // The rest of the arm's travel arrives in the background; frames are decoded as they are needed.
    for (let i = 0; i < total; i++) {
      fetch(`room/${name}-arm-${String(i).padStart(2, "0")}.webp`).then((r) => (r.ok ? r.blob() : null)).then((blob) => {
        if (blob && state.layout === name) { state.frames[i] = blob; wake(); }
      }).catch(() => {});
    }
  }

  async function showArmFrame(index) {
    if (state.decoding || index === state.shownFrame || !state.frames[index]) return;
    state.decoding = true;
    const layout = state.layout;
    try {
      const bitmap = await createImageBitmap(state.frames[index]);
      if (layout === state.layout) { upload("arm", bitmap); state.shownFrame = index; }
      bitmap.close();
    } catch {
      state.frames[index] = null; // A damaged frame is skipped, not retried forever.
    } finally { state.decoding = false; }
    wake();
  }

  /* ---------- Drawing ---------- */

  function resize() {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    const name = pickLayout(width, height);
    if (name !== state.layout) { useLayout(name).catch((error) => console.error(error)); if (!state.geometry) return; }
    if (!state.geometry) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    gl.viewport(0, 0, canvas.width, canvas.height);
    const view = placeView(width, height, state.geometry);
    gl.uniform4f(at.view, view.x, view.y, view.w, view.h);
    gl.uniform2f(at.pixels, canvas.width, canvas.height);
    const toScreen = ([x, y]) => [((x - view.x) / view.w) * width, ((y - view.y) / view.h) * height];
    onView?.({ layout: state.layout, toScreen, geometry: state.geometry, view, lamp: state.lamp, horizon: toScreen([0, state.horizon]) });
    wake();
  }

  function draw(now) {
    state.running = false;
    if (!state.loaded) return;
    const dt = Math.min(0.1, (now - state.last) / 1000 || 0);
    state.last = now;

    // A heavy platter takes a moment to reach speed, and to stop
    const goal = state.playing && !state.held && !reducedMotion ? REVOLUTION : 0;
    state.speed += (goal - state.speed) * (1 - Math.exp(-dt / (goal ? 0.45 : state.held ? 0.12 : 0.3)));
    if (!goal && state.speed < 0.02) state.speed = 0;
    state.turn = (state.turn + state.speed * dt) % (Math.PI * 2);

    const target = armTarget(state.geometry.arm, state.engaged && !state.held, state.progress);
    state.frame = reducedMotion ? target : stepTowards(state.frame, target, dt * FRAMES_PER_SECOND * (state.held ? 2.2 : 1));
    showArmFrame(Math.round(state.frame));

    state.fade = Math.min(1, state.fade + dt / 0.9);
    const tick = Math.floor(now / 70);
    if (!reducedMotion && state.speed) state.seed = (tick * 0.37) % 17;

    if (state.held && !state.speed && Math.round(state.frame) === 0) state.settled.splice(0).forEach((done) => done());

    gl.uniform1f(at.turn, -state.turn); // clockwise, seen from above
    gl.uniform1f(at.lifted, state.lifted);
    gl.uniform1f(at.dim, state.light.dim);
    gl.uniform2fv(at.beam, state.light.beam);
    gl.uniform2fv(at.ball, state.light.ball);
    gl.uniform1f(at.fade, state.fade * state.fade * (3 - 2 * state.fade));
    gl.uniform1f(at.seed, state.seed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const moving = state.speed || goal || state.fade < 1 || Math.round(state.frame) !== target || state.settled.length;
    if (moving) wake();
  }

  function wake() {
    if (state.running) return;
    state.running = true;
    requestAnimationFrame(draw);
  }

  new ResizeObserver(resize).observe(canvas);
  canvas.addEventListener("webglcontextlost", (event) => event.preventDefault());
  canvas.addEventListener("webglcontextrestored", () => location.reload());
  await useLayout(pickLayout(canvas.clientWidth, canvas.clientHeight));

  function swapCover(source) {
    upload("coverA", front, true);
    upload("coverB", source, true);
    front = source;
    state.fade = 0;
    state.last = performance.now();
    wake();
  }

  return {
    /** The cover or plain sleeve now on show, and how far round its label has turned. */
    get front() { return front; },
    get turn() { return state.turn; },
    /** A picture ready for the sleeve and label: the cover, or a plain sleeve if it can't be had. */
    pressing: ({ artwork, title, artist }) => (artwork ? loadImage(artwork).catch(() => plainSleeve(title, artist)) : Promise.resolve(plainSleeve(title, artist))),
    show(source) { coverRequest++; swapCover(source); },
    /** Sends the tonearm home and stops the platter, so the record can be changed. */
    hold() {
      state.held = true;
      state.last = performance.now();
      return new Promise((done) => { state.settled.push(done); wake(); });
    },
    release() { state.held = false; state.last = performance.now(); wake(); },
    setLifted(lifted, turn) {
      state.lifted = lifted;
      if (turn !== undefined) state.turn = turn;
      wake();
    },
    /** dim: 0 to 1. beam: [where it is, strength]. ball: [seconds, strength]. */
    setLight(change) { Object.assign(state.light, change); wake(); },
    /** Puts a cover on the sleeve and label. Resolves to false if the image could not be used. */
    async setCover(url, { title, artist } = {}) {
      const mine = ++coverRequest;
      if (!url) { swapCover(plainSleeve(title, artist)); return true; }
      try {
        const image = await loadImage(url);
        if (mine === coverRequest) swapCover(image); // a newer song may have started meanwhile
        return true;
      } catch {
        if (mine === coverRequest) swapCover(plainSleeve(title, artist));
        return false;
      }
    },
    setPaper(source) { upload("paper", source, true); wake(); },
    setPlaying(playing) { state.playing = playing; state.last = performance.now(); wake(); },
    /** engaged: a record is on, so the needle rests on it even while paused. */
    setNeedle(engaged, progress) {
      state.engaged = engaged;
      state.progress = progress;
      wake();
    }
  };
}
