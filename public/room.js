// Draws the listening room: photographs of a 3D scene, with the live album cover,
// turning record and moving tonearm composited in the photographs' own light.
import { LAMP_FOOT } from "./gear-math.js";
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
uniform vec2 lamp, wick, beam, ball; // lamp: where it stands. beam, ball: position or time, then strength
uniform vec2 pixels;
uniform float sill, time, knock, beams, pressing, scenery; // see SCENERY and PRESSING below
uniform sampler2D unlit, player; // the room with its lamp off; another player in the turntable's place
uniform vec4 spot; // the player: its middle, and how far it reaches
uniform vec4 playerBox, cones[4]; // cones: the middle and reach of each speaker that moves
uniform float rainy; // 1: rain falls outside. -1: it runs down a window we can't see, and its light plays on the wall
uniform float taken; // 1 while the cover is out of its sleeve
uniform float other, lampLevel, flame, dj, beat, lofi; // other: 1 when it isn't the turntable. beat: how many have gone by
uniform vec3 lampGlow;
uniform vec3 glowA, glowB, swirl;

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
float sq(float x) { return x * x; }
// What a turning mirror ball throws: small soft patches of light, each from one tile, drifting together
vec3 spots(vec2 q, float time) {
  vec3 sum = vec3(0.);
  for (int i = 0; i < 2; i++) {
    float n = float(i);
    vec2 at = q * (6.2 + n * 3.6) + vec2(time * (.34 + n * .24), n * 3.7 + sin(q.x * 1.4 + n) * .22), cell = floor(at);
    at -= cell + .5 + (vec2(hash(cell + n), hash(cell + 7. + n)) - .5) * .56;
    float lean = (hash(cell + 21.) - .5) * 1.2, size = .10 + hash(cell + 3.) * .10;
    at = mat2(cos(lean), -sin(lean), sin(lean), cos(lean)) * at * vec2(1., 1.45);
    float edge = length(max(abs(at) - size * .42, 0.)), hue = hash(cell + 11.);
    sum += exp(-sq(edge / (size * .52))) * (.25 + .75 * hash(cell + 17.)) * step(.16, hash(cell + 29.)) * (hue < .22 ? vec3(1., .62, .42) : hue < .42 ? vec3(.56, .74, 1.) : hue < .54 ? vec3(1., .58, .88) : vec3(1., .95, .84));
  }
  return sum;
}
// Flakes or drops, falling in layers. Returns how much light one throws here.
float falling(vec2 q, float size, float pace, float lean, float stretch) {
  q.x += q.y * lean;
  q.y -= time * pace;
  q /= vec2(size, size * stretch);
  vec2 cell = floor(q), at = fract(q) - .5;
  float seed = hash(cell);
  at.x += (hash(cell + 5.) - .5) * .7 + sin(time * (.6 + seed) + seed * 40.) * .12 / stretch;
  at.y += (hash(cell + 9.) - .5) * .4;
  return step(.52, seed) * (1. - smoothstep(.0, .10 + .10 * seed, length(at * vec2(1., stretch > 2. ? .42 : 1.) * (stretch > 2. ? vec2(5., 1.) : vec2(1.)))));
}
// Party lights cutting through the haze from above
vec3 shafts(vec2 q) {
  vec3 sum = vec3(0.);
  for (int i = 0; i < 5; i++) {
    float n = float(i);
    vec2 from = vec2((n + .5) / 5. * aspect, -.14), to = q - from;
    float swing = sin(time * (.32 + n * .07) + n * 2.1) * .62, angle = atan(to.x, to.y);
    float shaft = exp(-sq((angle - swing) / .052)) + .35 * exp(-sq((angle - swing) / .13));
    vec3 hue = .5 + .5 * cos(time * .21 + n * 1.9 + vec3(0., 2.1, 4.2));
    sum += mix(hue, mix(glowA, glowB, mod(n, 2.)), .65) * shaft * exp(-length(to) * 1.25);
  }
  return sum;
}
// A DJ's rig: heads on a truss that swing together on the beat and change colour every four
vec3 djHue(float n) { float bar = floor(beat / 4.); vec3 h = .5 + .5 * cos((bar * 1.7 + n * 2.1) + vec3(0., 2.1, 4.2)); return mix(vec3(dot(h, vec3(.36, .44, .20))), h, .72) * vec3(1.06, .92, 1.04); }
float eased() { return floor(beat) + smoothstep(0., .70, fract(beat)); }
// Smoke, thin and uneven: without it a beam couldn't be seen at all
float smoke(vec2 q) { float a = noise(q * vec2(2.6, 1.9) + vec2(time * .07, -time * .04)), b = noise(q * vec2(7., 4.4) - vec2(time * .10, time * .06) + 5.); return .16 + 1.35 * sq(a * .68 + b * .32); }
vec3 rig(vec2 q) {
  vec3 sum = vec3(0.);
  float ease = eased(), thick = smoke(q);
  for (int i = 0; i < 6; i++) {
    float n = float(i), side = mod(n, 2.) * 2. - 1.;
    vec2 from = vec2((n + .5) / 6. * aspect, -.10), to = q - from;
    float swing = sin(ease * .785 + n * .9) * .58 * side, away = atan(to.x, to.y) - swing, span = length(to);
    float narrow = .034 + .018 * sin(ease * .39 + n);
    float shaft = .62 * exp(-sq(away / narrow)) + .30 * exp(-sq(away / (narrow * 2.6)));
    sum += djHue(mod(n, 3.)) * shaft * thick * exp(-span * 1.5) / (.42 + span) * (.7 + .3 * hash(vec2(n, floor(beat / 2.))));
  }
  return sum;
}
// Where those beams land on the desk: soft at the edge, and broken up by the patterned glass in the lamp
vec3 pools(vec2 q) {
  vec3 sum = vec3(0.);
  float ease = eased();
  for (int i = 0; i < 4; i++) {
    float n = float(i), turn = ease * .35 + n;
    vec2 to = (q - vec2(aspect * (.5 + .46 * sin(ease * .52 + n * 1.7)), .84 + .10 * cos(ease * .37 + n * 2.3))) * vec2(.72, 1.75);
    vec2 way = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * to;
    sum += djHue(mod(n, 3.)) * exp(-dot(to, to) * 62.) * (.45 + .85 * smoothstep(.30, .66, noise(way * 26. + n * 9.)));
  }
  return sum;
}
// Two heads that stay on the player: one from each side, crossing over it on the beat
vec3 aimed(vec2 q, vec2 middle, vec2 reach) {
  vec3 sum = vec3(0.);
  float ease = eased();
  for (int i = 0; i < 2; i++) {
    float n = float(i), side = n * 2. - 1.;
    vec2 at = middle + reach * vec2(side * .34 + .34 * sin(ease * .785 + n * 2.4), .10 * cos(ease * .52 + n)), to = (q - at) / (reach * vec2(.86, 1.10));
    sum += djHue(n) * exp(-dot(to, to) * 1.35);
  }
  return sum;
}
vec3 art(vec2 uv) { return mix(texture(coverA, uv).rgb, texture(coverB, uv).rgb, fade); }

void main() {
  vec2 p = view.xy + screen * view.zw;
  float wall = 1. - smoothstep(horizon - .04, horizon + .02, p.y);
  vec2 sleeve = plane(toSleeve, p), lampward = (p - lamp) * vec2(aspect, 1.);
  // The view itself: behind the sleeve and the lamp, above the table
  float far = wall * (1. - inside((sleeve + .012) / 1.024)) * smoothstep(.105, .125, length(lampward * vec2(1., .72)));
  far *= 1. - smoothstep(horizon - sill - .012, horizon - sill, p.y) * step(.001, sill); // a window ledge
  vec2 seen = p;
  if (scenery > 3.5 && scenery < 4.5 && far > 0.) { // the sea: slow swells, larger as they near
    float near = clamp((p.y - horizon * .52) / (horizon * .48), 0., 1.);
    seen += far * near * vec2(noise(vec2(p.x * 14. + time * .22, p.y * 90. - time * 1.1)) - .5, noise(vec2(p.x * 9. - time * .16, p.y * 60. - time * .8)) - .5) * vec2(.010, .0075);
  }
  vec3 pressed = texture(dark, seen).rgb;
  vec3 lit = max(texture(light, p).rgb - texture(dark, p).rgb, 0.);

  float spin = 1. - other; // nothing turns on the other players
  // With the record lifted off, the bare platter shows
  vec2 o = (p - bareBox.xy) / bareBox.zw;
  float off = lifted * within(o, .03) * spin;
  vec3 scene = off > 0. ? mix(pressed, texture(bare, clamp(o, 0., 1.)).rgb, off) : pressed;

  // Tonearm frame, feathered at its border
  vec2 b = (p - armBox.xy) / armBox.zw;
  float inArm = 0., armHere = 0.;
  if (other < .5 && b.x > 0. && b.y > 0. && b.x < 1. && b.y < 1.) {
    inArm = within(b, .03);
    vec3 withArm = texture(arm, b).rgb;
    armHere = smoothstep(.02, .07, length(withArm - pressed)) * inArm;
    scene = mix(scene, withArm, mix(inArm, armHere, off));
  }

  // Another player, in a picture of its own that covers where the turntable was
  float inPlayer = 0., solid = 0.; // solid: the thing itself, not the view beside it
  if (other > .5) {
    vec2 at = p;
    for (int i = 0; i < 4; i++) {
      if (cones[i].z <= 0.) continue;
      vec2 d = (p - cones[i].xy) / cones[i].zw;
      at -= (p - cones[i].xy) * .050 * knock * smoothstep(1., .25, length(d));
    }
    at = (at - playerBox.xy) / playerBox.zw;
    inPlayer = within(at, .035);
    if (inPlayer > 0.) {
      vec3 there = texture(player, clamp(at, 0., 1.)).rgb;
      for (int i = 0; i < 12; i++) { // spots that happen to match the view are filled in from around them
        float turn1 = float(i) * 2.4;
        vec2 d = vec2(cos(turn1), sin(turn1) * 1.6) * .0034 * sqrt(float(i)) * 1.5;
        solid += smoothstep(.03, .10, length(texture(player, clamp(at + d, 0., 1.)).rgb - texture(dark, p + d * playerBox.zw).rgb));
      }
      solid = smoothstep(1.5, 5., solid) * inPlayer;
      if (solid < 1.) { // a wide flat top the colour of the view: it has the player on both sides of it
        vec2 sides = vec2(0.);
        for (int i = 1; i <= 9; i++) for (int j = 0; j < 2; j++) {
          vec2 d = vec2(float(i) * .052 * (float(j) * 2. - 1.), 0.);
          if (within(at + d, .035) > 0.) sides[j] = max(sides[j], smoothstep(.05, .14, length(texture(player, at + d).rgb - texture(dark, p + d * playerBox.zw).rgb)));
        }
        solid = max(solid, sides.x * sides.y * inPlayer);
      }
      scene = mix(scene, there, inPlayer);
    }
  }

  // Record: the reflections stay still while the pressing's small flaws travel through them
  vec2 q = plane(toRecord, p) * 2. - 1.;
  float r = length(q), edge = fwidth(r);
  float s = sin(turn), c = cos(turn);
  vec2 spun = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  if (other < .5 && r < .985 && r > labelRadius) {
    vec2 dir = spun / r;
    float warp = noise(dir * 1.7 + 4.) * .6 + noise(dir * 5. + r * 2.) * .4 - .5;
    float cell = hash(floor(spun * 170.));
    float dust = step(.9994, cell) * smoothstep(.985, .9, r);
    scene *= 1. + (warp * .42 + dust * 1.6) * (1. - armHere) * (1. - off);
    // The pressing: swirled colour, a night sky, or rings of light
    float bare1 = (1. - armHere) * (1. - off), rim = smoothstep(.985, .965, r) * smoothstep(labelRadius, labelRadius + .02, r);
    if (pressing > .5 && pressing < 1.5) {
      float flow = noise(spun * 1.9 + 2.4 * vec2(noise(spun * 2.3 + 3.), noise(spun * 2.3 + 11.)));
      scene *= mix(vec3(1.), swirl, smoothstep(.38, .68, flow) * rim * bare1);
    } else if (pressing > 1.5 && pressing < 2.5) {
      vec2 cell = floor(spun * 46.), at = fract(spun * 46.) - .5;
      float star = step(.90, hash(cell)) * (1. - smoothstep(.04, .20 + .22 * hash(cell + 3.), length(at)));
      scene += swirl * star * rim * bare1 * (.45 + .4 * hash(cell + 8.));
      scene += swirl * .10 * smoothstep(.5, .8, noise(spun * 2.4 + 1.)) * rim * bare1;
    } else if (pressing > 2.5) {
      float turnlight = .45 + .55 * pow(.5 + .5 * cos(atan(spun.y, spun.x)), 3.);
      float line = exp(-sq((r - .955) / .011)) + .30 * exp(-sq((r - .955) / .05));
      float inner = exp(-sq((r - .62) / .008)) + .25 * exp(-sq((r - .62) / .04));
      scene += (glowB * line + glowA * inner * .8) * turnlight * (.62 + .75 * knock) * bare1;
    }
  }

  // What the light falls on: the cover, the label, or their colour bouncing around the room
  vec3 bounce = mix(textureLod(coverA, vec2(.5), 9.).rgb, textureLod(coverB, vec2(.5), 9.).rgb, fade);
  vec3 ink = bounce;
  vec3 board = vec3(.42, .27, .15) * (.90 + .16 * noise(sleeve * vec2(5., 160.)) + .06 * noise(sleeve * 9.));
  ink = mix(ink, mix(art(clamp(sleeve, 0., 1.)), board, taken), inside(sleeve));
  vec2 lab = spun / labelRadius;
  float onLabel = (1. - smoothstep(labelRadius - edge, labelRadius + edge, r)) * spin;
  if (other < .5 && r < labelRadius + .05) {
    vec3 printed = art(lab * .47 + .5);
    float l = r / labelRadius;
    printed *= 1. - .35 * smoothstep(.016, .0, abs(l - .335));
    ink = mix(ink, printed, onLabel);
  }
  float onRecord = (1. - smoothstep(.99, 1.01, r)) * spin;
  lit *= 1. - inPlayer * (1. - inside(sleeve));
  scene += lit * ink * (1. - armHere * onLabel) * (1. - off * onRecord);

  // Handwriting on the liner notes
  if (hasPaper > .5) {
    vec2 sheet = plane(toPaper, p);
    float on = inside(sheet);
    if (on > 0.) scene *= mix(vec3(1.), texture(paper, sheet).rgb, on);
  }

  // The lamp: how much it adds is the difference between two photographs. A flame is never quite still.
  float shiver = flame * (noise(vec2(time * 5.3, 1.)) * .6 + noise(vec2(time * 13., 7.)) * .4 - .5);
  float level = lampLevel * (1. + shiver * .34);
  float soft = inPlayer * smoothstep(.10, .22, length(lampward)) * 5.;
  // How bright comes from the photographs as they are, which colour from blurred ones: a compressed photograph's
  // colours come in blocks, and dividing one by another would show them.
  const vec3 grey = vec3(.30, .59, .11);
  float dimmer = (dot(textureLod(unlit, p, soft).rgb, grey) + .010) / (dot(textureLod(dark, p, soft).rgb, grey) + .010);
  vec3 cool = (textureLod(unlit, p, 5.).rgb + .020) / (textureLod(dark, p, 5.).rgb + .020);
  vec3 without = clamp(dimmer * cool / max(dot(cool, grey), .05), 0., 1.25);
  scene *= max(mix(without, vec3(1.), level), 0.);
  float near = length(lampward), burns = length((p - wick) * vec2(aspect, 1.));
  scene += lampGlow * level * (.060 * exp(-near * 10.) + .030 * exp(-near * 3.2) + flame * (.20 * exp(-burns * 46.) + .10 * exp(-burns * 15.))) * (1. - dim);

  // A flame or a bulb is as bright as ever when the rest goes dim
  float alight = smoothstep(.62, .95, dot(scene, grey)) * smoothstep(.16, .06, near) * lampLevel;

  // Passing moods: the lamp falters, a car goes by, someone sets a mirror ball turning
  scene *= 1. - dim * (.36 + .5 / (1. + dot(lampward, lampward) * 6.)) * vec3(.9, 1., 1.12);
  if (beam.y > 0.) scene *= 1. + beam.y * panes((p - vec2(beam.x, horizon - .5)) / vec2(.62 / aspect, .44)) * mix(.12, 1., wall) * vec3(1., .9, .72);
  if (ball.y > 0.) {
    vec3 thrown = spots(p * vec2(aspect, 1.), ball.x) * mix(.75, 1., wall);
    scene *= 1. - ball.y * .42 * (1. - dj * .85) * (1. - alight);
    scene += (scene * 1.9 + .022) * thrown * ball.y * max(1. - scene, 0.);
  }

  // What the weather and the city are doing
  vec2 flat2 = p * vec2(aspect, 1.);
  if (far > 0.) {
    if (scenery > .5 && scenery < 1.5) {
      float snow = falling(flat2, .030, .045, .10, 1.) * .34 + falling(flat2 + 3.1, .055, .075, -.08, 1.) * .30 + falling(flat2 + 7.7, .11, .12, .16, 1.) * .15;
      scene += snow * far * vec3(.80, .88, 1.);
    } else if (scenery > 1.5 && scenery < 2.5) {
      float rain = falling(flat2, .012, .95, .10, 9.) * .16 + falling(flat2 + 4.3, .020, 1.35, .10, 9.) * .13;
      scene += rain * far * (.35 + scene * 2.2);
      float sign = smoothstep(.45, .85, max(scene.r, max(scene.g, scene.b)));
      scene *= 1. + far * sign * (.34 * knock - .10 + .16 * (noise(vec2(time * 9., p.x * 5.)) - .5) * smoothstep(.55, .75, noise(p * vec2(13., 8.) + floor(time * .7) * 7.3)));
    } else if (scenery > 2.5 && scenery < 3.5) {
      float lit = smoothstep(.30, .62, dot(scene, vec3(.4, .4, .2)));
      scene *= 1. + far * lit * (.40 * (noise(p * vec2(31., 20.) + vec2(time * .31, -time * .23)) - .5) + .10 * knock);
    } else if (scenery > 3.5 && scenery < 4.5) {
      scene *= 1. + far * .10 * (noise(vec2(p.x * 40., p.y * 160. - time * 1.4)) - .5) * smoothstep(horizon * .52, horizon * .7, p.y);
    } else if (scenery > 4.5) {
      scene *= 1. + far * smoothstep(.62, .95, scene.r) * (.10 * sin(time * 1.3 + p.x * 9.) + .12 * knock);
    }
  }
  // Mood lights, knocking on the beat: one from each side, over everything
  float fromLeft = exp(-dot(flat2 - vec2(-.05, .42), flat2 - vec2(-.05, .42)) * 1.5), fromRight = exp(-dot(flat2 - vec2(aspect + .05, .42), flat2 - vec2(aspect + .05, .42)) * 1.5);
  scene += (scene * 1.25 + .016) * (glowA * fromLeft + glowB * fromRight) * knock;
  if (rainy > 0. && far > 0.) {
    float rain = falling(flat2, .010, .95, .08, 9.) * .15 + falling(flat2 + 4.3, .017, 1.30, .09, 9.) * .13 + falling(flat2 + 9.1, .034, 1.75, .10, 8.) * .10;
    scene = mix(scene, vec3(dot(scene, vec3(.3, .5, .2))) * vec3(.86, .93, 1.04), .30 * far * rainy) * (1. - .20 * far * rainy);
    scene += rain * far * rainy * (.16 + scene * .75);
  } else if (rainy < 0. && wall > 0.) {
    float runs = 0.;
    for (int i = 0; i < 2; i++) {
      float n = float(i), lane = 26. + n * 17., column = floor(flat2.x * lane), wander = noise(vec2(column * 3.1, flat2.y * 6. - time * .22));
      float x1 = abs(fract(flat2.x * lane + (wander - .5) * .7) - .5), y1 = fract(flat2.y * .7 - time * (.05 + .07 * hash(vec2(column, n))) + hash(vec2(column, n + 5.)));
      runs += smoothstep(.34, .05, x1) * smoothstep(.0, .75, y1) * smoothstep(1., .9, y1) * step(.42, hash(vec2(column, n + 2.)));
    }
    scene *= 1. - wall * -rainy * (.055 + .085 * runs) * vec3(1., .96, .88);
  }
  if (dj > 0.) {
    float hit = .62 + .38 * knock;
    scene *= mix(vec3(1.), mix(vec3(.60, .60, .67), vec3(.48, .48, .56), wall), dj * (1. - alight)); // the house lights go down, or no beam would show
    vec3 onPlayer = aimed(flat2, spot.xy * vec2(aspect, 1.), spot.zw * vec2(aspect, 1.));
    vec3 thrown = rig(flat2) * mix(.22, 1.45, wall) + (scene * 2.6 + .006) * pools(flat2) * (1. - wall)
      + (scene * mix(1.5, 2.7, inPlayer) + mix(.012, .030, inPlayer)) * onPlayer * (1. - far * (1. - solid) * .95);
    scene += thrown * dj * hit * max(1. - scene, 0.); // light on light nears white slowly, as film does
    if (other < .5 && r > labelRadius && r < .985) { // the grooves throw each light back as a pair of streaks through the middle
      float ease = eased(), round = atan(q.y, q.x), cut = .72 + .28 * noise(vec2(r * 150., 3.)), rim2 = smoothstep(.985, .95, r) * smoothstep(labelRadius, labelRadius + .04, r);
      for (int i = 0; i < 2; i++) {
        float n = float(i), turned = abs(cos(round - mix(2.45, .70, n) - .42 * sin(ease * .785 + n * 2.4)));
        scene += djHue(n) * (.40 * pow(turned, 70.) + .15 * pow(turned, 14.)) * cut * rim2 * dj * hit * (1. - armHere) * (1. - off);
      }
    }
  }
  if (beams > 0.) scene += shafts(flat2) * beams * mix(.05, 1., wall) * (.10 + .20 * knock) * (1. - scene * .6);

  if (lofi > 0.) { // late, warm and unhurried: a haze over the lamp, the darks lifted, the colours faded a little
    vec3 haze = textureLod(dark, p, 5.).rgb * (.35 + .65 * lampLevel);
    vec3 soft2 = mix(scene * .80, vec3(dot(scene, grey)) * .80, .22) + haze * .20;
    soft2 = soft2 * vec3(1.05, .94, .84) + vec3(.022, .013, .020);
    scene = mix(scene, soft2 * (1. + .035 * sin(time * .7)), lofi);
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

const SCENERY = { still: 0, snow: 1, rain: 2, city: 3, sea: 4, bulbs: 5 };
const PRESSING = { plain: 0, swirl: 1, stars: 2, neon: 3 };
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

export async function createRoom(canvas, { onView, reducedMotion = false, place, player = "turntable" } = {}) {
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
  const at = Object.fromEntries(["toSleeve", "toRecord", "toPaper", "view", "armBox", "fade", "turn", "labelRadius", "seed", "pixels", "hasPaper", "bareBox", "lifted", "dim", "aspect", "horizon", "wick", "lamp", "beam", "ball", "sill", "time", "knock", "beams", "pressing", "scenery", "glowA", "glowB", "swirl", "playerBox", "spot", "cones", "other", "lampLevel", "flame", "dj", "beat", "lofi", "lampGlow", "rainy", "taken"].map((n) => [n, uniform(n)]));

  const sharp = gl.getExtension("EXT_texture_filter_anisotropic");
  const units = ["dark", "light", "arm", "coverA", "coverB", "paper", "bare", "unlit", "player"];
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
    layout: null, geometry: null, place, shown: "", began: performance.now(), knock: 0, frames: [], frame: 0, shownFrame: -1, decoding: false,
    lampGain: 1, playing: false, loaded: false, progress: 0, speed: 0, turn: 0.6, fade: 1, seed: 1, last: 0, running: false,
    held: false, lifted: 0, taken: 0, party: 0, beams: 0, beat: 0, dj: 0, lofi: 0, lofiTo: 0, clock: 0, lamp1: 1, weather: true, rain: false, player, marks: null, settled: [], ball: [0, 0], light: { dim: 0, beam: [0, 0], ball: [0, 0] }
  };
  const blank = plainSleeve();
  upload("coverA", blank, true);
  upload("coverB", blank, true);
  let front = blank;
  let coverRequest = 0;

  /* ---------- Photographs ---------- */

  function dress({ scenery = "still", pressing = "plain", swirl = [1, 1, 1], glow = [[0, 0, 0], [0, 0, 0]], beams = 0, sill = {}, lamp = {} }) {
    state.alive = (state.weather && scenery !== "still") || beams > 0 || Boolean(lamp.flame);
    gl.uniform1f(at.scenery, reducedMotion || !state.weather ? 0 : SCENERY[scenery]);
    // Indoors the rain is only light on the wall; a snowy or already rainy view keeps its own weather
    const wet = state.rain && !reducedMotion && scenery !== "rain" ? (["sea", "city", "snow"].includes(scenery) ? 1 : -1) : 0;
    if (wet) state.alive = true;
    if (wet > 0 && scenery === "snow") gl.uniform1f(at.scenery, 0);
    gl.uniform1f(at.rainy, wet);
    gl.uniform1f(at.flame, lamp.flame && !reducedMotion ? 1 : 0);
    if (lamp.flame && state.geometry) { // its own light comes from the flame, not the middle of the glass
      const { at: foot, s } = LAMP_FOOT[state.layout], [x, y, z] = lamp.touch;
      gl.uniform2fv(at.wick, project(state.geometry, [foot[0] + x * s, foot[1] + y * s, foot[2] + (z + 0.012) * s]));
    }
    gl.uniform3fv(at.lampGlow, lamp.glow || [1, 0.55, 0.22]);
    state.lampGain = lamp.gain || 1; // above 1 the lamp gives more light than it did in the photograph
    gl.uniform1f(at.pressing, PRESSING[pressing]);
    gl.uniform1f(at.sill, sill[state.layout] || 0);
    gl.uniform3fv(at.swirl, swirl);
    gl.uniform3fv(at.glowA, glow[0]);
    gl.uniform3fv(at.glowB, glow[1]);
    state.beams = beams;
  }

  /** Another place or player. If its pictures can't be had, everything stays as it was. */
  async function change(next) {
    const before = { place: state.place, player: state.player }, { shown } = state;
    Object.assign(state, next);
    if (!state.layout) return;
    try { await useLayout(state.layout); } catch (error) {
      Object.assign(state, before, { shown });
      throw error;
    }
  }

  async function useLayout(name) {
    const { place, player } = state, wanted = `${place.folder}${name} ${player}`;
    if (state.shown === wanted) return;
    state.shown = wanted;
    state.layout = name;
    const geometry = await (await fetch(`room/${name}.json`)).json(); // the same table everywhere
    const { swing, drop, track } = geometry.arm;
    const total = swing + drop + track;
    const file = (part) => `room/${place.folder}${name}-${part}.webp`;
    const other = player !== "turntable";
    const [dark, light, first, bare, unlit, gear, marks] = await Promise.all([
      ...["dark", "light", "arm-00", "bare", "unlit"].map((part) => loadImage(file(part))),
      other ? loadImage(file(player)) : null, other ? fetch(`room/${name}-${player}.json`).then((r) => r.json()) : null
    ]);
    if (state.shown !== wanted) return;
    dress(place);
    state.geometry = geometry;
    upload("dark", dark, true);
    upload("light", light, true);
    upload("arm", first);
    upload("bare", bare);
    upload("unlit", unlit, true);
    state.marks = marks;
    gl.uniform1f(at.other, other ? 1 : 0);
    if (other) {
      upload("player", gear);
      const [pw, ph] = geometry.size, [px, py, w, h] = marks.box;
      gl.uniform4f(at.playerBox, px / pw, py / ph, w / pw, h / ph);
      const moving = new Float32Array(16);
      marks.cones.forEach(([middle, right, top], i) => moving.set([...middle, right[0] - middle[0], middle[1] - top[1]], i * 4));
      gl.uniform4fv(at.cones, moving);
    }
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
    // Where a light has to be aimed to land on the player
    const [[, recordTop], , [recordRight, recordBottom], [recordLeft]] = geometry.record, across = recordRight - recordLeft, deep = recordBottom - recordTop;
    if (marks) gl.uniform4f(at.spot, (marks.box[0] + marks.box[2] / 2) / geometry.size[0], (marks.box[1] + marks.box[3] * 0.52) / geometry.size[1], marks.box[2] / geometry.size[0] * 0.36, marks.box[3] / geometry.size[1] * 0.42);
    else gl.uniform4f(at.spot, (recordLeft + recordRight) / 2 + across * 0.2, (recordTop + recordBottom) / 2 + deep * 0.35, across * 0.75, deep * 0.95);
    if (geometry.paper) gl.uniformMatrix3fv(at.toPaper, true, homography(geometry.paper));
    state.loaded = true;
    resize();
    // The rest of the arm's travel arrives in the background; frames are decoded as they are needed.
    for (let i = 0; i < total; i++) {
      fetch(file(`arm-${String(i).padStart(2, "0")}`)).then((r) => (r.ok ? r.blob() : null)).then((blob) => {
        if (blob && state.shown === wanted) { state.frames[i] = blob; wake(); }
      }).catch(() => {});
    }
  }

  async function showArmFrame(index) {
    if (state.decoding || index === state.shownFrame || !state.frames[index]) return;
    state.decoding = true;
    const { shown } = state;
    try {
      const bitmap = await createImageBitmap(state.frames[index]);
      if (shown === state.shown) { upload("arm", bitmap); state.shownFrame = index; }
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
    onView?.({ layout: state.layout, toScreen, geometry: state.geometry, view, lamp: state.lamp, marks: state.marks, horizon: toScreen([0, state.horizon]) });
    wake();
  }

  function draw(now) {
    state.running = false;
    if (!state.loaded) return;
    const dt = Math.min(0.1, (now - state.last) / 1000 || 0);
    state.last = now;

    // A heavy platter takes a moment to reach speed, and to stop
    const goal = state.playing && !state.held && !reducedMotion ? REVOLUTION * (1 - 0.3 * state.lofi) : 0;
    state.lofi += (state.lofiTo - state.lofi) * (1 - Math.exp(-dt / 0.8));
    if (Math.abs(state.lofiTo - state.lofi) < 0.004) state.lofi = state.lofiTo;
    state.clock = (state.clock + dt * (1 - 0.5 * state.lofi)) % 3600;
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
    gl.uniform1f(at.taken, state.taken);
    gl.uniform1f(at.time, state.clock);
    gl.uniform1f(at.lofi, state.lofi);
    gl.uniform1f(at.knock, state.knock);
    gl.uniform1f(at.beams, reducedMotion ? 0 : state.beams * state.party);
    gl.uniform1f(at.beat, state.beat % 4096);
    gl.uniform1f(at.dj, reducedMotion ? 0 : state.dj);
    gl.uniform1f(at.lampLevel, state.lamp1 * state.lampGain);
    gl.uniform1f(at.dim, state.light.dim);
    gl.uniform2fv(at.beam, state.light.beam);
    gl.uniform2fv(at.ball, state.light.ball[1] > state.ball[1] ? state.light.ball : state.ball);
    gl.uniform1f(at.fade, state.fade * state.fade * (3 - 2 * state.fade));
    gl.uniform1f(at.seed, state.seed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const moving = state.speed || goal || state.fade < 1 || Math.round(state.frame) !== target || state.settled.length || state.lofi !== state.lofiTo;
    if (moving) wake();
    else if (state.alive && !reducedMotion && !document.hidden) setTimeout(wake, 24); // the view goes on moving, more gently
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
    /** The cover is out of its sleeve, in someone's hand. */
    setTaken(taken) { state.taken = taken; wake(); },
    /** The disco's mirror ball: [how far it has turned, strength]. */
    setBall(ball) { state.ball = ball; wake(); },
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
    /** What the music comes from: "turntable", "radio", "laptop" or "stereo". */
    async setPlayer(player) { if (player !== state.player) await change({ player }); },
    /** 0 is off, 1 is fully on. */
    setLamp(level) { state.lamp1 = level; wake(); },
    get lampLevel() { return state.lamp1; },
    setRain(on) { state.rain = on; if (state.loaded) dress(state.place); wake(); },
    setWeather(on) { state.weather = on; if (state.loaded) dress(state.place); wake(); },
    /** Somewhere else: see places.js. Resolves once its photographs are up. */
    async setPlace(place) {
      if (place === state.place) return;
      await change({ place });
    },
    /** knock: 0 to 1, how hard the beat is landing right now. party: 0 to 1, whether the beams are on.
        dj: 0 to 1, how much of a light show. beat: how many have gone by, with fractions. */
    setBeat(knock, party, dj = 0, beat = 0) {
      if (Math.abs(knock - state.knock) < 0.004 && party === state.party && dj === state.dj && !dj) return;
      Object.assign(state, { knock, party, dj, beat });
      wake();
    },
    /** Warm, soft and slow, or as it was. */
    setLofi(on) { state.lofiTo = on ? 1 : 0; state.last = performance.now(); wake(); },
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
