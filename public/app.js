import { formatTime, toView, estimateProgress, nextPollDelay, errorMessage, pickDevice } from "./player.js";
import { createSpotify } from "./spotify.js";
import { createRoom } from "./room.js";
import { findLyrics, lineAt } from "./lyrics.js";

const $ = (id) => document.getElementById(id);
const state = { view: null, receivedAt: 0, demoPlaying: false, scrubbing: false };

let toastTimer;
function toast(message) {
  $("toast").textContent = message;
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("show"), 3600);
}

async function loadConfig() {
  // Spotify sends people back to this page's own address, which on GitHub Pages is a subfolder.
  const here = new URL(".", location.origin + location.pathname).href;
  // GitHub Pages has no server, so the public Client ID comes from a file there.
  const source = location.hostname.endsWith(".github.io") ? "config.json" : "api/config";
  try { return { spotifyRedirectUri: here, ...(await (await fetch(source)).json()) }; }
  catch { return { spotifyClientId: "", spotifyRedirectUri: here }; }
}
const config = await loadConfig();

// Spotify only accepts 127.0.0.1 (not localhost), and the sign-in must start and end on the same address.
if (location.hostname === "localhost" && new URL(config.spotifyRedirectUri).hostname === "127.0.0.1") {
  location.replace(location.href.replace("//localhost", "//127.0.0.1"));
}

const spotify = createSpotify({
  clientId: config.spotifyClientId,
  redirectUri: config.spotifyRedirectUri,
  fetch: (...args) => window.fetch(...args),
  storage: sessionStorage
});

/* ---------- Drawing ---------- */

const IDLE = { title: "Put a record on", artist: "Connect Spotify and play a song." };
const QUIET = { title: "Nothing playing", artist: "Play a song in Spotify and it will appear here." };

let room = null; // Null until the photographs have loaded; everything else works without it.
let shownSong = "";
let shownCover = null;

/** Letters the song on the wall, with a short fade when it changes. */
function setSong(title, artist) {
  const song = `${title}\n${artist}`;
  if (song === shownSong) return;
  const first = !shownSong;
  shownSong = song;
  const write = () => {
    $("track-title").textContent = $("track-title").title = title;
    $("track-artist").textContent = $("track-artist").title = artist;
    document.querySelector(".now").classList.remove("changing");
  };
  if (first) return write();
  document.querySelector(".now").classList.add("changing");
  setTimeout(() => { if (song === shownSong) write(); }, 350);
}

/** Puts the playing album's own cover on the sleeve and label. */
function setCover(view) {
  const key = view ? view.artwork || `${view.title}\n${view.artist}` : "";
  if (key === shownCover) return;
  shownCover = key;
  $("room").setAttribute("aria-label", view
    ? `A turntable beside the sleeve of ${view.album || view.title} by ${view.artist}`
    : "A turntable on a wooden table, beside an empty record sleeve");
  $("flat-cover").hidden = !view?.artwork || !$("stage").classList.contains("flat");
  if (view?.artwork) $("flat-cover").src = view.artwork;
  room?.setCover(view?.artwork, view || {});
  writeNotes(view);
}

/** The album's name, handwritten on the liner notes. */
async function writeNotes(view) {
  if (!room) return;
  const text = view?.album || (view ? view.title : "Side A");
  await document.fonts.load("120px 'Reenie Beanie'").catch(() => {});
  if (view !== undefined && view?.artwork !== state.view?.artwork) return;
  const canvas = document.createElement("canvas");
  canvas.width = 1072;
  canvas.height = 760;
  const x = canvas.getContext("2d");
  x.fillStyle = "#fff";
  x.fillRect(0, 0, 1072, 760);
  x.fillStyle = "#2a1a12";
  const words = text.split(/\s+/);
  let size = 230, lines;
  for (; size > 70; size -= 10) {
    x.font = `${size}px 'Reenie Beanie', 'Segoe Print', cursive`;
    lines = [""];
    for (const word of words) {
      const longer = `${lines.at(-1)} ${word}`.trim();
      if (x.measureText(longer).width <= 900 || !lines.at(-1)) lines[lines.length - 1] = longer; else lines.push(word);
    }
    if (lines.length * size * 0.8 < 520 && lines.every((line) => x.measureText(line).width <= 900)) break;
  }
  lines.forEach((line, i) => {
    x.save();
    x.translate(84, 90 + size * 0.62 + i * size * 0.8);
    x.rotate(-0.018 + (i % 2) * 0.012);
    x.fillText(line, 0, 0);
    x.restore();
  });
  if (view?.year) {
    x.font = "96px 'Reenie Beanie', 'Segoe Print', cursive";
    x.fillText(view.year, 850, 690);
  }
  room.setPaper(canvas);
}

/* Lyrics, lettered on the wall above the record: the line being sung, then the next two. */

const LYRIC_LEAD = 200; // Milliseconds early, so a line is there as it starts.
const lyrics = { on: localStorage.getItem("lyrics") !== "off", song: null, lines: null, index: null };

function showLyrics(lines) {
  lyrics.lines = lines;
  lyrics.index = null;
  $("lyric-lines").replaceChildren(...(lines || []).map(({ text }) => {
    const line = document.createElement("li");
    line.textContent = text || "♪";
    line.toggleAttribute("data-long", text.length > 56);
    return line;
  }));
  $("lyrics").hidden = !lines;
  drawLyrics();
}

function drawLyrics() {
  if (!lyrics.lines) return;
  const position = estimateProgress(state.view, state.receivedAt, Date.now()) + LYRIC_LEAD;
  const index = lineAt(lyrics.lines, position, lyrics.index ?? -1);
  if (index === lyrics.index) return;
  lyrics.index = index;
  const list = $("lyric-lines");
  const top = Math.max(0, index);
  [...list.children].forEach((line, i) => {
    line.className = i === index ? "sung" : i >= top && i <= top + 2 ? "soon" : "";
  });
  list.style.transform = `translateY(${-list.children[top].offsetTop}px)`;
}

async function setLyrics(view) {
  const song = lyrics.on && view ? view.id : null;
  if (song === lyrics.song) return;
  lyrics.song = song;
  showLyrics(null);
  if (!song) return;
  try {
    const lines = await findLyrics(view, (url) => window.fetch(url));
    if (song === lyrics.song) showLyrics(lines); // a newer song may have started meanwhile
  } catch (error) {
    console.warn(error); // The room works without lyrics; the next song tries again.
  }
}

function toggleLyrics() {
  lyrics.on = !lyrics.on;
  localStorage.setItem("lyrics", lyrics.on ? "on" : "off");
  $("lyrics-toggle").setAttribute("aria-pressed", lyrics.on);
  setLyrics(state.view);
}

function setPlaying(playing) {
  $("stage").classList.toggle("playing", playing);
  $("play").setAttribute("aria-label", playing ? "Pause" : "Play");
  room?.setPlaying(playing);
}

function drawProgress() {
  const duration = state.view?.durationMs || 0;
  const position = estimateProgress(state.view, state.receivedAt, Date.now());
  const ratio = duration ? position / duration : 0;
  // The needle travels from the outer groove to the inner one as the song plays.
  room?.setNeedle(Boolean(state.view) || state.demoPlaying, ratio);
  drawLyrics();
  if (state.scrubbing) return;
  $("seek").value = Math.round(ratio * 1000);
  $("seek").style.setProperty("--progress", `${ratio * 100}%`);
  $("elapsed").textContent = formatTime(position);
}

function render() {
  const { view } = state;
  const { title, artist } = view || (spotify.isConnected() ? QUIET : IDLE);
  setSong(title, artist);
  setCover(view);
  setLyrics(view);
  setPlaying(Boolean(view?.isPlaying) || (!spotify.isConnected() && state.demoPlaying));
  $("duration").textContent = formatTime(view?.durationMs);
  $("seek").disabled = !view?.durationMs;
  drawProgress();
}

function showConnection() {
  const connected = spotify.isConnected();
  $("spotify-status").textContent = connected ? "Connected" : "Not connected";
  $("spotify-connect-drawer").textContent = connected ? "Connected" : "Connect Spotify";
  $("spotify-connect-drawer").disabled = connected;
  $("spotify-connect").hidden = connected;
  $("setup-note").hidden = Boolean(config.spotifyClientId);
}

async function openRoom() {
  try {
    room = await createRoom($("room"), {
      reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      // Keep the lettering lined up with the sleeve in the photograph.
      onView({ layout, geometry, toScreen }) {
        const [left, top] = toScreen(geometry.sleeve[0]);
        const right = layout === "tall" ? $("stage").clientWidth - 24 : toScreen([0.47, 0])[0];
        const style = $("stage").style;
        const x = Math.max(24, left);
        style.setProperty("--sleeve-x", `${x}px`);
        style.setProperty("--sleeve-y", `${top}px`);
        style.setProperty("--now-width", `${right - x}px`);
        const [recordLeft, recordTop] = toScreen(geometry.record[0]);
        const recordRight = toScreen(geometry.record[1])[0];
        style.setProperty("--record-x", `${(recordLeft + recordRight) / 2}px`);
        style.setProperty("--record-y", `${recordTop}px`);
        style.setProperty("--lyrics-width", `${(recordRight - recordLeft) * (layout === "tall" ? 1.5 : 1.35)}px`);
        // In the tall photograph the lyrics go on the front of the ledge, from its top edge to the record.
        if (layout === "tall") style.setProperty("--ledge-size", `${Math.min(30, (recordTop - toScreen([0, 0.526])[1]) / 2.9)}px`);
        lyrics.index = null; // Lines may wrap differently at the new size.
        drawLyrics();
      }
    });
  } catch (error) {
    console.error(error);
    $("stage").classList.add("flat");
  }
  $("stage").classList.add("ready");
  shownCover = null; // Draw whatever started playing while the room was loading.
  render();
}

/* ---------- Keeping in step with Spotify ---------- */

let pollTimer;
let generation = 0; // Anything requested before the newest button press is out of date.
let lastError = "";

function report(error) {
  const message = errorMessage(error);
  if (message !== lastError) toast(message);
  lastError = message;
}

function showSignedOut() {
  state.view = null;
  render();
  showConnection();
}

async function poll() {
  clearTimeout(pollTimer);
  if (!spotify.isConnected()) {
    if (state.view) showSignedOut();
    return;
  }
  const mine = ++generation;
  let retryAfter = 0;
  try {
    const data = await spotify.api("/me/player/currently-playing");
    if (mine !== generation) return;
    lastError = "";
    state.view = toView(data);
    state.receivedAt = Date.now();
    render();
  } catch (error) {
    if (mine !== generation) return;
    report(error);
    if (error.status === 429) retryAfter = error.retryAfter || 10;
    if (error.status === 403) retryAfter = 60;
  }
  if (!spotify.isConnected()) return showSignedOut();
  showConnection();
  pollTimer = setTimeout(poll, nextPollDelay(state.view, { hidden: document.hidden, retryAfter }));
}

/** Spotify forgets an idle device; if Play finds none active, wake one that is open. */
async function send(path, method) {
  try {
    await spotify.api(path, method);
  } catch (error) {
    if (path !== "/me/player/play" || error.status !== 404) throw error;
    const id = pickDevice((await spotify.api("/me/player/devices"))?.devices);
    if (!id) throw error;
    await spotify.api(`${path}?device_id=${encodeURIComponent(id)}`, method);
  }
}

/** Sends a playback command, shows the expected result at once, then checks with Spotify. */
async function command(path, method, expected) {
  generation++;
  clearTimeout(pollTimer);
  const before = { view: state.view, receivedAt: state.receivedAt };
  if (expected && state.view) {
    state.view = { ...state.view, progressMs: estimateProgress(state.view, state.receivedAt, Date.now()), ...expected };
    state.receivedAt = Date.now();
    render();
  }
  try {
    await send(path, method);
    lastError = "";
  } catch (error) {
    Object.assign(state, before);
    render();
    toast(errorMessage(error));
  }
  showConnection();
  clearTimeout(pollTimer);
  pollTimer = setTimeout(poll, 800); // Spotify takes a moment to apply a command.
}

/* ---------- Controls ---------- */

function togglePlayback() {
  if (!spotify.isConnected()) {
    state.demoPlaying = !state.demoPlaying;
    render();
    if (state.demoPlaying) toast("Just spinning for show. Connect Spotify to play music.");
    return;
  }
  const playing = Boolean(state.view?.isPlaying);
  command(`/me/player/${playing ? "pause" : "play"}`, "PUT", { isPlaying: !playing });
}

function skip(direction) {
  if (!spotify.isConnected()) return toast("Connect Spotify to change songs.");
  command(`/me/player/${direction}`, "POST");
}

function openDrawer() {
  $("settings-drawer").classList.add("open");
  $("settings-drawer").inert = false;
  $("drawer-backdrop").classList.add("show");
}
function closeDrawer() {
  $("settings-drawer").classList.remove("open");
  $("settings-drawer").inert = true;
  $("drawer-backdrop").classList.remove("show");
}

async function connect() {
  if (!config.spotifyClientId) {
    toast("Add your Spotify Client ID to .env, then restart the server.");
    openDrawer();
    return;
  }
  location.href = await spotify.loginUrl();
}

$("play").addEventListener("click", togglePlayback);
$("next").addEventListener("click", () => skip("next"));
$("previous").addEventListener("click", () => skip("previous"));

$("seek").addEventListener("input", () => {
  state.scrubbing = true;
  const ratio = $("seek").value / 1000;
  $("seek").style.setProperty("--progress", `${ratio * 100}%`);
  $("elapsed").textContent = formatTime(ratio * (state.view?.durationMs || 0));
});
$("seek").addEventListener("change", () => {
  state.scrubbing = false;
  if (!state.view) return;
  const position = Math.round(($("seek").value / 1000) * state.view.durationMs);
  command(`/me/player/seek?position_ms=${position}`, "PUT", { progressMs: position });
});
$("seek").addEventListener("blur", () => { state.scrubbing = false; });

$("lyrics-toggle").addEventListener("click", toggleLyrics);
$("lyrics-toggle").setAttribute("aria-pressed", lyrics.on);
$("spotify-connect").addEventListener("click", connect);
$("spotify-connect-drawer").addEventListener("click", connect);
$("settings-toggle").addEventListener("click", openDrawer);
$("settings-close").addEventListener("click", closeDrawer);
$("drawer-backdrop").addEventListener("click", closeDrawer);
document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeDrawer(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
setInterval(() => { if (state.view?.isPlaying) drawProgress(); }, 500);
setInterval(() => { if (state.view?.isPlaying) drawLyrics(); }, 100);

/* ---------- Start ---------- */

try {
  if (await spotify.finishLogin(location.search)) toast("Spotify connected.");
} catch (error) {
  toast(errorMessage(error));
}
if (location.search) history.replaceState({}, "", location.pathname);
showConnection();
render();
poll();
openRoom();
