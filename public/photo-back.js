// What's printed on the back of a cover. The lower right corner is left empty: that's where the hand holds it.

const time = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** 2013-04-19 as people write it; a year alone stays a year. */
export function longDate(date) {
  const [year, month, day] = String(date).split("-").map(Number);
  return [day || "", month ? MONTHS[month - 1] : "", year || ""].filter(Boolean).join(" ");
}
/** The lines to print, leaving out whatever isn't known. facts: what facts.js has found so far. */
export function detailsOf(view, facts = {}) {
  if (!view) return null;
  const album = facts.album || (view.open ? "" : view.album), length = facts.lengthMs || (view.clip ? 0 : view.durationMs), rows = [];
  const add = (name, value) => { if (value) rows.push([name, String(value)]); };
  add("Album", album);
  add("Released", facts.released ? longDate(facts.released) : view.year);
  add("Music", facts.composer);
  add("Lyrics", facts.lyricist);
  add("Written by", facts.writer);
  add("Produced by", facts.producer);
  add("Genre", facts.genre);
  if (length) add("Length", time(length)); else if (view.durationMs) add("Length", `${time(view.durationMs)} preview`);
  if (facts.track) add("Track", facts.tracks > 1 ? `${facts.track} of ${facts.tracks}` : facts.track);
  if (rows.length < 4 && !view.demo && !view.strange) add("From", "Spotify");
  return { title: view.title || "Untitled", artist: (view.open && facts.artist) || view.artist || "", rows: rows.slice(0, 8) };
}

/** Straight quotes and hyphens as a printer would set them. */
export const typeset = (text) => String(text).replace(/(^|[\s([])"/g, "$1“").replace(/"/g, "”").replace(/(^|[\s([])'/g, "$1‘").replace(/'/g, "’").replace(/ - /g, " – ");
/** The part of a song's name that fits on a wall: without where it's from, or which year's remaster it is. */
export const shortTitle = (title) => typeset(String(title).replace(/\s+-\s+(from\b.*|.*\b(remaster(ed)?|version|edit|mix|mono|stereo|soundtrack)\b.*)$/i, "").replace(/\s*[([](from\b[^)\]]*|[^)\]]*\bremaster(ed)?\b[^)\]]*)[)\]]\s*$/i, "") || title);

/** Breaks text into lines no wider than width. */
export function wrap(text, width, measure) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure(next) > width) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

export function backOf({ title, artist, rows }, cover) {
  const canvas = document.createElement("canvas"), S = canvas.width = canvas.height = 1280, x = canvas.getContext("2d");
  const style = getComputedStyle(document.documentElement), display = style.getPropertyValue("--display") || "Georgia, serif", sans = style.getPropertyValue("--sans") || "sans-serif";
  x.fillStyle = "#e9dcc4"; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 16000; i++) { // the tooth of uncoated card
    x.fillStyle = Math.random() < 0.5 ? "rgb(90 60 30 / .05)" : "rgb(255 250 236 / .10)";
    x.fillRect(Math.random() * S, Math.random() * S, 1 + Math.random() * 7, 1 + Math.random());
  }
  const worn = x.createRadialGradient(S / 2, S / 2, S * 0.45, S / 2, S / 2, S * 0.74);
  worn.addColorStop(0, "rgb(110 70 30 / 0)"); worn.addColorStop(1, "rgb(110 70 30 / .20)");
  x.fillStyle = worn; x.fillRect(0, 0, S, S);
  x.fillStyle = "#26150b"; x.textAlign = "center"; x.textBaseline = "alphabetic";
  const inside = S - 200, set = (font, size) => { x.font = `${font} ${size}px ${size > 60 ? display : sans}`; };
  let size = 148, lines;
  do { set("400", size -= 4); lines = wrap(typeset(title), inside, (t) => x.measureText(t).width); } while (size > 76 && (lines.length > 3 || lines.some((l) => x.measureText(l).width > inside)));
  let y = 118 + size * 0.8;
  for (const line of lines.slice(0, 4)) { x.fillText(line, S / 2, y, inside); y += size * 1.06; }
  set("500", 54);
  y += 4;
  for (const line of wrap(typeset(artist), inside, (t) => x.measureText(t).width).slice(0, 2)) { x.fillText(line, S / 2, y, inside); y += 66; }
  y += 14;
  x.fillStyle = "rgb(38 21 11 / .34)"; x.fillRect(S / 2 - 60, y, 120, 2);
  y += 88;
  // Names on the left, what they are on the right. They end above the fingers.
  const step = Math.min(76, (900 - y) / Math.max(1, rows.length - 1)), letter = Math.min(48, step * 0.70), split = rows.some(([, value]) => value.length > 20) ? S * 0.335 : S / 2;
  for (const [name, value] of rows) {
    x.fillStyle = "#7b5c40"; x.textAlign = "right"; set("500", letter); x.fillText(name, split - 20, y);
    x.fillStyle = "#26150b"; x.textAlign = "left"; set("600", letter);
    let words = typeset(value);
    while (x.measureText(words).width > S - split - 100 && words.length > 4) words = `${words.replace(/…$/, "").slice(0, -2).replace(/[\s,]+$/, "")}…`;
    x.fillText(words, split + 20, y);
    y += step;
  }
  const small = Math.min(250, S - y - 60);
  if (cover && small > 150) try { x.drawImage(cover, 90, S - 90 - small, small, small); } catch { /* a cover that can't be drawn is only left out */ }
  return canvas;
}
