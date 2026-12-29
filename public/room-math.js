// Geometry for the room: no DOM and no WebGL, so it can be tested in Node.

/** Row-major 3x3 matrix taking picture coordinates to the unit square.
    Corners run top-left, top-right, bottom-right, bottom-left. */
export function homography([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / det, h = (dx1 * sy - sx * dy1) / det;
  const [a, b, c, d, e, f] = [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0];
  // Inverse (adjugate): scale cancels out when dividing by the third row
  const m = [e - f * h, c * h - b, b * f - c * e, f * g - d, a - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d];
  // Keep the third row positive inside the shape
  const cx = (x0 + x1 + x2 + x3) / 4, cy = (y0 + y1 + y2 + y3) / 4;
  const w = m[6] * cx + m[7] * cy + m[8];
  return m.map((v) => v / w);
}

export const pickLayout = (width, height) => (width / height < 0.92 ? "tall" : "wide");

/** The part of the photograph to show so it fills the screen without cutting off
    the sleeve or the turntable. Returned as fractions of the photograph. */
export function placeView(width, height, { size: [pw, ph], sleeve, record }) {
  const screen = width / height, photo = pw / ph;
  const w = Math.min(1, screen / photo), h = Math.min(1, photo / screen);
  const xs = [...sleeve, ...record].map((p) => p[0]), ys = [...sleeve, ...record].map((p) => p[1]);
  const middle = (values) => (Math.min(...values) + Math.max(...values)) / 2;
  const slide = (center, length) => Math.max(0, Math.min(1 - length, center - length / 2));
  // Narrow screens lean towards the sleeve and record; wide ones keep the picture centred.
  const lean = Math.min(1, (1 - w) * 4);
  return {
    x: slide(0.5 + (middle(xs) - 0.5) * lean, w),
    y: slide(middle(ys) + (0.5 - middle(ys)) * 0.4, h),
    w, h
  };
}

/** Which photograph of the tonearm to show: 0 is at rest, the last is the run-out groove. */
export function armTarget({ swing, drop, track }, engaged, progress) {
  if (!engaged) return 0;
  const ratio = Math.max(0, Math.min(1, progress || 0));
  return swing + drop - 1 + Math.round(ratio * track);
}

export const stepTowards = (from, to, step) =>
  Math.abs(to - from) <= step ? to : from + Math.sign(to - from) * step;

/** Where a point in the modelled room (metres; x right, y away, z up) lands in the photograph. */
export function project({ size: [pw, ph], space: { camera, target, fovY } }, point) {
  const minus = (a, b) => a.map((v, i) => v - b[i]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = (a) => a.map((v) => v / Math.hypot(...a));
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const ahead = unit(minus(target, camera)), right = unit(cross(ahead, [0, 0, 1])), up = cross(right, ahead);
  const from = minus(point, camera), scale = 0.5 / Math.tan((fovY * Math.PI) / 360) / dot(from, ahead);
  return [0.5 + (dot(from, right) * scale * ph) / pw, 0.5 - dot(from, up) * scale];
}
