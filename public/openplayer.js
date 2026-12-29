// Spotify's own player card (the iFrame API), driven by this page. It needs no Client ID, no approval and no
// sign-in here. People who are logged in to Spotify in the same browser hear whole songs; others hear previews.
// It has the same buttons as webplayer.js, so the rest of the page needn't know which one is playing.
import { kindOf, kindName } from "./shelf.js";

const API = "https://open.spotify.com/embed/iframe-api/v1";
const CLIP = 30500; // milliseconds; a preview is never longer

let loading = null;
function loadApi() {
  loading ||= new Promise((resolve, reject) => {
    window.onSpotifyIframeApiReady = resolve;
    const script = document.createElement("script");
    script.src = API;
    script.async = true;
    script.onerror = () => { loading = null; script.remove(); reject(new Error("Spotify's player could not load. A content blocker may be stopping it.")); };
    document.head.append(script);
  });
  return loading;
}

/** look(uri): its title and cover. onState: the same kind of view player.js makes. onEnd: the record has run out. */
export function createOpenPlayer({ mount, look, onState, onEnd = () => {}, onProblem = () => {}, load = loadApi, now = Date.now, timers = globalThis }) {
  let card = null, isReady = null, sayReady = null;
  let record = null, song = null, count = 0, visit = 0;
  let wanted = false, asking = false, cancelled = false, live = false, playing = false, waiting = false;
  let position = 0, duration = 0, at = 0, startAt = 0, slow = 0, ending = 0, ended = false;

  const awaitReady = () => { isReady = new Promise((resolve) => { sayReady = resolve; }); timers.setTimeout(sayReady, 8000); };
  const place = () => (playing ? Math.min(duration || Infinity, position + now() - at) : position);

  function view() {
    const alone = ["track", "episode"].includes(kindOf(record.uri)), known = song?.info;
    return {
      id: song?.uri || record.uri, uri: song?.uri || (alone ? record.uri : ""), linked: record.uri,
      title: known?.title || record.title, artist: alone ? "On Spotify" : known ? `From ${record.title}` : `${kindName(record.uri)} on Spotify`,
      mainArtist: "", album: record.title, year: "",
      artwork: (count ? known : null)?.picture || record.picture,
      cover: known?.picture || (alone ? record.picture : ""), // the song's own, where artwork may be the playlist's
      durationMs: duration, progressMs: place(), isPlaying: live ? playing : wanted,
      here: true, open: true, pending: !live, silent: !live || waiting, clip: duration > 0 && duration <= CLIP, shuffle: false, repeat: 0,
      // A record keeps this from being put on until its first song is over, though the song's own name comes later
      pressing: count ? song.uri : record.uri
    };
  }
  const tell = () => { if (record) onState(view()); };

  /** Asks for sound. If the browser won't allow it yet, the card itself can still be pressed. */
  function begin() {
    asking = true; cancelled = false;
    timers.clearTimeout(slow);
    slow = timers.setTimeout(() => {
      if (live || !asking) return;
      asking = wanted = false;
      tell();
      onProblem("Your browser held the music back. Press play on the Spotify card here.");
    }, 7000);
    card.play();
  }

  async function started(uri) {
    timers.clearTimeout(slow); timers.clearTimeout(ending);
    ended = false;
    if (!record || !uri) return;
    const first = !live;
    live = playing = wanted = true;
    at = now();
    if (first) {
      const stop = asking && cancelled;
      asking = false;
      if (startAt) { card.seek(Math.round(startAt / 1000)); position = startAt; startAt = 0; }
      if (stop) { playing = wanted = false; card.pause(); }
    }
    if (song?.uri === uri) return tell();
    const mine = visit, next = { uri, info: null };
    if (song) { count++; position = 0; }
    song = next;
    try { next.info = await look(uri); } catch { next.info = { title: "A song on Spotify", picture: "" }; }
    if (mine === visit && song === next) tell();
  }

  function heard({ isPaused, isBuffering, position: spot = 0, duration: length = 0, playingURI: uri }) {
    if (!record || !live) return;
    if (uri && song && uri !== song.uri) { started(uri); return; }
    const before = place(), was = playing, long = duration, stuck = waiting;
    waiting = Boolean(isBuffering);
    playing = !isPaused;
    if (length) duration = length;
    position = spot; at = now();
    wanted = playing;
    // Stopped at the very end, or put back to the start from there
    if (was && !playing && duration && (spot >= duration - 500 || (spot < 500 && before > duration - 2500))) {
      ended = true;
      timers.clearTimeout(ending);
      ending = timers.setTimeout(() => { if (ended && !playing) onEnd(); }, 1800); // unless its own next song starts
    } else if (playing) ended = false;
    if (song?.info && (was !== playing || stuck !== waiting || long !== duration || Math.abs(before - spot) > 700)) tell();
  }

  async function open(uri) {
    if (card) { awaitReady(); card.loadUri(uri); return isReady; }
    const api = await load();
    const spot = mount.ownerDocument.createElement("div");
    mount.replaceChildren(spot);
    awaitReady();
    await new Promise((resolve) => api.createController(spot, { uri, width: "100%", height: 80 }, (made) => {
      card = made;
      card.addListener("ready", () => sayReady());
      card.addListener("playback_started", ({ data }) => started(data?.playingURI));
      card.addListener("playback_update", ({ data }) => heard(data || {}));
      resolve();
    }));
    return isReady;
  }

  async function put(uri, from = 0) {
    const mine = ++visit;
    timers.clearTimeout(slow); timers.clearTimeout(ending);
    if (live) card.pause();
    live = playing = asking = ended = false;
    const found = await look(uri);
    if (mine !== visit) return;
    mount.hidden = false;
    await open(uri);
    if (mine !== visit) return;
    record = found; song = null; count = 0;
    position = duration = 0; startAt = from; wanted = true;
    tell(); // the page may ask for quiet here, until the hand is done
    if (wanted && !asking) begin();
  }

  return {
    open: true,
    start() {}, unlock() {}, setVolume() {}, setShuffle() {}, setRepeat() {}, // the card has none of these to give
    get record() { return record?.uri || ""; },
    get ended() { return ended; },
    playRecord: (uri, song) => put(song || uri),
    playSongs: ([uri], from = 0) => put(uri, from),
    pause() { wanted = false; if (live) card.pause(); else cancelled = true; },
    resume() { if (!record) return; wanted = true; if (live) card.resume(); else if (asking) cancelled = false; else begin(); },
    toggle() { if (live ? playing : wanted) this.pause(); else this.resume(); if (!live) tell(); },
    seek(ms) { if (!live) { startAt = ms; return; } card.seek(Math.round(ms / 1000)); position = ms; at = now(); },
    stop() {
      visit++;
      for (const timer of [slow, ending]) timers.clearTimeout(timer);
      card?.destroy();
      card = record = song = null;
      live = playing = wanted = asking = false;
      mount.replaceChildren();
      mount.hidden = true;
    }
  };
}
