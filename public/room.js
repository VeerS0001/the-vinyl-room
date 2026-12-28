// Draws the listening room: photographs of a 3D scene, with the live album cover,
// turning record and moving tonearm composited in the photographs' own light.
import { homography, pickLayout, placeView, armTarget, stepTowards } from "./room-math.js";

const VERTEX = `#version 300 es
in vec2 a; out vec2 screen;
void main() { screen = a * .5 + .5; screen.y = 1. - screen.y; gl_Position = vec4(a, 0., 1.); }`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 screen; out vec4 color;
uniform sampler2D dark, light, arm, coverA, coverB, paper;
uniform mat3 toSleeve, toRecord, toPaper;
uniform vec4 view, armBox;
uniform float fade, turn, labelRadius, seed, hasPaper;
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
vec3 art(vec2 uv) { return mix(texture(coverA, uv).rgb, texture(coverB, uv).rgb, fade); }

void main() {
  vec2 p = view.xy + screen * view.zw;
  vec3 base = texture(dark, p).rgb;
  vec3 lit = max(texture(light, p).rgb - base, 0.);
  vec3 scene = base;

  // Tonearm frame, feathered at its border
  vec2 b = (p - armBox.xy) / armBox.zw;
  float inArm = 0., armHere = 0.;
  if (b.x > 0. && b.y > 0. && b.x < 1. && b.y < 1.) {
    vec2 m = min(b, 1. - b);
    inArm = smoothstep(0., .03, m.x) * smoothstep(0., .03, m.y);
    vec3 withArm = texture(arm, b).rgb;
    armHere = smoothstep(.02, .07, length(withArm - base)) * inArm;
    scene = mix(base, withArm, inArm);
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
    scene *= 1. + (warp * .42 + dust * 1.6) * (1. - armHere);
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
  scene += lit * ink * (1. - armHere * onLabel);

  // Handwriting on the liner notes
  if (hasPaper > .5) {
    vec2 sheet = plane(toPaper, p);
    float on = inside(sheet);
    if (on > 0.) scene *= mix(vec3(1.), texture(paper, sheet).rgb, on);
  }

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
  const at = Object.fromEntries(["toSleeve", "toRecord", "toPaper", "view", "armBox", "fade", "turn", "labelRadius", "seed", "pixels", "hasPaper"].map((n) => [n, uniform(n)]));

  const sharp = gl.getExtension("EXT_texture_filter_anisotropic");
  const units = ["dark", "light", "arm", "coverA", "coverB", "paper"];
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
    playing: false, loaded: false, progress: 0, speed: 0, turn: 0.6, fade: 1, seed: 1, last: 0, running: false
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
    const geometry = await (await fetch(`/room/${name}.json`)).json();
    const { swing, drop, track } = geometry.arm;
    const total = swing + drop + track;
    const [dark, light, first] = await Promise.all([
      loadImage(`/room/${name}-dark.webp`), loadImage(`/room/${name}-light.webp`), loadImage(`/room/${name}-arm-00.webp`)
    ]);
    if (state.layout !== name) return;
    state.geometry = geometry;
    upload("dark", dark, true);
    upload("light", light, true);
    upload("arm", first);
    state.frames = [];
    state.frame = state.shownFrame = 0;
    const [w, h] = geometry.size;
    const [x, y, bw, bh] = geometry.arm.box;
    gl.uniform4f(at.armBox, x / w, y / h, bw / w, bh / h);
    gl.uniform1f(at.labelRadius, geometry.labelRadius);
    gl.uniformMatrix3fv(at.toSleeve, true, homography(geometry.sleeve));
    gl.uniformMatrix3fv(at.toRecord, true, homography(geometry.record));
    gl.uniform1f(at.hasPaper, geometry.paper ? 1 : 0);
    if (geometry.paper) gl.uniformMatrix3fv(at.toPaper, true, homography(geometry.paper));
    state.loaded = true;
    resize();
    // The rest of the arm's travel arrives in the background; frames are decoded as they are needed.
    for (let i = 0; i < total; i++) {
      fetch(`/room/${name}-arm-${String(i).padStart(2, "0")}.webp`).then((r) => (r.ok ? r.blob() : null)).then((blob) => {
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
    onView?.({ layout: state.layout, toScreen: ([x, y]) => [((x - view.x) / view.w) * width, ((y - view.y) / view.h) * height], geometry: state.geometry });
    wake();
  }

  function draw(now) {
    state.running = false;
    if (!state.loaded) return;
    const dt = Math.min(0.1, (now - state.last) / 1000 || 0);
    state.last = now;

    // A heavy platter takes a moment to reach speed, and to stop
    const goal = state.playing && !reducedMotion ? REVOLUTION : 0;
    state.speed += (goal - state.speed) * (1 - Math.exp(-dt / (goal ? 0.45 : 0.3)));
    if (!goal && state.speed < 0.02) state.speed = 0;
    state.turn = (state.turn + state.speed * dt) % (Math.PI * 2);

    const target = armTarget(state.geometry.arm, state.engaged, state.progress);
    state.frame = reducedMotion ? target : stepTowards(state.frame, target, dt * FRAMES_PER_SECOND);
    showArmFrame(Math.round(state.frame));

    state.fade = Math.min(1, state.fade + dt / 0.9);
    const tick = Math.floor(now / 70);
    if (!reducedMotion && state.speed) state.seed = (tick * 0.37) % 17;

    gl.uniform1f(at.turn, state.turn);
    gl.uniform1f(at.fade, state.fade * state.fade * (3 - 2 * state.fade));
    gl.uniform1f(at.seed, state.seed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const moving = state.speed || goal || state.fade < 1 || Math.round(state.frame) !== target;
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
