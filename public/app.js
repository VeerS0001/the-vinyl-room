import { formatTime, toView, viewFromPlayer, estimateProgress, nextPollDelay, errorMessage, pickDevice } from "./player.js";
import { createSpotify } from "./spotify.js";
import { createRoom } from "./room.js";
import { findLyrics, lineAt } from "./lyrics.js";
import { createChanger, recordKey } from "./changer.js";
import { createWebPlayer } from "./webplayer.js";
import { createLibrary } from "./library.js";
import { createCrate } from "./crate.js";
import { demoView } from "./demo.js";
import { createParty, newRoomCode, cleanCode, deckPosition, follow, nextAsked, isSong } from "./party.js";
import { network } from "./peer.js";
import { createPartyPanel, hueOf } from "./party-panel.js";
import { PLACES, PLACE_IDS, placeNamed } from "./places.js";
import { createScreen, videoSearch } from "./screen.js";
import { createLights } from "./lights.js";
import { PLAYERS, playerNamed } from "./gear-math.js";
import { createFriends, identity } from "./friends.js";
import { createFriendsPanel } from "./friends-panel.js";
import { createAccount } from "./account.js";
import { RESTING } from "./beat.js";

const $ = (id) => document.getElementById(id);
const state = { view: null, receivedAt: 0, demo: 0, scrubbing: false };
const still = matchMedia("(prefers-reduced-motion: reduce)");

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
const ownId = localStorage.getItem("own-client-id") || "";
if (ownId) config.spotifyClientId = ownId;

// Spotify only accepts 127.0.0.1 (not localhost), and the sign-in must start and end on the same address.
if (location.hostname === "localhost" && new URL(config.spotifyRedirectUri).hostname === "127.0.0.1") {
  location.replace(location.href.replace("//localhost", "//127.0.0.1"));
}

const spotify = createSpotify({
  clientId: config.spotifyClientId,
  redirectUri: config.spotifyRedirectUri,
  fetch: (...args) => window.fetch(...args),
  storage: localStorage, // so people who come back are connected straight away
  lock: (task) => (navigator.locks ? navigator.locks.request("spotify-refresh", task) : task())
});

/* ---------- Drawing ---------- */

const IDLE = { title: "Put a record on", artist: "Connect Spotify, or press play to look around." };
const LOCKED = { title: "Almost in", artist: "Spotify hasn't let this account in yet." };
const QUIET = { title: "Nothing playing", artist: "Press play to carry on, or choose a record." };

let room = null; // Null until the photographs have loaded; everything else works without it.
let stage = null; // The live hand and surprises. Null until loaded, or if this browser can't.
let surprises = null;
let gear = null; // The radio, laptop, stereo, lamp and earphones, for the hand to work.
let changeRecord = null;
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
  const key = recordKey(view);
  if (key === shownCover) return;
  shownCover = key;
  $("room").setAttribute("aria-label", view
    ? `A turntable beside the sleeve of ${view.album || view.title} by ${view.artist}`
    : "A turntable on a wooden table, beside an empty record sleeve");
  $("flat-cover").hidden = !view?.artwork || !$("stage").classList.contains("flat");
  if (view?.artwork) $("flat-cover").src = view.artwork;
  changeRecord?.(view);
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
  $("stage").classList.toggle("sung", Boolean(lines));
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
  const song = lyrics.on && view && !view.demo && !view.strange ? view.id : null;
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
  $("lyrics-switch").checked = lyrics.on;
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
  room?.setNeedle(Boolean(state.view), ratio);
  drawLyrics();
  if (state.scrubbing) return;
  $("seek").value = Math.round(ratio * 1000);
  $("seek").style.setProperty("--progress", `${ratio * 100}%`);
  $("elapsed").textContent = formatTime(position);
}

function render() {
  const { view } = state;
  const { title, artist } = view || (!spotify.isConnected() ? IDLE : state.locked ? LOCKED : QUIET);
  setSong(title, artist);
  setCover(view);
  setLyrics(view);
  setPlaying(Boolean(view?.isPlaying));
  screen.setSong(view);
  hearRoom();
  const real = Boolean(view && !view.demo && !view.strange);
  $("watch-link").hidden = !real;
  if (real) $("watch-link").href = videoSearch(view);
  crate.setPlaying(view?.uri);
  shareDeck();
  // Music on another device can be brought over; shuffle and repeat belong to the player here.
  $("play-here").hidden = !(view?.isPlaying && !view.here && !view.demo && !following() && spotify.isConnected());
  for (const [id, on] of [["shuffle", view?.shuffle], ["repeat", view?.repeat]]) {
    $(id).disabled = !view?.here;
    $(id).setAttribute("aria-pressed", Boolean(on));
  }
  $("repeat").classList.toggle("one", view?.repeat === 2);
  $("repeat").setAttribute("aria-label", ["Repeat", "Repeating the record", "Repeating this song"][view?.repeat || 0]);
  $("duration").textContent = formatTime(view?.durationMs);
  $("seek").disabled = !view?.durationMs || following();
  drawProgress();
}

function showConnection() {
  const connected = spotify.isConnected();
  $("spotify-status").textContent = !connected ? "Not connected" : state.locked ? "Signed in, but not let in yet" : "Connected";
  $("locked-help").hidden = !(connected && state.locked);
  $("get-in").hidden = !(connected && state.locked);
  $("own-app-reset").hidden = !ownId;
  $("spotify-connect-drawer").textContent = connected ? "Connected" : "Connect Spotify";
  $("spotify-connect-drawer").hidden = connected;
  $("spotify-disconnect").hidden = !connected;
  $("spotify-connect").hidden = connected;
  $("setup-note").hidden = Boolean(config.spotifyClientId);
}

let lastView = null;

/** Brings in the live layer. The room is complete without it: covers then just fade over. */
async function openStage() {
  if (still.matches) return;
  try {
    const [{ createStage }, { createSurprises }, { createGear }] = await Promise.all([import("./stage.js"), import("./surprises.js"), import("./gear.js")]);
    const made = createStage($("live"));
    made.setView(lastView);
    surprises = createSurprises({ stage: made, room, shadows: $("shadows"), far: $("far") });
    surprises.setView(lastView);
    gear = createGear({ stage: made, room, about, sound: (name) => sounds.play(name) });
    gear.setPlace(place);
    gear.setPlayer(player, state.view, room.front);
    gear.setView(lastView);
    gear.setLamp(lampOn, false);
    if (earsOn) { gear.setPlugged(true); }
    stage = made;
    if (surprisesOn()) surprises.start();
    // For trying things out: open the page with #backstage, then backstage.surprises.play("catShadow").
    dressStage();
    if (location.hash === "#backstage") window.backstage = { stage, gear, sounds, lights, surprises, room, hold, get party() { return party; }, state, goTo };
  } catch (error) {
    console.warn("The live layer is off:", error);
  }
}

const surprisesOn = () => localStorage.getItem("surprises") !== "off";
function toggleSurprises() {
  const on = $("surprises-toggle").checked;
  localStorage.setItem("surprises", on ? "on" : "off");
  if (on) surprises?.start(); else surprises?.stop();
}

const canPerform = () => !still.matches && !document.hidden;

/* ---------- Where the table stands ---------- */

let place = placeNamed(localStorage.getItem("place"));
let going = Promise.resolve();

function dressPage() {
  document.documentElement.dataset.place = place.id;
  document.documentElement.dataset.ink = place.ink;
  document.documentElement.dataset.display = place.display;
  document.documentElement.style.setProperty("--accent", place.accent);
  sounds.setPlace(place.id);
  lights.accent = place.accent;
  document.querySelectorAll("#places button").forEach((card) => card.setAttribute("aria-pressed", card.dataset.place === place.id));
}
function dressStage() { stage?.dress({ ...place.live, look: place, lamp: place.lamp.light }); surprises?.setPlace(place); gear?.setPlace(place); }

/** Changes something in the photograph with the lights down, so nothing is seen to jump. */
async function lightsDown(change) {
  $("stage").classList.add("moving");
  await new Promise((done) => setTimeout(done, still.matches ? 0 : 480));
  try { await change(); } finally { $("stage").classList.remove("moving"); }
}

/* ---------- What the music comes from ---------- */

let player = playerNamed(localStorage.getItem("player"));
const about = () => ({
  playing: Boolean(state.view?.isPlaying && !state.view.held), knock: lights.knock,
  position: estimateProgress(state.view, state.receivedAt, Date.now()), duration: state.view?.durationMs || 0
});
function dressPlayer() {
  document.documentElement.dataset.player = player;
  sounds.setMachine(player);
  document.querySelectorAll("#players button").forEach((card) => card.setAttribute("aria-pressed", card.dataset.player === player));
}
function choosePlayer(id) {
  if (id === player) return going;
  const before = player;
  player = id;
  localStorage.setItem("player", id);
  if (account.user) account.saveSoon({ player: id });
  dressPlayer();
  going = going.then(() => room && player === id && lightsDown(async () => {
    try {
      gear?.setPlayer(id, state.view, room.front);
      await room.setPlayer(id);
    } catch (error) {
      console.error(error);
      player = before;
      gear?.setPlayer(before, state.view, room.front);
      await room.setPlayer(before).catch(() => {});
      gear?.setView(lastView);
      dressPlayer();
      toast("Couldn't bring that in. Check your connection.");
    }
    showScreen();
  }));
  return going;
}

/* ---------- The lamp ---------- */

let lampOn = localStorage.getItem("lamp") !== "off";
function showLamp() {
  $("lamp-on").checked = lampOn;
  $("lamp-switch").setAttribute("aria-pressed", lampOn);
  $("stage").classList.toggle("unlit", !lampOn);
}
function switchLamp(on = !lampOn) {
  lampOn = on;
  localStorage.setItem("lamp", on ? "on" : "off");
  showLamp();
  if (!gear) return room?.setLamp(on ? 1 : 0);
  if (!canPerform()) return gear.setLamp(on, false);
  stage.alone(() => gear.setLamp(lampOn)); // whatever was last asked for, once the hand is free
}

/* ---------- Earphones ---------- */

let earsOn = localStorage.getItem("ears") === "on", earsShown = 0;
function showEars() {
  for (const id of ["ears-toggle"]) $(id).setAttribute("aria-pressed", earsOn);
  $("ears-on").checked = earsOn;
}
// How closed each ear is, and whether the plug is in: what the sound, the picture and the badge all follow.
const quiet = { left: 0, right: 0, line: 0 };
/** Closes an ear, or opens it: "left", "right" or "both". */
function closeEar(which, amount, seconds = 0.9) {
  for (const side of ["left", "right"]) {
    if (which !== "both" && which !== side) continue;
    quiet[side] = amount;
    $("stage").style.setProperty(`--quiet-${side}`, amount);
  }
  $("stage").style.setProperty("--quiet-time", `${seconds}s`);
  sounds.setMuffled(amount, seconds, which);
  if (!seconds) return;
  sounds.press?.(which, amount > 0);
  if (still.matches) return;
  $("scene").animate([{ transform: "scale(1)" }, { transform: `scale(${amount ? 1.014 : 0.992})`, offset: 0.28 }, { transform: "scale(1)" }], { duration: 900, easing: "cubic-bezier(.3,0,.2,1)" });
}
/** Spotify's own sound can't be filtered, only turned down and up. steps: [how loud, 0 to 1, after how many seconds]. */
let breath = 0;
function breathe(steps) {
  clearInterval(breath);
  if (!web || !state.view?.here || !state.view.isPlaying || hold.on) return;
  const began = performance.now();
  let from = breathe.at ?? 1, k = 0, start = 0;
  breath = setInterval(() => {
    if (hold.on || !web) { clearInterval(breath); breathe.at = 1; return; }
    const t = (performance.now() - began) / 1000;
    while (k < steps.length && t >= start + steps[k][1]) { start += steps[k][1]; from = steps[k][0]; k++; }
    if (k === steps.length) { clearInterval(breath); breathe.at = from; web.setVolume(volume * from); return; }
    const f = (t - start) / steps[k][1];
    breathe.at = from + (steps[k][0] - from) * f * f * (3 - 2 * f);
    web.setVolume(volume * breathe.at);
  }, 60);
}
/** An earpiece goes in: that side of the room sinks away. */
function earIn(side) {
  closeEar(side, 0.82, 0.9);
  showBadge(side === "left" ? "Left ear" : "Both ears", 6000);
  breathe([[side === "left" ? 0.7 : 0.35, 0.8]]);
}
function earOut(side) { closeEar(side, 0, 1.3); }
/** The plug goes in: the last of the room is gone and the music comes up close. Or it all comes back. */
function lineIn(on, seconds = 1.6) {
  quiet.line = on ? 1 : 0;
  $("stage").classList.toggle("eared", on);
  if (on || !seconds) closeEar("both", on ? 1 : 0, seconds && 1.1);
  if (!seconds) return;
  showBadge(on ? "Earphones connected" : "Earphones out", 4200);
  breathe(on ? [[0.06, 0.12], [0.06, 0.28], [1, 1.5]] : [[0.05, 0.10], [0.05, 0.30], [1, 1.8]]);
}
function showBadge(words, milliseconds) {
  const badge = $("ears-badge");
  let [left, wave, right] = badge.querySelectorAll(".ear-dot, canvas"), label = badge.querySelector("p");
  if (!wave) {
    left = Object.assign(document.createElement("i"), { className: "ear-dot", textContent: "L" });
    right = Object.assign(document.createElement("i"), { className: "ear-dot", textContent: "R" });
    wave = Object.assign(document.createElement("canvas"), { width: 320, height: 64 });
    label = document.createElement("p");
    for (const part of [left, wave, right]) part.setAttribute("aria-hidden", "true");
    badge.replaceChildren(left, wave, right, label);
  }
  label.textContent = words;
  left.classList.toggle("in", quiet.left > 0); right.classList.toggle("in", quiet.right > 0);
  clearTimeout(earsShown);
  earsShown = setTimeout(() => badge.classList.remove("show"), milliseconds);
  if (badge.classList.contains("show")) return; // it's being drawn already
  badge.classList.add("show");
  const x = wave.getContext("2d"), level = quiet.line ? { left: 1, right: 1 } : { left: 1, right: 1 };
  let before = performance.now(), line = 0;
  // The noise of the room, drawn as a wave: each half is smoothed flat as its ear closes. Then the music's own even wave.
  const draw = (now) => {
    const dt = Math.min(0.1, (now - before) / 1000), t = now / 1000, near = 1 - Math.exp(-dt * 4.2);
    before = now;
    level.left += (1 - quiet.left - level.left) * near; level.right += (1 - quiet.right - level.right) * near; line += (quiet.line - line) * near * 0.8;
    x.clearRect(0, 0, 320, 64); x.strokeStyle = "#f3e2c7"; x.lineWidth = 3; x.lineJoin = "round"; x.beginPath();
    for (let i = 0; i <= 120; i++) {
      const k = i / 120, side = k * k * (3 - 2 * k), rough = level.left * (1 - side) + level.right * side;
      const noise = Math.sin(k * 57 + t * 17) * 0.5 + Math.sin(k * 121 - t * 29) * 0.35 + Math.sin(k * 23 + t * 7) * 0.4, tone = Math.sin(k * 19 - t * 5) * 0.62;
      x.lineTo(4 + k * 312, 32 + (noise * rough + tone * line) * 24 * Math.sin(Math.PI * k));
    }
    x.stroke();
    if (badge.classList.contains("show") || getComputedStyle(badge).opacity > 0.02) { if (!still.matches) requestAnimationFrame(draw); }
  };
  requestAnimationFrame(draw);
}
function switchEars(on = !earsOn) {
  earsOn = on;
  localStorage.setItem("ears", on ? "on" : "off");
  showEars();
  if (!gear || !canPerform()) { gear?.setPlugged(on); return lineIn(on); }
  closeDrawers();
  stage.alone(async () => {
    if (earsOn === gear.plugged) return;
    if (earsOn) await gear.plugIn({ onEar: earIn, onPlug: () => lineIn(true) });
    else await gear.unplug({ onOut: () => lineIn(false), onEar: earOut });
  });
}

/* ---------- Filling the screen ---------- */

let idle = 0;
const immersed = () => $("stage").classList.contains("immersed");
function rouse() {
  document.body.classList.remove("idle");
  clearTimeout(idle);
  if (immersed()) idle = setTimeout(() => { if (drawers.every((id) => $(id).inert) && !document.activeElement?.matches("#stage input")) document.body.classList.add("idle"); }, 2800);
}
async function immerse(on = !immersed()) {
  $("stage").classList.toggle("immersed", on);
  $("immerse").setAttribute("aria-pressed", on);
  $("immerse").title = on ? "Leave full screen" : "Fill the screen";
  $("immerse").setAttribute("aria-label", $("immerse").title);
  closeDrawers();
  rouse();
  try {
    if (on) await document.documentElement.requestFullscreen?.(); else if (document.fullscreenElement) await document.exitFullscreen();
  } catch { /* some browsers won't; the controls still step back */ }
}
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && immersed()) immerse(false); });
for (const kind of ["pointermove", "pointerdown", "keydown"]) document.addEventListener(kind, rouse, { passive: true });
/** The view leans a little with the pointer, as if you'd moved your head. */
const look = { x: 0, y: 0, goalX: 0, goalY: 0, on: false };
document.addEventListener("pointermove", (event) => {
  if (!immersed() || still.matches || event.pointerType === "touch") return;
  look.goalX = event.clientX / innerWidth - 0.5;
  look.goalY = event.clientY / innerHeight - 0.5;
  if (look.on) return;
  look.on = true;
  const lean = () => {
    if (!immersed()) look.goalX = look.goalY = 0;
    look.x += (look.goalX - look.x) * 0.055; look.y += (look.goalY - look.y) * 0.055;
    look.on = Math.abs(look.goalX - look.x) + Math.abs(look.goalY - look.y) > 0.0008;
    $("scene").style.transform = immersed() || look.on ? `translate3d(${(-look.x * 1.9).toFixed(3)}%, ${(-look.y * 1.5).toFixed(3)}%, 0) scale(1.024)` : "";
    if (look.on) requestAnimationFrame(lean);
  };
  requestAnimationFrame(lean);
}, { passive: true });

/** Moves the table somewhere else, with the lights down while it's carried. */
function goTo(id) {
  const next = placeNamed(id), before = place;
  if (next === place) return going;
  place = next;
  going = going.then(async () => {
    if (place !== next || !room) return dressPage();
    await lightsDown(async () => {
      try {
        await room.setPlace(next);
        dressPage();
        dressStage();
        lyrics.index = null;
        drawLyrics();
      } catch (error) {
        console.error(error);
        if (place === next) place = before;
        toast("Couldn't get there. Check your connection.");
      }
    });
  });
  return going;
}
function choosePlace(id) {
  if (party && !party.isDj) return toast(`${djName()} chooses the place for everyone.`);
  localStorage.setItem("place", id);
  if (account.user) account.saveSoon({ place: id });
  if (party) party.setMood({ place: id });
  goTo(id);
}

/* ---------- The music waits for the hand ---------- */

// While a new record is being set down, its song waits, silent, at the start.
const hold = { on: false, key: "", resume: true, giveUp: 0 };
let lastRecord = "", quietUntil = 0;

const canHold = () => Boolean(stage && room) && canPerform();
/** Silence just before a change, so no note of the next song slips out ahead of the hand. */
function hush() {
  if (!canHold() || !web) return;
  web.setVolume(0);
  clearTimeout(quietUntil);
  quietUntil = setTimeout(() => { if (!hold.on) web?.setVolume(volume); }, 2500);
}
function holdFor(view) {
  hold.on = true;
  hold.key = recordKey(view);
  hold.ending = false;
  hold.resume = true;
  hold.since = Date.now();
  web.setVolume(0);
  web.pause();
  clearTimeout(hold.giveUp);
  hold.giveUp = setTimeout(letGo, 14000);
}
function needleDown(view) {
  const swing = player === "turntable" ? 950 : 120; // the arm has to swing over; the others start at once
  if (player === "turntable" && view) setTimeout(() => sounds.play("needleDown"), swing - 420); // heard before the song, never over it
  if (view?.demo && state.view?.held && recordKey(view) === recordKey(state.view)) { setTimeout(() => { if (recordKey(view) === recordKey(state.view)) startDemo(); }, swing); return; }
  if (hold.on && recordKey(view) === hold.key) setTimeout(() => { if (recordKey(view) === hold.key) letGo(); }, swing);
}
async function letGo() {
  if (!hold.on || hold.ending) return;
  hold.ending = true;
  const { key } = hold, leading = following() && !steppedOut;
  clearTimeout(hold.giveUp);
  clearTimeout(quietUntil);
  try {
    if (web && state.view?.here) {
      if (!leading) await web.seek(0);
      web.setVolume(volume);
      if (hold.resume && !leading) await web.resume();
    }
  } catch (error) { report(error); }
  hold.ending = false;
  if (hold.key !== key) return; // another record came along meanwhile
  hold.on = false;
  if (!state.view?.here) return;
  state.view = { ...state.view, held: false, progressMs: 0, isPlaying: hold.resume && !leading };
  state.receivedAt = Date.now();
  render();
  if (leading) keepUp({ now: true });
}

/* ---------- Listening together ---------- */

let party = null, steppedOut = false, asked = "", askedAt = 0, corrected = 0, sent = null, chosen = "";
const djName = () => party?.room.people.find((p) => p.id === party.room.dj)?.name || "The DJ";
const following = () => Boolean(party && !party.isDj);
const me = (() => {
  const made = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const remember = (key) => { const value = sessionStorage.getItem(key) || made(); sessionStorage.setItem(key, value); return value; };
  return { id: remember("room-id"), key: remember("room-key"), name: localStorage.getItem("room-name") || "" };
})();

function joinRoom(code, name) {
  if (party) leaveRoom();
  me.name = name;
  localStorage.setItem("room-name", name);
  sessionStorage.setItem("room", code);
  web?.unlock();
  steppedOut = false;
  sent = null;
  party = createParty({
    code, me: { ...me, friend: friends.me.id }, places: PLACE_IDS, network,
    on: {
      change(_room, what) {
        panel.change();
        friendsPanel.change();
        if (what === "mood" || what === "record") moodFromRoom();
        if (party?.isDj) { if (what === "people" || what === "asks") shareDeck(true); } else keepUp({ now: what === "record" });
        showTogether();
      },
      chat: (entry) => panel.chat(entry),
      skip: () => playNextAsked() || skip("next"),
      status(status) {
        if (status === "full") return leaveRoom("That room is full.");
        if (status === "moved") return leaveRoom("You've opened this room in another tab.");
        panel.setStatus(status);
        showTogether();
        if (status === "in" && party?.isDj) { party.setMood({ place: place.id, ...tempo }); shareDeck(true); }
      }
    }
  });
  panel.enter(party);
  friends.rename(name);
  friends.start();
  friendsPanel.change();
  showTogether();
}
function leaveRoom(message) {
  party?.close();
  party = null;
  sessionStorage.removeItem("room");
  if (location.hash.startsWith("#room=")) history.replaceState({}, "", location.pathname);
  panel.leave(typeof message === "string" ? message : "");
  friendsPanel.change();
  if (state.view?.strange) { state.view = null; render(); }
  goTo(localStorage.getItem("place"));
  showTogether();
}
function showTogether() {
  const count = party?.room.people.length || 0;
  $("together-toggle").classList.toggle("live", Boolean(party));
  $("together-count").textContent = count > 1 ? count : "";
  $("together-toggle").setAttribute("aria-label", party ? `Listening together, ${count} here` : "Listen together");
  const role = $("role");
  role.hidden = !party || count < 1;
  if (party) role.textContent = party.room.jam ? "In a Jam" : party.isDj ? "You're the DJ" : `${djName()} is the DJ`;
  showDj();
  $("stage").classList.toggle("led", following() && !party.room.jam);
}
function moodFromRoom() {
  if (!party) return;
  const { mood } = party.room;
  if (following()) goTo(mood.place);
  if (mood.bpm) Object.assign(tempo, { bpm: mood.bpm, beatAt: mood.beatAt });
  showTempo();
}

/** The DJ's side: tells the room what's on, whenever that isn't what they'd expect. */
function shareDeck(always = false) {
  if (!party?.isDj) return;
  const { view } = state;
  const uri = view?.demo ? `demo:${((state.demo % 4) + 4) % 4}` : view?.uri;
  if (!view || !isSong(uri)) { if (sent && view && !isSong(uri)) toast("Friends can't hear this one: it's only on your device."); if (sent) party.setDeck(null); sent = null; return; }
  const at = party.now() + (view.held ? 9000 : 0); // well after the hand should be done; the true moment follows
  const deck = { uri, playing: view.isPlaying, position: Math.round(estimateProgress(view, state.receivedAt, Date.now())), duration: view.durationMs, at };
  const same = sent && sent.uri === deck.uri && sent.playing === deck.playing && sent.held === Boolean(view.held)
    && Math.abs(deckPosition(sent, party.now()) - deckPosition(deck, party.now())) < (view.here || view.demo ? 700 : 2000);
  if (same && !always) return;
  sent = { ...deck, held: Boolean(view.held) };
  party.setDeck(deck);
}

/** Everyone else's side: does whatever it takes to match the DJ. */
async function keepUp({ now = false } = {}) {
  if (!following() || steppedOut || hold.on) return;
  const { deck } = party.room, clock = party.now();
  if (!deck) return;
  if (deck.uri.startsWith("demo:")) {
    const index = Number(deck.uri.slice(5)), waiting = deck.at > clock; // the DJ's hand is still at work
    if (state.view?.demo && state.demo === index && state.view.held && (waiting || Date.now() - state.receivedAt < 9000)) return; // and so is ours
    if (state.view?.demo && state.demo === index && state.view.isPlaying === deck.playing && Math.abs(estimateProgress(state.view, state.receivedAt, Date.now()) - deckPosition(deck, clock)) < 900) return;
    if (state.view?.here && state.view.isPlaying) web?.pause();
    const fresh = !state.view?.demo || state.demo !== index;
    state.demo = index;
    state.view = { ...demoView(index), isPlaying: deck.playing, progressMs: deckPosition(deck, clock), held: deck.playing && (waiting || fresh) && canHold() };
    state.receivedAt = Date.now();
    holdDemo();
    return render();
  }
  if (!spotify.isConnected()) {
    state.view = { id: deck.uri, uri: "", strange: true, title: "A record is playing", artist: `${djName()} put it on. Connect Spotify to hear it too.`, mainArtist: "", album: "", year: "", artwork: "", durationMs: deck.duration, progressMs: deckPosition(deck, clock), isPlaying: deck.playing };
    state.receivedAt = Date.now();
    return render();
  }
  const mine = state.view?.here ? { uri: state.view.uri, linked: state.view.linked, playing: state.view.isPlaying, position: estimateProgress(state.view, state.receivedAt, Date.now()) } : null;
  const todo = follow(deck, mine, { now: clock, asked: mine && asked.got === mine.uri ? asked.uri : undefined });
  if (!todo) return;
  if (todo.do === "play") {
    if (asked.uri === todo.uri && Date.now() - askedAt < 8000) return; // it's on its way
    asked = { uri: todo.uri, got: "" };
    askedAt = Date.now();
    hush();
    return here((player) => player.playSongs([todo.uri], todo.position));
  }
  if (!now && Date.now() - corrected < 3500) return; // let the last change settle
  corrected = Date.now();
  try {
    if (todo.do === "pause") return await web.pause();
    if (todo.do === "seek" || Math.abs(mine.position - todo.position) > 900) await web.seek(Math.round(todo.position + 120)); // a seek takes a moment
    if (todo.do === "resume") await web.resume();
  } catch (error) { report(error); }
}

/** In a Jam, the most wanted song goes on next. */
function playNextAsked() {
  const next = party?.isDj && party.room.jam && nextAsked(party.room.asks);
  if (!next) return false;
  playAsked(next.uri);
  return true;
}
function playAsked(uri) {
  chosen = uri;
  party?.drop(uri);
  if (uri.startsWith("demo:")) return spotify.isConnected() ? toast("That one is only for show.") : showDemo(Number(uri.slice(5)));
  if (!spotify.isConnected()) return toast("Connect Spotify to play what friends ask for.");
  hush();
  here((player) => player.playSongs([uri]));
}
const songs = new Map();
function songOf(uri) {
  if (uri.startsWith("demo:")) { const { title, artist, artwork } = demoView(Number(uri.slice(5))); return Promise.resolve({ title, by: artist, picture: artwork }); }
  if (!spotify.isConnected()) return null;
  if (!songs.has(uri)) songs.set(uri, library.song(uri).catch((error) => { songs.delete(uri); throw error; }));
  return songs.get(uri);
}

async function openRoom() {
  try {
    room = await createRoom($("room"), {
      reducedMotion: still.matches,
      place, player,
      // Keep the lettering lined up with the sleeve in the photograph.
      onView(view) {
        const { layout, geometry, toScreen } = view;
        lastView = view;
        stage?.setView(view);
        surprises?.setView(view);
        gear?.setView(view);
        const [lampX, lampY] = toScreen(view.lamp), reach = toScreen([layout === "tall" ? 0.11 : 0.062, 0])[0] - toScreen([0, 0])[0];
        Object.assign($("lamp-switch").style, { left: `${lampX - reach / 2}px`, top: `${lampY - reach * 0.8}px`, width: `${reach}px`, height: `${reach * 1.9}px` });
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
        const at = place.id === "home" ? [0.490, 0.194, 0.722, 0.450] : [0.472, 0.158, 0.738, 0.452]; // at home another picture hangs just above
        const [screenLeft, screenTop] = toScreen(at.slice(0, 2)), [screenRight, screenBottom] = toScreen(at.slice(2));
        for (const [name, value] of Object.entries({ left: screenLeft, top: screenTop, width: screenRight - screenLeft, height: screenBottom - screenTop, foot: toScreen([0, 0.572])[1] })) style.setProperty(`--screen-${name}`, `${value}px`);
        fitScreen(layout, screenTop, screenRight - screenLeft);
        // In the tall photograph the lyrics go on the front of the ledge, from its top edge to the record.
        if (layout === "tall") style.setProperty("--ledge-size", `${Math.min(30, (recordTop - toScreen([0, 0.526])[1]) / 2.9)}px`);
        lyrics.index = null; // Lines may wrap differently at the new size.
        drawLyrics();
      }
    });
    changeRecord = createChanger({ room, stage: () => stage, machine: () => gear?.machine, canPerform, onDown: needleDown, sound: (name) => sounds.play(name) });
    room.setLamp(lampOn ? 1 : 0);
    room.setWeather(weatherOn);
    room.setRain($("rain-on").checked);
    await openStage();
    if (earsOn) lineIn(true, 0);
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
  web?.stop();
  web = null;
  crate.clear();
  state.view = null;
  render();
  showConnection();
}

/** locked: signed in, but Spotify turns this account away until it's on the app's list. */
function setLocked(locked) {
  if (locked === Boolean(state.locked)) return;
  state.locked = locked;
  if (locked) { web?.stop(); web = null; }
  render();
  showConnection();
  if (!locked) startWebPlayer();
}

async function poll() {
  clearTimeout(pollTimer);
  if (!spotify.isConnected()) {
    if (state.view && !state.view.demo) showSignedOut();
    return;
  }
  if (state.view?.here || (following() && !steppedOut)) return; // The player in this page reports for itself.
  const mine = ++generation;
  let retryAfter = 0;
  try {
    const data = await spotify.api("/me/player/currently-playing");
    if (mine !== generation) return;
    lastError = "";
    setLocked(false);
    state.view = toView(data);
    state.receivedAt = Date.now();
    render();
  } catch (error) {
    if (mine !== generation) return;
    if (error.reason === "NOT_LISTED") setLocked(true); else report(error);
    if (error.status === 429) retryAfter = error.retryAfter || 10;
    if (error.status === 403) retryAfter = 60;
  }
  if (!spotify.isConnected()) return showSignedOut();
  showConnection();
  pollTimer = setTimeout(poll, nextPollDelay(state.view, { hidden: document.hidden, retryAfter }));
}

/* ---------- Playing in this page ---------- */

let web = null;
let volume = Math.min(1, Math.max(0, Number(localStorage.getItem("volume") ?? 0.7) || 0));

function startWebPlayer() {
  if (web || state.locked || !spotify.isConnected()) return;
  web = createWebPlayer({
    spotify, volume,
    onReady: () => {},
    onProblem: toast,
    onState(player) {
      let view = viewFromPlayer(player);
      if (!view && !state.view?.here) return;
      if (view) {
        const record = recordKey(view), fresh = record !== lastRecord;
        lastRecord = record;
        if (asked && !asked.got && Date.now() - askedAt < 8000 && fresh) asked.got = view.uri;
        if (fresh && chosen !== view.uri && lastRecord && view.isPlaying && state.view?.here && playNextAsked()) return; // the Jam has other ideas
        if (fresh) chosen = "";
        if (view.isPlaying && canHold() && (fresh || (hold.on && record === hold.key))) { if (fresh || !hold.on) holdFor(view); else if (!hold.ending) web.pause(); }
        // Its own list ran out: carry on with what friends have asked for.
        if (!fresh && !hold.on && !view.isPlaying && view.progressMs === 0 && state.view?.isPlaying && playNextAsked()) return;
        if (hold.on && record === hold.key) view = { ...view, held: true, progressMs: 0, isPlaying: hold.resume };
      } else lastRecord = "";
      generation++; // Whatever a poll was about to say is out of date.
      clearTimeout(pollTimer);
      state.view = view;
      state.receivedAt = Date.now();
      render();
      if (view) keepUp();
      if (!view) pollTimer = setTimeout(poll, 800); // It moved to another device; follow it there.
    }
  });
  web.start();
}

/** Runs something on the player here, with any trouble shown to the listener. */
async function here(action) {
  if (state.locked) { openDrawer("settings-drawer"); return false; }
  if (!web) startWebPlayer();
  web.unlock();
  try { await action(web); return true; } catch (error) {
    toast(errorMessage(error));
    if (!spotify.isConnected()) showSignedOut();
    return false;
  }
}

/** Carries on here with the last thing played. With nothing to carry on, opens the crate. */
async function resumeHere() {
  await here(async (player) => {
    try { await player.takeOver(); } catch (error) {
      if (error.status !== 404) throw error;
      return openCrate();
    }
    setTimeout(() => { if (spotify.isConnected() && !state.view) { toast("Choose a record to play."); openCrate(); } }, 4000);
  });
}

async function playFromCrate({ record, song, songs }) {
  const one = song || songs?.[0];
  if (party && (following() || (party.room.jam && state.view?.isPlaying))) {
    if (!one) return toast("Open the record and pick one song.");
    party.ask(one);
    return toast(party.room.jam ? "Added. Friends can vote for it." : `Asked ${djName()} for it.`);
  }
  hush();
  if (one) chosen = one;
  const played = await here((player) => (songs ? player.playSongs(songs) : player.playRecord(record, song)));
  if (played) closeDrawers(); // so the hand can be seen at work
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

let clicks = 0; // presses of play that wait for the laptop's pointer to get there
/** On the laptop, the pointer goes to its own play button first; everywhere else, play is play. */
function pressPlay() {
  if (clicks) { clicks++; return; } // pressed again before it got there: two presses undo each other
  const laptop = gear?.machine?.click ? gear.machine : null;
  if (!state.view) gear?.aim("play");
  if (!laptop || !state.view || state.view.strange || hold.on || following() || !canPerform() || stage.busy) return togglePlayback();
  web?.unlock(); // a browser only allows sound straight from a press
  clicks = 1;
  const act = () => { const odd = clicks % 2; clicks = 0; if (odd) togglePlayback(); };
  stage.alone(() => laptop.click("play", act, { swift: true })).catch((error) => console.error(error)).finally(() => { if (clicks) act(); });
}
function togglePlayback() {
  if (following()) {
    if (state.view?.strange) return connect();
    if (state.view?.isPlaying && !steppedOut) {
      steppedOut = true;
      toast("Paused for you only. Press play to catch up.");
      if (state.view.here) return here((player) => (hold.on ? (hold.resume = false) : player.pause()));
      state.view = { ...state.view, isPlaying: false, progressMs: estimateProgress(state.view, state.receivedAt, Date.now()) };
      state.receivedAt = Date.now();
      return render();
    }
    steppedOut = false;
    asked = "";
    web?.unlock();
    if (hold.on) hold.resume = true;
    if (!party.room.deck) toast(`Waiting for ${djName()} to put something on.`);
    return keepUp({ now: true });
  }
  if (!spotify.isConnected()) {
    if (!state.view) {
      toast("Just spinning for show. Connect Spotify to hear your music.");
      return showDemo(state.demo);
    }
    state.view = { ...state.view, progressMs: estimateProgress(state.view, state.receivedAt, Date.now()), isPlaying: !state.view.isPlaying };
    state.receivedAt = Date.now();
    return render();
  }
  if (hold.on) { // the hand hasn't finished: remember what's wanted once it has
    hold.resume = !hold.resume;
    state.view = { ...state.view, isPlaying: hold.resume };
    web?.unlock();
    return render();
  }
  if (state.view?.here) return here((player) => player.toggle());
  if (state.view?.isPlaying) return command("/me/player/pause", "PUT", { isPlaying: false });
  resumeHere();
}

function showDemo(index) {
  state.demo = index;
  state.view = { ...demoView(index), held: canHold() };
  state.receivedAt = Date.now();
  holdDemo();
  render();
}
/** The show records wait for the hand too. */
function holdDemo() {
  clearTimeout(hold.demo);
  if (state.view.held) hold.demo = setTimeout(startDemo, 14000);
}
function startDemo() {
  clearTimeout(hold.demo);
  if (!state.view?.demo || !state.view.held) return;
  state.view = { ...state.view, held: false };
  state.receivedAt = Date.now();
  render();
}

function skip(direction) {
  gear?.aim(direction);
  if (following()) return party.room.jam && direction === "next" ? party.skip() : toast(party.room.jam ? "In a Jam, you can only skip ahead." : `${djName()} chooses the records. Ask for one from Records.`);
  if (direction === "next" && playNextAsked()) return;
  if (!spotify.isConnected()) return showDemo(state.demo + (direction === "next" ? 1 : -1));
  if (state.view?.here) { hush(); return here((player) => player[direction]()); }
  command(`/me/player/${direction}`, "POST");
}

const drawers = ["settings-drawer", "crate", "places-drawer", "together", "friends-drawer"];
let openedFrom = null;
function openDrawer(id) {
  if (!$(id).inert) return;
  closeDrawers();
  openedFrom = document.activeElement;
  $(id).classList.add("open");
  $(id).inert = false;
  // The room and the chat can be seen side by side; the others need full attention.
  $("drawer-backdrop").classList.toggle("show", id !== "together");
  document.body.classList.toggle("beside", id === "together");
}
function closeDrawers() {
  for (const id of drawers) {
    $(id).classList.remove("open");
    $(id).inert = true;
  }
  $("drawer-backdrop").classList.remove("show");
  document.body.classList.remove("beside");
  openedFrom?.focus?.({ preventScroll: true });
  openedFrom = null;
}
function openCrate() {
  if (!spotify.isConnected()) return connect();
  openDrawer("crate");
  crate.open();
  if (matchMedia("(pointer: fine)").matches) $("crate-search").focus();
}

const library = createLibrary((path) => spotify.api(path));
const crate = createCrate({ root: $("crate"), library, onPlay: playFromCrate });

const panel = createPartyPanel({
  root: $("together"),
  name: () => me.name,
  act: {
    me: () => me.id,
    start: (name) => joinRoom(newRoomCode(), name), join: joinRoom, leave: () => leaveRoom(),
    link: (code) => `${location.origin}${location.pathname}#room=${code}`,
    say: (words) => party?.say(words), ask: (uri) => party?.ask(uri), vote: (uri) => party?.vote(uri), drop: (uri) => party?.drop(uri),
    hand: (id) => party?.hand(id), setJam: (on) => party?.setJam(on), play: playAsked, songOf
  },
  onUnread(count, entry) {
    $("together-toggle").classList.toggle("unread", count > 0);
    if (entry) bubble(entry);
  }
});
/** What a friend says floats up beside the record when the chat is closed. */
function bubble({ from, name, text: words }) {
  const line = document.createElement("button"), who = document.createElement("span");
  line.type = "button";
  line.className = "bubble";
  who.textContent = name;
  who.style.color = hueOf(from);
  line.append(who, words);
  line.addEventListener("click", openTogether);
  $("bubbles").append(line);
  while ($("bubbles").children.length > 3) $("bubbles").firstElementChild.remove();
  setTimeout(() => line.classList.add("gone"), 6500);
  setTimeout(() => line.remove(), 7000);
}
function openTogether() { openDrawer("together"); panel.opened(); }

/* ---------- Friends, and an account to keep them in ---------- */

const account = createAccount({
  url: config.supabaseUrl, key: config.supabaseKey, redirectUri: new URL(".", location.origin + location.pathname).href,
  fetch: (...args) => window.fetch(...args), storage: localStorage, lock: (task) => (navigator.locks ? navigator.locks.request("account-refresh", task) : task()),
  on: { change: accountChanged }
});
const friendsOn = () => localStorage.getItem("friends-on") !== "off";
const friends = createFriends({
  me: { ...identity(localStorage), name: me.name }, network, storage: localStorage,
  on: {
    change() { friendsPanel?.change(); showFriends(); if (account.user) account.saveSoon({ friends: friends.snapshot() }); },
    request: ({ name }) => toast(`${name} would like to be friends.`),
    invite: ({ name }) => toast(`${name} has asked you to listen along.`)
  }
});
const friendsPanel = createFriendsPanel({
  root: $("friends-body"), friends, account,
  act: {
    room: () => party?.code || null, join: (code) => joinRoom(code, me.name || friends.me.name || "Guest"),
    start() { const code = newRoomCode(); joinRoom(code, me.name || friends.me.name || "Host"); return code; },
    people: () => party?.room.people || [], link: (code) => `${location.origin}${location.pathname}#friend=${code}`,
    rename(name) { me.name = name; localStorage.setItem("room-name", name); friends.rename(name); }, toast,
    setOn(on) { localStorage.setItem("friends-on", on ? "on" : "off"); if (on) friends.start(); else friends.stop(); }, isOn: friendsOn
  }
});
function showFriends() {
  const waiting = friends.requests.length + friends.invites.length;
  $("friends-count").textContent = waiting || "";
  $("friends-toggle").setAttribute("aria-label", waiting ? `Friends and account, ${waiting} waiting` : "Friends and account");
}
let restored = "";
/** Signed in: the room comes back the way it was left, on any computer. */
async function accountChanged() {
  friendsPanel?.change();
  if (!account?.user) { restored = ""; return; }
  if (restored === account.user.id) return;
  restored = account.user.id;
  try {
    const profile = await account.profile();
    if (!profile) return account.saveSoon({ name: me.name, place: place.id, player, friends: friends.snapshot() }); // the first time
    if (profile.friends) friends.restore(profile.friends);
    if (profile.name) { me.name = profile.name; localStorage.setItem("room-name", me.name); friends.rename(me.name); }
    if (PLACE_IDS.includes(profile.place) && !following()) choosePlace(profile.place);
    if (profile.player) choosePlayer(playerNamed(profile.player));
  } catch (error) { console.warn(error); restored = ""; }
}

/* ---------- The screen ---------- */

const screen = createScreen({ root: $("screen"), still: () => still.matches, onWatch: pauseForVideo });
$("watch-link").addEventListener("click", pauseForVideo);
/** The video has the song in it, so this one stops. */
function pauseForVideo() { if (state.view?.isPlaying) togglePlayback(); }
let screenOn = true, screenFits = false;
/** It needs clear space above the record, which a phone hasn't got. */
function fitScreen(layout, top, width) {
  screenFits = layout !== "tall" && top > 58 && width > 230;
  showScreen();
}
function showScreen() {
  const on = screenOn && screenFits && player !== "laptop"; // the laptop is a screen already
  $("screen").hidden = !on;
  $("stage").classList.toggle("screened", on);
  if (on) screen.wake();
  lyrics.index = null;
  drawLyrics();
}

/* ---------- Rhythm ---------- */

const tempo = (() => { try { return { bpm: 0, beatAt: 0, ...JSON.parse(localStorage.getItem("tempo")) }; } catch { return { bpm: 0, beatAt: 0 }; } })();
const lights = createLights({
  canvas: $("graph"), room: () => room, still: () => still.matches,
  now: () => (party ? party.now() : Date.now()), tempo: () => tempo,
  playing: () => Boolean(state.view?.isPlaying && !state.view.held)
});
// Without its sounds the room is only quieter, so nothing else waits on them.
const sounds = await import("./sounds.js").then((all) => all.createSounds({ storage: localStorage })).catch((error) => {
  console.warn("No sounds:", error);
  return new Proxy({}, { get: (_, name) => (name === "then" ? undefined : () => {}) });
});
/** The room may only be heard while no Spotify song can be. */
function hearRoom() {
  const { view } = state, spotifyOn = Boolean(view && !view.demo && !view.strange && view.isPlaying && !view.held);
  sounds.setAllowed(!spotifyOn);
  sounds.setRunning(Boolean(view?.isPlaying && !view.held));
}
const wantsShow = () => { const kept = localStorage.getItem("dj-lights"); return kept ? kept === "on" : Boolean(party && !party.room.jam); };
function showDj() { const on = wantsShow(); $("dj-on").checked = on; lights.show = on; sounds.setBass(on); }
let weatherOn = true;
const setting = (id, key, apply) => {
  $(id).checked = localStorage.getItem(key) !== "off";
  $(id).addEventListener("change", () => { localStorage.setItem(key, $(id).checked ? "on" : "off"); apply($(id).checked); });
  apply($(id).checked);
};
function showTempo() { $("tempo").textContent = lights.listening ? "Listening" : `${tempo.bpm || RESTING} beats a minute`; }
function tapBeat() {
  $("tap").classList.remove("hit");
  void $("tap").offsetWidth; // so the little knock can start again
  $("tap").classList.add("hit");
  if (following()) return toast(`${djName()} sets the beat for everyone.`);
  const found = lights.tap();
  if (!found) { $("tempo").textContent = "Keep tapping…"; return; }
  Object.assign(tempo, found);
  localStorage.setItem("tempo", JSON.stringify(tempo));
  party?.setMood(tempo);
  showTempo();
}
async function toggleEar() {
  const on = !lights.listening;
  try { await lights.listen(on); } catch {
    toast("The microphone is off for this page. Allow it in your browser to use this.");
  }
  $("ear").setAttribute("aria-pressed", lights.listening);
  $("ear").textContent = lights.listening ? "Stop listening" : "Listen with the microphone";
  $("tap").disabled = lights.listening;
  showTempo();
}
for (const each of PLACES) {
  const card = document.createElement("button"), picture = document.createElement("img"), name = document.createElement("span");
  card.type = "button";
  card.dataset.place = each.id;
  Object.assign(picture, { src: `room/${each.folder}card.webp`, alt: "", loading: "lazy", width: 320, height: 200 });
  name.textContent = each.name;
  card.append(picture, name);
  card.addEventListener("click", () => choosePlace(each.id));
  $("places").append(card);
}
for (const each of PLAYERS) {
  const card = document.createElement("button"), picture = document.createElement("img"), name = document.createElement("span"), small = document.createElement("small");
  card.type = "button";
  card.dataset.player = each.id;
  Object.assign(picture, { src: `room/players/${each.id}.webp`, alt: "", loading: "lazy", width: 320, height: 200 });
  name.textContent = each.name;
  small.textContent = each.about;
  name.append(small);
  card.append(picture, name);
  card.addEventListener("click", () => choosePlayer(each.id));
  $("players").append(card);
}

async function connect() {
  if (!config.spotifyClientId) {
    toast("This copy of the room has no Spotify Client ID yet. The README has the steps.");
    openDrawer("settings-drawer");
    return;
  }
  location.href = await spotify.loginUrl();
}

/** Anyone with Premium can use a free Spotify app of their own, and so needn't be on anybody's list. */
function useOwnApp(event) {
  event.preventDefault();
  const id = $("own-app").value.trim().toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(id)) { $("own-app-problem").textContent = "A Client ID is 32 letters and numbers. Copy it from your app's page. Don't paste the client secret."; return; }
  spotify.signOut();
  localStorage.setItem("own-client-id", id);
  location.reload();
}
function useSiteApp() {
  spotify.signOut();
  localStorage.removeItem("own-client-id");
  location.reload();
}

function disconnect() {
  state.locked = false;
  spotify.signOut();
  showSignedOut();
  toast("Disconnected. Spotify is no longer linked to this browser.");
}

$("play").addEventListener("click", pressPlay);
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
  if (state.view.here || state.view.demo) {
    state.view = { ...state.view, progressMs: position };
    state.receivedAt = Date.now();
    render();
    if (state.view.here) here((player) => player.seek(position));
    return;
  }
  command(`/me/player/seek?position_ms=${position}`, "PUT", { progressMs: position });
});
$("seek").addEventListener("blur", () => { state.scrubbing = false; });

$("lyrics-toggle").addEventListener("click", toggleLyrics);
$("lyrics-toggle").setAttribute("aria-pressed", lyrics.on);
$("spotify-connect").addEventListener("click", connect);
$("spotify-connect-drawer").addEventListener("click", connect);
$("spotify-disconnect").addEventListener("click", disconnect);
$("crate-toggle").addEventListener("click", openCrate);
$("play-here").addEventListener("click", resumeHere);
$("shuffle").addEventListener("click", () => here((player) => player.setShuffle(!state.view.shuffle)));
$("repeat").addEventListener("click", () => here((player) => player.setRepeat((state.view.repeat + 1) % 3)));
$("volume").value = volume * 100;
$("volume").style.setProperty("--progress", `${volume * 100}%`);
$("volume").addEventListener("input", () => {
  volume = $("volume").value / 100;
  localStorage.setItem("volume", volume);
  $("volume").style.setProperty("--progress", `${volume * 100}%`);
  web?.setVolume(volume);
});
$("surprises-toggle").checked = surprisesOn();
$("surprises-toggle").addEventListener("change", toggleSurprises);
$("together-toggle").addEventListener("click", () => ($("together").inert ? openTogether() : closeDrawers()));
$("get-in").addEventListener("click", () => openDrawer("settings-drawer"));
$("own-app-form").addEventListener("submit", useOwnApp);
$("own-app-reset").addEventListener("click", useSiteApp);
$("own-app").value = ownId;
$("own-app-address").textContent = config.spotifyRedirectUri;
$("role").addEventListener("click", openTogether);
$("places-toggle").addEventListener("click", () => openDrawer("places-drawer"));
setting("lights-on", "lights", (on) => { lights.lights = on; });
setting("screen-on", "screen", (on) => { screenOn = on; showScreen(); });
setting("graph-on", "graph", (on) => { lights.graph = on; });
setting("weather-on", "weather", (on) => { weatherOn = on; room?.setWeather(on); });
setting("sounds-on", "sounds", (on) => sounds.setOn(on));
$("sounds-volume").value = Number(localStorage.getItem("sounds-volume") ?? 60);
function setSounds() { const level = Number($("sounds-volume").value); $("sounds-volume").style.setProperty("--progress", `${level}%`); localStorage.setItem("sounds-volume", level); sounds.setVolume(level / 100); }
$("sounds-volume").addEventListener("input", setSounds);
setSounds();
$("rain-on").checked = localStorage.getItem("rain") === "on";
function setRain() { const on = $("rain-on").checked; localStorage.setItem("rain", on ? "on" : "off"); room?.setRain(on); sounds.setRain?.(on); }
$("rain-on").addEventListener("change", setRain);
sounds.setRain?.($("rain-on").checked);
$("friends-toggle").addEventListener("click", () => { openDrawer("friends-drawer"); friendsPanel.change(); });
$("lamp-on").addEventListener("change", () => switchLamp($("lamp-on").checked));
$("lamp-switch").addEventListener("click", () => switchLamp());
$("dj-on").addEventListener("change", () => { localStorage.setItem("dj-lights", $("dj-on").checked ? "on" : "off"); showDj(); });
$("ears-on").addEventListener("change", () => switchEars($("ears-on").checked));
$("ears-toggle").addEventListener("click", () => switchEars());
$("immerse").addEventListener("click", () => immerse());
$("immerse-drawer").addEventListener("click", () => immerse());
for (const kind of ["pointerdown", "keydown"]) addEventListener(kind, () => sounds.unlock(), { passive: true });
$("tap").addEventListener("click", tapBeat);
$("ear").addEventListener("click", toggleEar);
$("lyrics-switch").addEventListener("change", toggleLyrics);
$("lyrics-switch").checked = lyrics.on;
$("settings-toggle").addEventListener("click", () => openDrawer("settings-drawer"));
document.querySelectorAll(".drawer-close").forEach((button) => button.addEventListener("click", closeDrawers));
$("drawer-backdrop").addEventListener("click", closeDrawers);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") return closeDrawers();
  if (event.target.closest("input, button, a, textarea") || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === " ") { event.preventDefault(); pressPlay(); }
  if (event.key === "ArrowRight") skip("next");
  if (event.key === "ArrowLeft") skip("previous");
  if (event.key.toLowerCase() === "b") tapBeat();
  if (event.key.toLowerCase() === "l") switchLamp();
  if (event.key.toLowerCase() === "e") switchEars();
  if (event.key.toLowerCase() === "f") immerse();
  if (event.key === "/") { event.preventDefault(); openCrate(); }
});
document.addEventListener("visibilitychange", () => { if (document.hidden) { letGo(); startDemo(); } else { poll(); keepUp({ now: true }); room?.setLight({}); } });
setInterval(() => {
  if (!state.view?.isPlaying) return;
  if (state.view.demo && !following() && estimateProgress(state.view, state.receivedAt, Date.now()) >= state.view.durationMs) return skip("next");
  drawProgress();
}, 500);
setInterval(() => {
  if (!state.view?.isPlaying) return;
  drawLyrics();
  // The song is about to end: keep the next one's first notes for after the hand.
  const left = state.view.durationMs - estimateProgress(state.view, state.receivedAt, Date.now());
  if (state.view.here && !hold.on && state.view.repeat !== 2 && left < 190 && left > 0) hush();
}, 100);
setInterval(() => { shareDeck(); keepUp(); }, 1000);

/* ---------- Start ---------- */

try {
  if (await spotify.finishLogin(location.search)) toast("Spotify connected.");
} catch (error) {
  toast(errorMessage(error));
}
if (location.search) history.replaceState({}, "", location.pathname + location.hash);
const invited = cleanCode(new URLSearchParams(location.hash.slice(1)).get("room"));
const before = cleanCode(sessionStorage.getItem("room"));
dressPage();
dressPlayer();
showLamp();
showEars();
showDj();
showTempo();
showConnection();
render();
if (before && me.name && (!invited || invited === before)) joinRoom(before, me.name); // back from signing in, or reloaded
else if (invited) { panel.invite(invited); openTogether(); }
addEventListener("hashchange", () => {
  const code = cleanCode(new URLSearchParams(location.hash.slice(1)).get("room"));
  if (code && code !== party?.code) { if (party) leaveRoom(); panel.invite(code); openTogether(); }
});
addEventListener("storage", (event) => { if (event.key === "friends") friends.reload(); });
if (friendsOn()) friends.start();
showFriends();
try { if (await account.finishLink(location.hash)) toast("You're signed in."); } catch (error) { toast(error.message); }
if (/access_token|error_description/.test(location.hash)) history.replaceState({}, "", location.pathname);
else accountChanged();
const friendCode = new URLSearchParams(location.hash.slice(1)).get("friend");
if (friendCode) {
  history.replaceState({}, "", location.pathname);
  openDrawer("friends-drawer");
  const came = friends.addByCode(friendCode);
  toast(came === "asked" ? "Friend request sent. They'll see it when they're next here." : came === "already" ? "You're friends already." : came === "accepted" ? "You're friends now." : "That friend link doesn't work.");
}
poll();
startWebPlayer();
openRoom();
