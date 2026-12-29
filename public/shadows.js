// Shadows as a lamp of some size throws them: crisp where a thing touches, softer the further it is held above.
// First it looks for what stands between here and the light, then blurs by how far away that is.
import * as THREE from "three";

export const NEAR = 3, FAR = 26;
const SIZE = 1.5; // how wide the lamp is, in decimetres

/** To be called once, before anything is drawn. few: for phones. */
export function softShadows({ few = false } = {}) {
  const chunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  if (chunk.includes("fromLamp")) return;
  const start = "float getShadow( sampler2D shadowMap", inside = "if ( frustumTest ) {";
  if (!chunk.includes(start) || !chunk.includes(inside)) { console.warn("shadows: three.js has changed; they will be harder"); return; }
  const tools = /* glsl */`
  float fromLamp( float z ) { return ${(NEAR * FAR).toFixed(1)} / ( ${FAR.toFixed(1)} - z * ${(FAR - NEAR).toFixed(1)} ); }
  vec2 spiral( int i, float count, float turn ) { float r = sqrt( ( float( i ) + .5 ) / count ), a = float( i ) * 2.39996 + turn; return r * vec2( cos( a ), sin( a ) ); }
  float lampShadow( sampler2D map, vec3 at ) {
    float turn = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( .06711056, .00583715 ) ) ) ) * 6.2832;
    float here = fromLamp( at.z ), wide = 1.0926 * here, near = 0., found = 0.;
    float reach = ${SIZE.toFixed(2)} * .22 / wide;
    for ( int i = 0; i < ${few ? 7 : 12}; i ++ ) {
      float d = unpackRGBAToDepth( texture2D( map, at.xy + spiral( i, ${few ? "7." : "12."}, turn ) * reach ) );
      if ( d < at.z ) { near += fromLamp( d ); found += 1.; }
    }
    if ( found < .5 ) return 1.;
    near /= found;
    float soft = clamp( ${(SIZE / 2).toFixed(2)} * ( here - near ) / near, .012, .42 ) / wide, lit = 0.;
    for ( int i = 0; i < ${few ? 12 : 26}; i ++ ) lit += texture2DCompare( map, at.xy + spiral( i, ${few ? "12." : "26."}, turn ) * soft, at.z );
    return lit / ${few ? "12." : "26."};
  }
  `;
  THREE.ShaderChunk.shadowmap_pars_fragment = chunk.replace(start, tools + start)
    .replace(inside, `${inside}\n\t\t\treturn mix( 1.0, lampShadow( shadowMap, shadowCoord.xyz ), shadowIntensity );\n`);
}
