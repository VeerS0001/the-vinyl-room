// Four made-up records, so visitors can see the room at work before connecting Spotify.

const RECORDS = [
  ["Porch Light", "The Quiet Hours", "Evenings", "#c8492b", "#f2c879", "sun"],
  ["Slow Ferry", "Marlow & Finch", "Crossings", "#1f4e5a", "#e9d9b0", "waves"],
  ["Paper Moons", "Ada Vance", "Small Planets", "#3a2a55", "#f0a35e", "moons"],
  ["Late Tomatoes", "Garden State Radio", "August", "#5d7a3a", "#f3e3c0", "dots"]
];

function cover(ground, ink, kind) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const x = canvas.getContext("2d");
  const disc = (cx, cy, r) => { x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); };
  x.fillStyle = ground;
  x.fillRect(0, 0, 512, 512);
  x.fillStyle = x.strokeStyle = ink;
  if (kind === "sun") {
    disc(256, 280, 140);
    x.fillStyle = ground;
    for (let i = 0; i < 6; i++) x.fillRect(0, 285 + i * 24, 512, 5 + i * 3);
  } else if (kind === "waves") {
    x.lineWidth = 16;
    for (let y = 170; y < 500; y += 48) {
      x.beginPath();
      for (let i = -10; i <= 522; i += 6) x.lineTo(i, y + Math.sin(i / 42 + y) * 16);
      x.stroke();
    }
    disc(380, 88, 38);
  } else if (kind === "moons") {
    for (let i = 0; i < 5; i++) {
      x.fillStyle = ink; disc(96 + i * 80, 256, 46);
      x.fillStyle = ground; disc(96 + i * 80 + (i - 2) * 22, 256, 43);
    }
  } else {
    for (let i = 0; i < 25; i++) disc(80 + (i % 5) * 88, 80 + Math.floor(i / 5) * 88, 12 + ((i * 3) % 7) * 4);
  }
  return canvas.toDataURL();
}

export function demoView(index) {
  const [title, artist, album, ground, ink, kind] = RECORDS[((index % RECORDS.length) + RECORDS.length) % RECORDS.length];
  return { id: `demo-${title}`, demo: true, title, artist, mainArtist: artist, album, year: "", artwork: cover(ground, ink, kind), durationMs: 90000, progressMs: 0, isPlaying: true };
}
