// Pure playback logic: no DOM and no network, so it can be tested in Node.

export function formatTime(ms) {
  const seconds = Math.floor((ms || 0) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Turns Spotify's currently-playing response into what the page shows. */
export function toView(data) {
  const item = data?.item;
  if (!item) return null;
  return {
    id: item.id || item.uri || item.name,
    uri: item.uri || "",
    linked: item.linked_from?.uri || "", // the same song under the address it was asked for by
    title: item.name || "Unknown track",
    artist: (item.artists || []).map((a) => a.name).join(", ") || "Unknown artist",
    mainArtist: item.artists?.[0]?.name || "",
    album: item.album?.name || "",
    year: (item.album?.release_date || "").slice(0, 4),
    artwork: item.album?.images?.[0]?.url || "",
    durationMs: item.duration_ms || 0,
    progressMs: data.progress_ms || 0,
    isPlaying: Boolean(data.is_playing)
  };
}

/** The same, from the player running in this page. */
export function viewFromPlayer(state) {
  const item = state?.track_window?.current_track;
  if (!item) return null;
  const largest = [...(item.album?.images || [])].sort((a, b) => (b.width || 0) - (a.width || 0));
  return {
    ...toView({ item: { ...item, album: { ...item.album, images: largest }, duration_ms: state.duration }, progress_ms: state.position, is_playing: !state.paused }),
    here: true,
    shuffle: Boolean(state.shuffle),
    repeat: state.repeat_mode || 0
  };
}

/** Where the song should be now, between two checks with Spotify. */
export function estimateProgress(view, receivedAt, now) {
  if (!view) return 0;
  const elapsed = view.isPlaying && !view.held ? now - receivedAt : 0; // held: the hand is still at work
  return Math.min(view.durationMs, view.progressMs + elapsed);
}

/** Milliseconds to wait before asking Spotify again. */
export function nextPollDelay(view, { hidden = false, retryAfter = 0 } = {}) {
  if (retryAfter) return retryAfter * 1000;
  if (hidden) return 10000;
  if (!view) return 5000;
  const remaining = view.durationMs - view.progressMs;
  // Look again just after the song should end, so the next one appears quickly.
  if (view.isPlaying && remaining < 3000) return Math.max(500, remaining + 400);
  return 3000;
}

export function errorMessage(error) {
  const { status, reason } = error || {};
  if (reason === "NO_ACTIVE_DEVICE") return "Nothing is playing yet. Choose a record first.";
  if (reason === "PREMIUM_REQUIRED") return "Spotify Premium is needed to control playback.";
  if (status === 401) return "Your Spotify session ended. Please connect again.";
  if (reason === "NOT_LISTED") return "Spotify hasn't let this account in yet. Settings has two ways to fix it.";
  if (status === 403) return "Spotify doesn't allow that right now.";
  if (status === 429) return "Spotify asked us to wait a moment.";
  if (error?.name === "TypeError") return "Can't reach Spotify. Check your connection.";
  return error?.message || "Something went wrong with Spotify.";
}

/** The device to start music on when none is active: its id, or null. */
export function pickDevice(devices) {
  const usable = (devices || []).filter((device) => device.id && !device.is_restricted);
  return (usable.find((device) => device.is_active) || usable[0])?.id || null;
}
