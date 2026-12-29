// Skin: a real material for the sculpted hand. Colour, relief and shine are pictures (made by scene/hand), so they stay
// steady as it moves. Light sinks in and comes out redder, so it never falls straight into shadow, and a thin edge
// with a lamp behind it glows.
import * as THREE from "three";

export function dressSkin({ small = false, sharp = 8 } = {}) {
  const loader = new THREE.TextureLoader(), size = small ? "-small" : "";
  const load = (name, colour) => loader.loadAsync(new URL(`./hand/${name}.webp`, import.meta.url).href).then((map) => {
    if (colour) map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = sharp;
    return map;
  });
  const material = new THREE.MeshPhysicalMaterial({
    shadowSide: THREE.FrontSide, roughness: 1, specularIntensity: 0.72, ior: 1.4, clearcoat: 0.10, clearcoatRoughness: 0.42,
    sheen: 0.12, sheenRoughness: 0.5, sheenColor: new THREE.Color("#ffab84"), normalScale: new THREE.Vector2(1, 1)
  });
  material.onBeforeCompile = (shader) => {
    const swap = (from, to) => {
      if (!shader.fragmentShader.includes(from)) console.warn("skin: three.js no longer has", from);
      shader.fragmentShader = shader.fragmentShader.replace(from, to);
    };
    // Only the colour of the skin: the shine on top of it still stops where the light does. Red travels furthest, and
    // is blurred most, so its shading follows the shape beneath the pores rather than the pores.
    const soft = THREE.ShaderChunk.lights_physical_pars_fragment.replace(
      "reflectedLight.directDiffuse += irradiance * BRDF_Lambert",
      `vec3 sink = vec3( .34, .13, .07 );
      vec3 faces = vec3( mix( dot( geometryNormal, directLight.direction ), dot( normalize( vNormal ), directLight.direction ), .62 ), dot( geometryNormal, directLight.direction ), dot( geometryNormal, directLight.direction ) );
      float through = pow( saturate( dot( - directLight.direction, geometryViewDir ) ), 3. ) * pow( 1. - saturate( dot( normalize( vNormal ), geometryViewDir ) ), 2. );
      reflectedLight.directDiffuse += ( pow( saturate( ( faces + sink ) / ( 1. + sink ) ), vec3( 1.12 ) ) + through * vec3( .5, .10, .04 ) ) * directLight.color * BRDF_Lambert`);
    if (!soft.includes("sink")) console.warn("skin: the light in three.js has changed; skin will look flatter");
    swap("#include <lights_physical_pars_fragment>", soft);
  };
  const ready = Promise.all([load(`skin${size}`, true), load(`relief${size}`), load("rough")]).then(([map, normalMap, roughnessMap]) => {
    Object.assign(material, { map, normalMap, roughnessMap });
    material.needsUpdate = true;
  });
  return { material, ready };
}
