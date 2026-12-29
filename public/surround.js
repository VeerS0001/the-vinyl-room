// The light of the room itself. Everything live is lit, and reflects, what is really around it: the photograph of the
// place is wrapped round the table, with its lamps as bright as lamps, and blurred by how rough each surface is.
import * as THREE from "three";

const WIDE = 384, TALL = 192, MEAN = 0.2;

/** Linear light from a picture's pixels: what is nearly white in a photograph was far brighter in the room. */
export function brighten(value) {
  const v = value / 255, level = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4, over = Math.max(0, Math.min(1, (level - 0.7) / 0.3));
  return level * (1 + 7 * over * over);
}

function wrap(image, overhead) {
  const canvas = document.createElement("canvas"), x = canvas.getContext("2d", { willReadFrequently: true });
  canvas.width = WIDE; canvas.height = TALL;
  const { width: w, height: h } = image, half = WIDE / 2, top = TALL * 0.20, tall = TALL * 0.55;
  const draw = (left, sw = 1) => {
    x.save();
    x.translate(left, 0); x.scale(sw, 1);
    x.drawImage(image, 0, 0, w, h * 0.06, 0, 0, half + 1, top + 1); // the ceiling and the table's edge carry on from the picture
    x.drawImage(image, 0, h * 0.94, w, h * 0.06, 0, top + tall - 1, half + 1, TALL - top - tall + 1);
    x.drawImage(image, 0, 0, w, h, 0, top, half + 1, tall);
    x.restore();
  };
  draw(0); // behind the table
  draw(WIDE, -1); // and in front of it, where we stand: its reflection, in shadow
  x.fillStyle = "rgba(8, 5, 4, .52)"; x.fillRect(half, 0, half, TALL);
  const glow = x.createLinearGradient(0, 0, 0, TALL * 0.22); // the lamp overhead that lit the photograph
  glow.addColorStop(0, overhead); glow.addColorStop(1, "rgba(0,0,0,0)");
  x.globalAlpha = 0.85; x.fillStyle = glow; x.fillRect(0, 0, WIDE, TALL * 0.22);
  return x.getImageData(0, 0, WIDE, TALL).data;
}

export function createSurround(renderer) {
  const generator = new THREE.PMREMGenerator(renderer), made = new Map();
  /** A picture's address, and the colour of the lamp overhead. Resolves to a texture for scene.environment. */
  return function surround(url, overhead = "#ffc78c") {
    if (!made.has(url)) made.set(url, new Promise((done, fail) => {
      const image = new Image();
      image.onload = () => {
        const pixels = wrap(image, overhead), light = new Float32Array(WIDE * TALL * 3), data = new Uint16Array(WIDE * TALL * 4);
        let sum = 0, weight = 0;
        for (let row = 0; row < TALL; row++) for (let col = 0; col < WIDE; col++) {
          const from = (row * WIDE + col) * 4, to = (TALL - 1 - row) * WIDE + col, share = Math.sin((row + 0.5) / TALL * Math.PI);
          for (let k = 0; k < 3; k++) light[to * 3 + k] = brighten(pixels[from + k]);
          sum += share * (light[to * 3] * 0.3 + light[to * 3 + 1] * 0.59 + light[to * 3 + 2] * 0.11); weight += share;
        }
        const level = MEAN / Math.max(1e-4, sum / weight);
        for (let i = 0; i < WIDE * TALL; i++) {
          for (let k = 0; k < 3; k++) data[i * 4 + k] = THREE.DataUtils.toHalfFloat(light[i * 3 + k] * level);
          data[i * 4 + 3] = THREE.DataUtils.toHalfFloat(1);
        }
        const map = new THREE.DataTexture(data, WIDE, TALL, THREE.RGBAFormat, THREE.HalfFloatType);
        map.mapping = THREE.EquirectangularReflectionMapping;
        map.minFilter = map.magFilter = THREE.LinearFilter;
        map.wrapS = THREE.RepeatWrapping;
        map.needsUpdate = true;
        const { texture } = generator.fromEquirectangular(map);
        map.dispose();
        done(texture);
      };
      image.onerror = () => { made.delete(url); fail(new Error("no picture to light by")); };
      image.src = url;
    }));
    return made.get(url);
  };
}
