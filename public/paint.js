// Small textures painted at load, so the live objects need no image files.
import * as THREE from "three";

export function painted(size, paint, { colour = true } = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  paint(canvas.getContext("2d"), size);
  const texture = new THREE.CanvasTexture(canvas);
  if (colour) texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Height of a fine woven cloth. */
export const cloth = () => painted(128, (x, size) => {
  const n = 16, cell = size / n;
  for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) {
    const over = (row + col) % 2, light = 125 + Math.random() * 60;
    const fade = over ? x.createLinearGradient(col * cell, 0, (col + 1) * cell, 0) : x.createLinearGradient(0, row * cell, 0, (row + 1) * cell);
    fade.addColorStop(0, "#444"); fade.addColorStop(0.5, `rgb(${light} ${light} ${light})`); fade.addColorStop(1, "#444");
    x.fillStyle = fade;
    x.fillRect(col * cell, row * cell, cell, cell);
  }
}, { colour: false });

/** Grooves, with the wider gaps between songs where the photographed record has them. */
export const grooves = (gaps) => painted(1024, (x, size) => {
  const c = size / 2;
  x.fillStyle = "#0b0a0a";
  x.fillRect(0, 0, size, size);
  for (let r = c * 0.36; r < c * 0.985; r += 1.6) {
    const v = 13 + Math.random() * 13;
    x.strokeStyle = `rgb(${v + 1},${v},${v})`;
    x.beginPath(); x.arc(c, c, r, 0, 7); x.stroke();
  }
  x.lineWidth = 2.6;
  x.strokeStyle = "#292524";
  for (const gap of gaps) { x.beginPath(); x.arc(c, c, c * gap, 0, 7); x.stroke(); }
});

// The same noise as in room.js, number for number, so a record keeps its swirls when it's lifted out of the photograph.
const fract = (v) => v - Math.floor(v), step01 = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
export function hash(x, y) {
  x = fract(x * 123.34); y = fract(y * 456.21);
  const d = x * (x + 45.32) + y * (y + 45.32);
  return fract((x + d) * (y + d));
}
export function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y);
  let f = x - i, g = y - j;
  f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g);
  const top = hash(i, j) * (1 - f) + hash(i + 1, j) * f, low = hash(i, j + 1) * (1 - f) + hash(i + 1, j + 1) * f;
  return top * (1 - g) + low * g;
}

/** A coloured pressing: grooves cut into swirled vinyl. look: { pressing, swirl, glow } of the place. Returns its colour, and what glows in it. */
export function pressed(colour, gaps, { pressing, swirl = [1, 1, 1], glow: lights } = {}) {
  // Everything here is in the screen's own values, not in amounts of light, because room.js works in them.
  const flat = new THREE.Color(colour).getRGB({}, THREE.SRGBColorSpace), size = 1024, c = size / 2, shades = [0, 0, 0];
  const fill = (paintDot) => (x) => {
    const image = x.createImageData(size, size), d = image.data;
    for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) {
      const along = 1 - ((row + 0.5) / size) * 2, near = ((col + 0.5) / size) * 2 - 1; // how a cylinder's lid is mapped: across, then towards us
      if (along * along + near * near > 1) continue;
      paintDot(along, near, shades);
      const k = (row * size + col) * 4;
      for (let i = 0; i < 3; i++) d[k + i] = Math.min(1, shades[i]) * 255;
      d[k + 3] = 255;
    }
    x.putImageData(image, 0, 0);
  };
  const map = painted(size, (x) => {
    fill((a, b, out) => {
      let t = 0;
      if (pressing === "swirl") {
        const flow = noise(a * 1.9 + 2.4 * noise(a * 2.3 + 3, b * 2.3 + 3), b * 1.9 + 2.4 * noise(a * 2.3 + 11, b * 2.3 + 11));
        t = step01(0.38, 0.68, flow);
      }
      [flat.r, flat.g, flat.b].forEach((v, k) => { out[k] = v * (1 + (swirl[k] - 1) * t); });
    })(x);
    for (let r = c * 0.36; r < c * 0.985; r += 2.2) {
      x.strokeStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.09})`;
      x.beginPath(); x.arc(c, c, r, 0, 7); x.stroke();
    }
    x.lineWidth = 2.6;
    x.strokeStyle = "rgba(255,255,255,.10)";
    for (const gap of gaps) { x.beginPath(); x.arc(c, c, c * gap, 0, 7); x.stroke(); }
  });
  if (pressing !== "stars" && pressing !== "neon") return { map, glow: null };
  const [glowA, glowB] = lights || [[0, 0, 0], [0, 0, 0]], bell = (v) => Math.exp(-v * v);
  const shine = painted(size, fill((up, across, out) => {
    const a = across, b = -up, r = Math.hypot(a, b); // this one lies on a circle, which is mapped across, then away from us
    if (pressing === "stars") {
      const i = Math.floor(a * 46), j = Math.floor(b * 46), far = Math.hypot(a * 46 - i - 0.5, b * 46 - j - 0.5);
      const star = hash(i, j) >= 0.9 ? (1 - step01(0.04, 0.20 + 0.22 * hash(i + 3, j + 3), far)) * (0.45 + 0.4 * hash(i + 8, j + 8)) : 0;
      const haze = 0.10 * step01(0.5, 0.8, noise(a * 2.4 + 1, b * 2.4 + 1));
      swirl.forEach((v, k) => { out[k] = v * (star + haze); });
      return;
    }
    const lit = 0.45 + 0.55 * (0.5 + 0.5 * Math.cos(Math.atan2(b, a))) ** 3;
    const line = bell((r - 0.955) / 0.011) + 0.30 * bell((r - 0.955) / 0.05), inner = bell((r - 0.62) / 0.008) + 0.25 * bell((r - 0.62) / 0.04);
    for (let k = 0; k < 3; k++) out[k] = (glowB[k] * line + glowA[k] * inner * 0.8) * lit * 0.62;
  }));
  return { map, glow: shine };
}

/** The bow-tie glint on vinyl. It stays put while the record turns beneath it. */
export const sheen = () => painted(512, (x, size) => {
  const c = size / 2;
  const cone = x.createConicGradient(-0.5, c, c);
  for (const [at, a] of [[0, 0], [0.08, 0.42], [0.17, 0.05], [0.25, 0], [0.36, 0.1], [0.44, 0], [0.54, 0], [0.61, 0.32], [0.69, 0.04], [0.8, 0], [0.9, 0.09], [1, 0]]) cone.addColorStop(at, `rgba(255,214,164,${a})`);
  x.fillStyle = cone;
  x.beginPath(); x.arc(c, c, c * 0.975, 0, 7); x.arc(c, c, c * 0.36, 0, 7, true); x.fill();
});

/** A soft round spot, as [red, green, blue], brightest in the middle. */
export const glow = (rgb, strength = 1) => painted(128, (x, size) => {
  const c = size / 2, fade = x.createRadialGradient(c, c, 0, c, c, c);
  // The same colour all the way out: fading to black would leave a dark ring.
  for (const [at, a] of [[0, 1], [0.12, 0.9], [0.3, 0.32], [0.6, 0.08], [1, 0]]) fade.addColorStop(at, `rgba(${rgb},${a * strength})`);
  x.fillStyle = fade;
  x.fillRect(0, 0, size, size);
});

/** A cover, cropped square, with the pressed ring of a record label. */
export const label = (source) => painted(512, (x, size) => {
  const w = source.naturalWidth || source.width, h = source.naturalHeight || source.height, s = Math.min(w, h);
  // The photograph's label shows the middle 94% of the cover.
  x.drawImage(source, (w - s) / 2 + s * 0.03, (h - s) / 2 + s * 0.03, s * 0.94, s * 0.94, 0, 0, size, size);
  x.strokeStyle = "rgba(0,0,0,.3)";
  x.lineWidth = 3;
  x.beginPath(); x.arc(size / 2, size / 2, size * 0.1675, 0, 7); x.stroke();
});
