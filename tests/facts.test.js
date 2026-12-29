import test from "node:test";
import assert from "node:assert/strict";
import { createFacts, creditsOf, sameSong, unlike } from "../public/facts.js";

const song = (over) => ({ trackName: "One Dance (feat. Wizkid)", artistName: "Drake", collectionName: "Views", releaseDate: "2016-04-05T12:00:00Z", trackNumber: 12, trackCount: 20, trackTimeMillis: 174000, primaryGenreName: "Pop", artworkUrl100: "right/100x100bb.jpg", ...over });
const grey = (v) => new Uint8ClampedArray(64).fill(v);
const look = async (url) => grey(url.startsWith("right") || url === "cover" ? 100 : 200);
const web = (songs, asked = []) => async (url) => {
  asked.push(url);
  const body = url.includes("itunes") ? { results: songs } : url.includes("query=") ? { recordings: [{ id: "r1", score: 100, title: "One Dance", length: 174500 }] }
    : { relations: [{ type: "producer", artist: { name: "Nineteen85" } }, { type: "performance", work: { relations: [{ type: "writer", artist: { name: "Aubrey Graham" } }] } }] };
  return { ok: true, json: async () => body };
};
const view = { uri: "spotify:track:abc", title: "One Dance", artist: "From Hits", album: "Hits", cover: "cover", open: true };
const wait = async () => {};

test("a song is known by its name and its cover together", async () => {
  const cover = [song({ artistName: "A Tribute Band", artworkUrl100: "wrong/100x100bb.jpg" }), song()];
  const found = await createFacts({ fetch: web(cover), look, wait }).about(view);
  assert.deepEqual([found.artist, found.album, found.released, found.track, found.writer, found.producer], ["Drake", "Views", "2016-04-05", 12, "Aubrey Graham", "Nineteen85"]);
  const none = await createFacts({ fetch: web([cover[0]]), look, wait }).about(view);
  assert.deepEqual(none, {}, "another singer's version is never printed");
});
test("Spotify's own answer comes first, and each song is asked about once", async () => {
  const asked = [], api = () => async () => ({ artists: [{ name: "Drake" }, { name: "Wizkid" }], album: { name: "Views", release_date: "2016-04-29", total_tracks: 20 }, track_number: 12, duration_ms: 173987 });
  const facts = createFacts({ fetch: web([song()], asked), look, api, wait }), found = await facts.about({ ...view, open: false, artist: "Drake, Wizkid" });
  assert.equal(found.artist, "Drake, Wizkid");
  assert.equal(found.released, "2016-04-29");
  assert.equal(found.genre, "Pop");
  const count = asked.length;
  await facts.about(view);
  assert.equal(asked.length, count);
});
test("nothing found, or no connection, is no trouble", async () => {
  assert.deepEqual(await createFacts({ fetch: async () => { throw new Error("offline"); }, look, wait }).about(view), {});
  assert.deepEqual(await createFacts({ fetch: web([]), look, wait }).about(null), {});
});
test("names and pictures compared", () => {
  assert.ok(sameSong("Kesariya (From “Brahmastra”)", "Kesariya"));
  assert.ok(sameSong("Beyoncé - Live", "BEYONCE"));
  assert.ok(!sameSong("Hello", "Hello Again") && !sameSong("", ""));
  assert.equal(unlike(grey(10), grey(10)), 0);
  assert.deepEqual(creditsOf(null), { composer: "", lyricist: "", writer: "", producer: "" });
});

test("a busy database is asked again, and a remix's beat isn't taken for the song's", async () => {
  let asked = 0, ids = "";
  const reply = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });
  const facts = createFacts({
    look: async () => [], wait: async () => {},
    fetch: async (url) => {
      if (url.includes("itunes")) return reply({ results: [] });
      if (url.includes("acousticbrainz")) { ids = new URL(url).searchParams.get("recording_ids"); return reply({ b: { 0: { rhythm: { bpm: 116, beats_position: [0, 0.5, 1] }, metadata: { audio_properties: { length: 292 } } } } }); }
      if (url.includes("query=")) return asked++ ? reply({ recordings: [{ id: "a", score: 90, title: "Get Lucky (Some remix)", length: 369000 }, { id: "b", score: 100, title: "Get Lucky", length: 292000 }] }) : reply({}, 503);
      return reply({});
    }
  });
  const found = await facts.about({ title: "Get Lucky", artist: "Daft Punk", durationMs: 369000 });
  assert.equal(asked, 2);
  assert.equal(ids, "b");
  assert.deepEqual(found.beat, { bpm: 116, beats: null });
});

test("what was found is kept, and not asked for again", async () => {
  const box = new Map(), storage = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) };
  let asked = 0;
  const answers = (url) => url.includes("itunes") ? { results: [] } : url.includes("query=") ? { recordings: [{ id: "b", score: 72, title: "Get Lucky", length: 369000 }] }
    : url.includes("/low-level?") ? { b: { 0: { rhythm: { bpm: 116 }, metadata: { audio_properties: { length: 369 } } } } } : url.includes("/b/low-level") ? { rhythm: { beats_position: [0.51234, 1.03, 1.55] } } : {};
  const make = () => createFacts({ storage, look: async () => [], wait: async () => {}, fetch: async (url) => { asked++; return { ok: true, status: 200, json: async () => answers(url) }; } });
  const song = { title: "Get Lucky", artist: "Daft Punk", durationMs: 369000, uri: "spotify:track:x" };
  assert.deepEqual((await make().about(song)).beat, { bpm: 116, beats: [0.512, 1.03, 1.55] });
  const before = asked;
  assert.equal((await make().about(song)).beat.bpm, 116);
  assert.equal(asked, before);
});
