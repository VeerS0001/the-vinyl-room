// The screen behind the turntable: the cover, whole and still, in a slow tide of its own colours.
// Spotify has no videos to give, so the button looks for the song's video on YouTube instead.

/** Where to look for a song's video. */
export const videoSearch = ({ title, artist }) => `https://www.youtube.com/results?${new URLSearchParams({ search_query: `${title} ${artist} official video` })}`;
/** The song's own page on Spotify, or null for anything that hasn't one. */
export const songPage = (uri) => { const [, kind, id] = /^spotify:(track|episode):(\w+)$/.exec(uri || "") || []; return kind ? `https://open.spotify.com/${kind}/${id}` : null; };

/** The strongest few colours in a picture's pixels (RGBA), most vivid first, each unlike the others. */
export function paletteOf(pixels, count = 4) {
  const bins = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b] = pixels.slice(i, i + 3), key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
    const bin = bins.get(key) || { n: 0, r: 0, g: 0, b: 0 };
    bin.n++; bin.r += r; bin.g += g; bin.b += b;
    bins.set(key, bin);
  }
  const found = [...bins.values()].map(({ n, r, g, b }) => {
    const colour = [r / n, g / n, b / n], high = Math.max(...colour), low = Math.min(...colour);
    return { colour, score: Math.sqrt(n) * (0.25 + (high - low) / 160) * (0.35 + high / 255) };
  }).sort((a, b) => b.score - a.score);
  const chosen = [];
  for (const { colour } of found) {
    if (chosen.every((c) => Math.hypot(...c.map((v, i) => v - colour[i])) > 58)) chosen.push(colour);
    if (chosen.length === count) break;
  }
  const real = chosen.length;
  while (real && chosen.length < count) chosen.push(chosen[chosen.length % real].map((v) => v * (0.5 + 0.2 * chosen.length)));
  return chosen;
}

const PLAIN = [[196, 116, 60], [92, 44, 26], [220, 170, 104], [60, 30, 22]];

export function createScreen({ root, still, onWatch }) {
  const canvas = root.querySelector("canvas"), x = canvas.getContext("2d"), cover = root.querySelector(".art"), [name, by] = root.querySelectorAll(".caption > *");
  const watch = root.querySelector(".watch"), page = root.querySelector(".page");
  let from = PLAIN, to = PLAIN, mix = 1, playing = false, clock = Math.random() * 100, last = 0, running = false, shown = null;

  function frame(now) {
    running = playing && !root.hidden && !document.hidden && !still();
    const dt = Math.min(0.1, (now - last) / 1000 || 0);
    last = now;
    clock += dt;
    mix = Math.min(1, mix + dt / 1.6);
    paint();
    if (running || (mix < 1 && !root.hidden)) { running = true; requestAnimationFrame(frame); }
  }
  function wake() { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } }

  function paint() {
    const w = canvas.width, h = canvas.height;
    const colours = to.map((c, i) => c.map((v, k) => from[i][k] + (v - from[i][k]) * mix));
    const css = (c, a, dark = 1) => `rgba(${c.map((v) => Math.round(v * dark)).join()},${a})`;
    x.globalCompositeOperation = "source-over";
    x.fillStyle = css(colours[1], 1, 0.28);
    x.fillRect(0, 0, w, h);
    x.globalCompositeOperation = "lighter";
    colours.forEach((c, i) => {
      const cx = w * (0.5 + 0.46 * Math.sin(clock * (0.11 + i * 0.027) + i * 2.1)), cy = h * (0.5 + 0.5 * Math.cos(clock * (0.09 + i * 0.031) + i * 1.3));
      const pool = x.createRadialGradient(cx, cy, 0, cx, cy, w * (0.42 + 0.1 * Math.sin(clock * 0.2 + i)));
      pool.addColorStop(0, css(c, 0.5)); pool.addColorStop(1, css(c, 0));
      x.fillStyle = pool;
      x.fillRect(0, 0, w, h);
    });
    // Ribbons, like smoke in a projector's beam
    for (let i = 0; i < 9; i++) {
      x.strokeStyle = css(colours[i % 4], 0.16 + 0.05 * (i % 3), 1.25);
      x.lineWidth = 0.7 + (i % 3) * 0.8;
      x.beginPath();
      for (let k = 0; k <= 40; k++) {
        const t = k / 40, y = h * (0.52 + 0.3 * Math.sin(t * 3.1 + clock * 0.33 + i * 0.16) * Math.sin(clock * 0.13 + i * 0.09) + 0.13 * Math.sin(t * 7.3 - clock * 0.42 + i * 0.22));
        k ? x.lineTo(t * w, y) : x.moveTo(0, y);
      }
      x.stroke();
    }
  }

  cover.addEventListener("load", () => {
    const small = Object.assign(document.createElement("canvas"), { width: 24, height: 24 }), sx = small.getContext("2d");
    try {
      sx.drawImage(cover, 0, 0, 24, 24);
      from = to.map((c, i) => c.map((v, k) => from[i][k] + (v - from[i][k]) * mix));
      to = paletteOf(sx.getImageData(0, 0, 24, 24).data);
      if (to.length < 4) to = PLAIN;
      mix = 0;
    } catch { to = PLAIN; } // a picture whose pixels may not be read
    root.classList.add("lit");
    wake();
  });
  watch.addEventListener("click", onWatch);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && playing) wake(); });

  return {
    setSong(view) {
      playing = Boolean(view?.isPlaying);
      const key = view ? `${view.id}|${view.artwork}` : "";
      if (key !== shown) {
        shown = key;
        root.classList.remove("lit");
        name.textContent = view?.title || "";
        by.textContent = view?.artist || "";
        if (view?.artwork) cover.src = view.artwork; else cover.removeAttribute("src");
      }
      const real = Boolean(view && !view.strange && !view.demo);
      watch.hidden = !real;
      if (real) watch.href = videoSearch(view);
      const link = songPage(view?.uri);
      page.hidden = !link;
      if (link) page.href = link;
      wake();
    },
    wake
  };
}
