// A mirror ball on a cable. It's let down from above, turns slowly, and every tile reflects the room it hangs in.
import * as THREE from "three";

const WHERE = { wide: { at: [0.885, 0.245], size: 0.078 }, tall: { at: [0.815, 0.272], size: 0.040 } };

const vertexShader = /* glsl */ `
varying vec3 vRest, vWorld;
void main() { vRest = position; vec4 w = modelMatrix * vec4(position, 1.); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const fragmentShader = /* glsl */ `
varying vec3 vRest, vWorld;
uniform sampler2D view;
uniform mat3 turned;
uniform vec3 accent;
uniform float time, knock, lit;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
const float ROWS = 25.;
void main() {
  vec3 n = normalize(vRest);
  float up = acos(clamp(n.y, -1., 1.)) / 3.14159265 * ROWS, row = floor(up), middle = (row + .5) / ROWS * 3.14159265;
  float count = max(3., floor(ROWS * 2. * sin(middle))), round = (atan(n.z, n.x) / 6.2831853 + .5) * count, column = floor(round);
  vec2 id = vec2(row, column), in_ = vec2(fract(round), fract(up)) - .5;
  // Each tile is a small flat mirror, and none was glued on quite straight
  float across = ((column + .5) / count - .5) * 6.2831853;
  vec3 flat_ = vec3(sin(middle) * cos(across), cos(middle), sin(middle) * sin(across));
  flat_ = normalize(flat_ + (vec3(hash(id), hash(id + 3.), hash(id + 7.)) - .5) * .085);
  vec3 normal = normalize(turned * flat_), eye = normalize(vWorld - cameraPosition), way = reflect(eye, normal);
  // What it sees: the room itself, mirrored, darker overhead
  vec2 at = vec2(.5 - way.x * .47, .50 - way.y * .46);
  vec3 seen = pow(textureLod(view, vec2(at.x, 1. - at.y), 2.2).rgb, vec3(1.25));
  vec3 color = seen * (.42 + .75 * hash(id + 13.)) * mix(.45, 1., smoothstep(.9, -.5, way.y)) * mix(.45, 1.1, lit);
  // The lamps aimed at it: a tile that catches one is far brighter than the rest
  vec3 lamps = vec3(0.);
  for (int i = 0; i < 5; i++) {
    float k = float(i);
    vec3 from = normalize(vec3(sin(k * 2.4 + .6) * .9, .55 + .35 * sin(k * 1.7), .75 + .3 * cos(k * 3.1)));
    vec3 hue = k < 1. ? vec3(1., .95, .86) : k < 2. ? accent : k < 3. ? vec3(1., .36, .30) : k < 4. ? vec3(.36, .58, 1.) : vec3(1., .42, .82);
    float near = max(dot(way, from), 0.);
    lamps += hue * (pow(near, 420.) * 5. + pow(near, 26.) * .34);
  }
  color += lamps * (.75 + .45 * knock);
  // Dark gaps between the tiles, softened to the size of a pixel
  vec2 soft = vec2(fwidth(up), fwidth(up)) * vec2(1.2, 1.1), gap = smoothstep(vec2(.5), vec2(.5) - max(vec2(.05), soft), abs(in_) + .045);
  float tile = gap.x * gap.y;
  color = mix(vec3(.016, .015, .018), color, tile);
  float rim = pow(1. - max(dot(-eye, normalize(turned * n)), 0.), 3.);
  color = mix(color, color * .45, rim);
  float grain = hash(floor(gl_FragCoord.xy / 1.25) * .137 + fract(time) * 9.) - .5;
  color += grain * .035;
  gl_FragColor = vec4(1. - exp(-color * 2.0), 1.);
}`;

export function createDisco({ stage, room, knock = () => 0 }) {
  const { camera, tween } = stage;
  const group = new THREE.Group(), ball = new THREE.Group();
  const uniforms = { view: { value: null }, turned: { value: new THREE.Matrix3() }, accent: { value: new THREE.Color("#ff9a5c") }, time: { value: 0 }, knock: { value: 0 }, lit: { value: 1 } };
  const globe = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader }));
  const metal = new THREE.MeshStandardMaterial({ color: "#8c8a88", metalness: 1, roughness: 0.28, envMapIntensity: 2.4 });
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 0.12, 32), metal), ring = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.018, 12, 28), metal);
  cap.position.y = 1.03; ring.position.y = 1.14;
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 40, 8), new THREE.MeshStandardMaterial({ color: "#26221f", roughness: 0.6 }));
  cable.position.y = 21.2;
  ball.add(globe);
  group.add(ball, cap, ring, cable);
  group.visible = false;
  const home = new THREE.Vector3(), rise = new THREE.Vector3(0, 1, 0), point = new THREE.Vector3(), other = new THREE.Vector3();
  let on = false, down = 0, stop = null, clock = Math.random() * 40, shown = null, scale = 1, move = 0;

  function dress(place) {
    uniforms.accent.value.set(place.accent);
    if (shown === place.id) return;
    shown = place.id;
    new THREE.TextureLoader().load(`room/${place.folder}wide-dark.webp`, (picture) => {
      if (shown !== place.id) return picture.dispose();
      picture.generateMipmaps = true; picture.minFilter = THREE.LinearMipmapLinearFilter;
      picture.wrapS = picture.wrapT = THREE.MirroredRepeatWrapping;
      uniforms.view.value?.dispose();
      uniforms.view.value = picture;
    });
  }
  /** Hangs it in the same part of the picture on every screen. */
  function setView({ layout }) {
    const { at: [x, y], size } = WHERE[layout] || WHERE.wide, height = stage.size[1];
    const spot = (px, py, out) => { // the point behind that part of the screen, about as far off as the lamp
      out.set(px * 2 - 1, 1 - py * 2, 0.5).unproject(camera).sub(camera.position).normalize();
      return out.multiplyScalar(camera.position.length() * 0.98).add(camera.position);
    };
    spot(x, y, home); spot(x, y + size, point);
    scale = home.distanceTo(point);
    rise.copy(spot(x, y - size, other)).sub(home).normalize();
    group.scale.setScalar(scale);
    if (height) settle();
  }
  function settle() {
    const sway = Math.sin(clock * 0.8) * 0.006;
    group.position.copy(home).addScaledVector(rise, (1 - down) * scale * 7);
    group.quaternion.setFromUnitVectors(point.set(0, 1, 0), rise);
    group.rotateZ(sway);
  }
  function step(dt) {
    clock += dt;
    ball.rotation.y = clock * 0.42;
    settle();
    group.updateMatrixWorld(true);
    uniforms.turned.value.setFromMatrix4(ball.matrixWorld).multiplyScalar(1 / scale);
    uniforms.time.value = clock; uniforms.knock.value = knock(); uniforms.lit.value = room.lampLevel;
    room.setBall([clock * 0.42, Math.min(1, Math.max(0, down * 1.6 - 0.6)) * (0.86 + 0.14 * knock())]);
  }
  return {
    dress, setView,
    get on() { return on; },
    async set(wanted, smooth = true) {
      if (wanted === on) return;
      on = wanted;
      const mine = ++move, from = down, to = on ? 1 : 0;
      if (on && !stop) { group.visible = true; stop = stage.act(group, step); }
      await tween(smooth ? 2.4 : 0.01, (t) => { if (mine === move) down = from + (to - from) * t; });
      if (mine !== move || on) return;
      stop?.(); stop = null;
      group.visible = false;
      room.setBall([0, 0]);
    }
  };
}
