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

export const knit = () => painted(256, (x, size) => {
  x.fillStyle = "#555";
  x.fillRect(0, 0, size, size);
  x.lineCap = "round";
  x.lineWidth = 6;
  x.strokeStyle = "#d8d8d8";
  for (let i = 0; i < 16; i++) for (let j = -1; j < 17; j++) {
    const cx = i * 16 + 8, cy = j * 16;
    x.beginPath(); x.moveTo(cx - 6, cy); x.lineTo(cx, cy + 10); x.lineTo(cx + 6, cy); x.stroke();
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
