// Turns this page into a Spotify player of its own (Web Playback SDK), so no other
// Spotify app has to be open. Listening this way needs Spotify Premium.

const SDK = "https://sdk.scdn.co/spotify-player.js";
const REPEAT = ["off", "context", "track"];

function loadSdk() {
  if (window.Spotify?.Player) return Promise.resolve();
  return new Promise((resolve, reject) => {
    window.onSpotifyWebPlaybackSDKReady = resolve;
    const script = document.createElement("script");
    script.src = SDK;
    script.onerror = () => reject(new Error("Spotify's player could not load. A content blocker may be stopping it."));
    document.head.append(script);
  });
}

/** onState: the player's state, or null once music moves to another device. */
export function createWebPlayer({ spotify, volume, onState, onReady, onProblem }) {
  let player = null, device = null, starting = null, stopped = false;
  let announce;
  let ready = new Promise((resolve) => { announce = resolve; });

  function start() {
    starting ||= (async () => {
      await loadSdk();
      if (stopped) return;
      player = new window.Spotify.Player({
        name: "The Vinyl Room",
        volume,
        enableMediaSession: true,
        getOAuthToken: (give) => spotify.token().then(give, () => onProblem("Your Spotify session ended. Please connect again."))
      });
      player.addListener("ready", ({ device_id }) => { device = device_id; announce(); onReady(); });
      player.addListener("not_ready", () => { device = null; ready = new Promise((resolve) => { announce = resolve; }); });
      player.addListener("player_state_changed", onState);
      player.addListener("autoplay_failed", () => onProblem("Your browser held the music back. Press play."));
      player.addListener("initialization_error", () => onProblem("This browser can't play Spotify. Try Chrome, Edge, Firefox or Safari."));
      player.addListener("authentication_error", () => onProblem("Spotify needs you to connect again to play music here."));
      player.addListener("account_error", () => onProblem("Listening here needs Spotify Premium."));
      player.addListener("playback_error", () => onProblem("Spotify couldn't play that one. Try another."));
      if (!(await player.connect())) onProblem("Couldn't start the player. Reload the page to try again.");
    })().catch((error) => { starting = null; onProblem(error.message); });
    return starting;
  }

  /** Runs a request against this page's device, giving a brand-new one time to be recognised. */
  async function here(request) {
    if (!device) {
      start();
      const late = new Promise((_, reject) => setTimeout(() => reject(new Error("The player is still getting ready. Try again in a moment.")), 10000));
      await Promise.race([ready, late]);
    }
    for (let tries = 0; ; tries++) {
      try { return await request(device); } catch (error) {
        if (error.status !== 404 || error.reason === "NO_ACTIVE_DEVICE" || tries === 2) throw error;
        await new Promise((resolve) => setTimeout(resolve, 900));
      }
    }
  }
  const play = (body) => here((id) => spotify.api(`/me/player/play?device_id=${encodeURIComponent(id)}`, "PUT", body));

  return {
    start,
    get ready() { return Boolean(device); },
    /** Browsers only allow sound after a click; call this from one. */
    unlock: () => player?.activateElement(),
    /** Carries on here with whatever was last playing, on any device. */
    takeOver: () => here((id) => spotify.api("/me/player", "PUT", { device_ids: [id], play: true })),
    playRecord: (uri, trackUri) => play({ context_uri: uri, ...(trackUri && { offset: { uri: trackUri } }) }),
    playSongs: (uris, from = 0) => play({ uris, ...(from && { position_ms: Math.round(from) }) }),
    pause: () => player?.pause(),
    resume: () => player?.resume(),
    toggle: () => player.togglePlay(),
    next: () => player.nextTrack(),
    previous: () => player.previousTrack(),
    seek: (ms) => player.seek(ms),
    setVolume: (level) => player?.setVolume(level),
    setShuffle: (on) => here((id) => spotify.api(`/me/player/shuffle?state=${on}&device_id=${encodeURIComponent(id)}`, "PUT")),
    setRepeat: (mode) => here((id) => spotify.api(`/me/player/repeat?state=${REPEAT[mode]}&device_id=${encodeURIComponent(id)}`, "PUT")),
    stop() { stopped = true; player?.disconnect(); player = device = null; }
  };
}
