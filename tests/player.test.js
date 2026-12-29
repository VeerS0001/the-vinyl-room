import test from "node:test";
import assert from "node:assert/strict";
import { formatTime, toView, viewFromPlayer, estimateProgress, nextPollDelay, errorMessage, pickDevice } from "../public/player.js";

const data = {
  is_playing: true,
  progress_ms: 30000,
  item: {
    id: "abc",
    name: "Blue in Green",
    duration_ms: 200000,
    artists: [{ name: "Miles Davis" }, { name: "Bill Evans" }],
    album: { name: "Kind of Blue", release_date: "1959-08-17", images: [{ url: "big.jpg" }, { url: "small.jpg" }] }
  }
};

test("formatTime pads seconds", () => {
  assert.equal(formatTime(65000), "1:05");
  assert.equal(formatTime(undefined), "0:00");
});

test("toView reads title, artists, artwork and year", () => {
  assert.deepEqual(toView(data), {
    id: "abc", uri: "", linked: "", title: "Blue in Green", artist: "Miles Davis, Bill Evans", mainArtist: "Miles Davis", album: "Kind of Blue",
    year: "1959", artwork: "big.jpg", durationMs: 200000, progressMs: 30000, isPlaying: true
  });
});

test("toView returns null when nothing is playing", () => {
  assert.equal(toView(null), null);
  assert.equal(toView({ item: null, is_playing: false }), null);
});

test("toView copes with a local file that has no artwork", () => {
  const view = toView({ item: { name: "Demo take", duration_ms: 1000, artists: [], album: { images: [] } } });
  assert.equal(view.artist, "Unknown artist");
  assert.equal(view.artwork, "");
});

test("estimateProgress advances only while playing and stops at the end", () => {
  const view = toView(data);
  assert.equal(estimateProgress(view, 1000, 3500), 32500);
  assert.equal(estimateProgress({ ...view, isPlaying: false }, 1000, 3500), 30000);
  assert.equal(estimateProgress(view, 0, 999999), 200000);
});

test("nextPollDelay checks sooner as a song ends and backs off when told to", () => {
  const view = toView(data);
  assert.equal(nextPollDelay(view), 3000);
  assert.equal(nextPollDelay({ ...view, progressMs: 199000 }), 1400);
  assert.equal(nextPollDelay(null), 5000);
  assert.equal(nextPollDelay(view, { hidden: true }), 10000);
  assert.equal(nextPollDelay(view, { retryAfter: 20 }), 20000);
});

test("errorMessage explains the common playback failures", () => {
  assert.match(errorMessage({ status: 404, reason: "NO_ACTIVE_DEVICE" }), /choose a record/i);
  assert.match(errorMessage({ status: 403, reason: "PREMIUM_REQUIRED" }), /Premium/);
  assert.match(errorMessage({ status: 429 }), /wait/i);
  assert.equal(errorMessage(new Error("boom")), "boom");
});

test("pickDevice prefers the active device, then the first one that can be controlled", () => {
  const idle = { id: "a", is_active: false, is_restricted: false }, active = { id: "b", is_active: true, is_restricted: false };
  assert.equal(pickDevice([idle, active]), "b");
  assert.equal(pickDevice([{ id: "x", is_restricted: true }, idle]), "a");
  assert.equal(pickDevice([{ id: null, is_active: true }]), null);
  assert.equal(pickDevice(undefined), null);
});

test("the player in the page gives the same view as the Web API, with the largest cover", () => {
  const view = viewFromPlayer({
    paused: false, position: 5000, duration: 200000, shuffle: true, repeat_mode: 2,
    track_window: { current_track: {
      id: "abc", uri: "spotify:track:abc", name: "Blue in Green", artists: [{ name: "Miles Davis" }],
      album: { name: "Kind of Blue", images: [{ url: "small", width: 64 }, { url: "large", width: 640 }] }
    } }
  });
  assert.equal(view.title, "Blue in Green");
  assert.equal(view.artwork, "large");
  assert.equal(view.durationMs, 200000);
  assert.equal(view.progressMs, 5000);
  assert.ok(view.isPlaying && view.here && view.shuffle);
  assert.equal(view.repeat, 2);
  assert.equal(viewFromPlayer(null), null);
});

test("a held song waits at its start", () => {
  assert.equal(estimateProgress({ isPlaying: true, held: true, progressMs: 0, durationMs: 9000 }, 0, 5000), 0);
});

test("being turned away by Spotify is told apart from other refusals", () => {
  assert.match(errorMessage({ status: 403, reason: "NOT_LISTED" }), /Settings/);
  assert.doesNotMatch(errorMessage({ status: 403, reason: "" }), /Settings/);
});
