// Skin: light sinks in and comes out redder, so it never falls straight into shadow.
// Creases over the joints, fine texture and the fingernails are all worked out per pixel
// from where that spot is on the hand at rest, so they stay sharp and bend with it.
import * as THREE from "three";

const DETAIL = /* glsl */ `
varying vec3 vRest;
uniform vec3 jointAt[JOINTS], jointAlong[JOINTS], nailTip[NAILS], nailAlong[NAILS], nailUp[NAILS];
uniform float jointR[JOINTS], nailR[NAILS];
float sq(float x) { return x * x; }
float grain(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float cloud(vec3 p) {
  vec3 c = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(grain(c), grain(c + vec3(1,0,0)), f.x), mix(grain(c + vec3(0,1,0)), grain(c + vec3(1,1,0)), f.x), f.y),
             mix(mix(grain(c + vec3(0,0,1)), grain(c + vec3(1,0,1)), f.x), mix(grain(c + vec3(0,1,1)), grain(c + vec3(1,1,1)), f.x), f.y), f.z);
}
// x: how much this is nail. y: 0 at the root, 1 at the tip. z: height of the plate and the fold round it
vec3 nailAt(vec3 p) {
  vec3 best = vec3(0.);
  for (int i = 0; i < NAILS; i++) {
    vec3 d = p - nailTip[i];
    float r = nailR[i];
    if (dot(d, d) > r * r * 14.) continue;
    vec3 side = normalize(cross(nailAlong[i], nailUp[i]));
    vec2 q = vec2(dot(d, side), dot(d, nailAlong[i]) + r * .62) / r;
    float up = dot(d, nailUp[i]) / r;
    vec2 a = abs(q) - vec2(.66, 1.12) + .5;
    float edge = length(max(a, 0.)) + min(max(a.x, a.y), 0.) - .5;
    float on = smoothstep(.05, -.03, edge) * smoothstep(.05, .3, up);
    float fold = exp(-sq((edge - .05) / .07)) * smoothstep(.0, .3, up);
    if (on > best.x || fold > best.z) best = vec3(on, clamp(q.y / 2.24 + .5, 0., 1.), fold);
  }
  return best;
}
float skinHeight(vec3 p) {
  float h = cloud(p * 46.) * .0022 + cloud(p * 105.) * .0011;
  for (int i = 0; i < JOINTS; i++) {
    vec3 d = p - jointAt[i];
    float r = jointR[i];
    if (dot(d, d) > r * r * 5.) continue;
    float along = dot(d, jointAlong[i]), top = smoothstep(-.1, .5, d.y / r), under = smoothstep(-.1, -.5, d.y / r);
    float wander = (cloud(p * 17. + float(i)) - .5) * .02;
    float ridges = .5 + .5 * cos((along + wander + abs(d.x) * .12) * 215.);
    h -= top * exp(-sq(along / (r * .52))) * (1. - ridges) * .0042;
    h -= under * exp(-sq((along + wander * .4) / .014)) * .008;
  }
  vec3 nail = nailAt(p);
  h = mix(h, .004 * sin(p.x * 420.) * .05, nail.x);
  h += nail.z * .007 * (1. - nail.x) - nail.z * .006 * nail.x;
  return h;
}
vec3 bumped(vec3 eye, vec3 n, float h, float side) {
  vec3 sx = dFdx(eye), sy = dFdy(eye), r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * side;
  vec3 lean = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - lean);
}`;

/** joints: { at, along, r }. nails: { tip, along, r, thumb }. All in the hand's own resting space. */
export function dressSkin({ joints, nails }) {
  const material = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.55, specularIntensity: 0.62, clearcoat: 0.12, clearcoatRoughness: 0.42,
    sheen: 0.18, sheenRoughness: 0.45, sheenColor: new THREE.Color("#ffab84"),
  });
  const up = nails.map(({ along, thumb }) => {
    const v = new THREE.Vector3(thumb ? -0.62 : 0, 1, 0);
    return v.addScaledVector(along, -v.dot(along)).normalize();
  });
  const uniforms = {
    jointAt: { value: joints.map((j) => j.at) }, jointAlong: { value: joints.map((j) => j.along) }, jointR: { value: joints.map((j) => j.r) },
    nailTip: { value: nails.map((n) => n.tip) }, nailAlong: { value: nails.map((n) => n.along) }, nailUp: { value: up }, nailR: { value: nails.map((n) => n.r) },
  };
  material.defines = { ...material.defines, JOINTS: joints.length, NAILS: nails.length };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRest;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRest = position;");
    const swap = (from, to) => {
      if (!shader.fragmentShader.includes(from)) console.warn("skin: three.js no longer has", from);
      shader.fragmentShader = shader.fragmentShader.replace(from, to);
    };
    swap("#include <common>", `#include <common>\n${DETAIL}`);
    swap("#include <color_fragment>", `#include <color_fragment>
      vec3 nail = nailAt(vRest);
      float blotch = cloud(vRest * 7.) * .6 + cloud(vRest * 19.) * .4;
      diffuseColor.rgb *= mix(vec3(.90, .84, .82), vec3(1.07, 1.05, 1.03), blotch);
      diffuseColor.rgb *= 1. + clamp(skinHeight(vRest) * 26., -.26, .05) * (1. - nail.x);
      vec3 plate = mix(vec3(.60, .33, .25), vec3(.66, .47, .37), smoothstep(.26, .12, nail.y));
      plate = mix(plate, vec3(.74, .62, .50), smoothstep(.87, .91, nail.y));
      diffuseColor.rgb = mix(diffuseColor.rgb, plate, nail.x * .82);
      diffuseColor.rgb *= 1. - nail.z * .20;`);
    swap("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor + (blotch - .5) * .16, .27, nail.x);`);
    swap("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
      normal = bumped(-vViewPosition, normal, skinHeight(vRest) * bumpAmount, faceDirection);`);
    // Light wraps round, red furthest
    const lit = "#include <lights_physical_pars_fragment>";
    // Only the colour of the skin: the shine on top of it still stops where the light does.
    const soft = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
      "reflectedLight.directDiffuse += irradiance * BRDF_Lambert",
      `vec3 sink = vec3( .28, .12, .07 );
      reflectedLight.directDiffuse += pow( saturate( ( dot( geometryNormal, directLight.direction ) + sink ) / ( 1. + sink ) ), vec3( 1.12 ) ) * directLight.color * BRDF_Lambert`);
    if (!soft.includes("sink")) console.warn("skin: the light in three.js has changed; skin will look flatter");
    swap(lit, soft);
    shader.fragmentShader = `uniform float bumpAmount;\n${shader.fragmentShader}`;
    shader.uniforms.bumpAmount = material.userData.bump;
  };
  material.userData.bump = { value: 1 }; // set to the hand's size, since heights are in its own units
  return material;
}
