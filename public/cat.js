// A cat in silhouette, walking to the right with its feet on y = 0.

/** step: how far through its stride, in radians. look: 0 facing ahead, 1 ears up and listening. */
export function drawCat(x, step, size, { tail = 0, look = 0 } = {}) {
  x.save();
  x.scale(size, size);
  x.lineCap = x.lineJoin = "round";
  const bob = Math.sin(step * 2) * 0.008;
  const line = (width, ...points) => {
    x.lineWidth = width;
    x.beginPath();
    x.moveTo(...points[0]);
    for (const point of points.slice(1)) x.lineTo(...point);
    x.stroke();
  };

  // Each leg swings from the hip; the foot lifts on its way forward.
  const leg = (hip, phase, hind) => {
    const swing = Math.sin(step + phase) * 0.15, lift = Math.max(0, Math.cos(step + phase)) * 0.055;
    const foot = [hip + swing, -0.018 - lift];
    const joint = hind ? [hip - 0.075 + swing * 0.75, -0.17 - lift * 0.7] : [hip + 0.012 + swing * 0.5, -0.2 - lift * 0.8];
    const knee = hind ? [hip + 0.05 + swing * 0.4, -0.31] : [hip + swing * 0.15, -0.36];
    line(hind ? 0.12 : 0.085, [hip, -0.47], knee);
    line(0.055, knee, joint);
    line(0.042, joint, foot, [foot[0] + 0.04, foot[1]]);
  };
  leg(-0.36, 0.4, true);
  leg(0.27, 3.5, false);
  leg(-0.32, 3.5, true);
  leg(0.31, 0.4, false);

  // One smooth outline from rump along the back, over the shoulders, and back under the belly
  x.beginPath();
  x.moveTo(-0.47, -0.5 + bob);
  x.bezierCurveTo(-0.47, -0.66 + bob, -0.33, -0.67 + bob, -0.2, -0.635 + bob);
  x.bezierCurveTo(-0.05, -0.6 + bob, 0.1, -0.605 + bob, 0.22, -0.645 + bob);
  x.bezierCurveTo(0.32, -0.68 + bob, 0.38, -0.72 + bob, 0.44, -0.79 + bob);
  x.lineTo(0.56, -0.7 + bob);
  x.bezierCurveTo(0.5, -0.62 + bob, 0.44, -0.5 + bob, 0.36, -0.42 + bob);
  x.bezierCurveTo(0.22, -0.37 + bob, 0, -0.42 + bob, -0.2, -0.45 + bob);
  x.bezierCurveTo(-0.3, -0.4 + bob, -0.45, -0.38 + bob, -0.47, -0.5 + bob);
  x.fill();

  x.save(); // head
  x.translate(0.545, -0.795 + bob - look * 0.035);
  x.rotate(-look * 0.22);
  x.beginPath(); x.ellipse(0, 0, 0.112, 0.098, 0, 0, 7); x.fill();
  x.beginPath(); x.ellipse(0.085, 0.032, 0.046, 0.038, 0.1, 0, 7); x.fill();
  for (const [left, tip, right] of [[-0.1, -0.075, -0.012], [0.005, 0.055, 0.092]]) {
    x.beginPath(); x.moveTo(left, -0.05); x.lineTo(tip, -0.178 - look * 0.012); x.lineTo(right, -0.055); x.fill();
  }
  x.restore();

  x.lineWidth = 0.046; // tail, held up with a curl at its tip
  x.beginPath();
  x.moveTo(-0.44, -0.59 + bob);
  x.bezierCurveTo(-0.6, -0.6 + bob, -0.63 - tail * 0.04, -0.78, -0.6 - tail * 0.05, -0.93);
  x.quadraticCurveTo(-0.585 - tail * 0.03, -1.03, -0.67 + tail * 0.05, -1.05);
  x.stroke();
  x.restore();
}
