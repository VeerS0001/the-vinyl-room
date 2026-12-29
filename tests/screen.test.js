import test from "node:test";
import assert from "node:assert/strict";
import { videoSearch, songPage, paletteOf } from "../public/screen.js";

test("the video search carries the song safely", () => {
  const url = new URL(videoSearch({ title: "Q&A #1", artist: "A/B" }));
  assert.equal(url.host, "www.youtube.com");
  assert.equal(url.searchParams.get("search_query"), "Q&A #1 A/B official video");
});

test("only real songs have a Spotify page", () => {
  assert.equal(songPage("spotify:track:abc123"), "https://open.spotify.com/track/abc123");
  assert.equal(songPage("spotify:local:x"), null);
  assert.equal(songPage(undefined), null);
});

test("a palette finds different colours and always has enough", () => {
  const picture = (...colours) => Uint8ClampedArray.from(colours.flatMap((c) => Array(20).fill([...c, 255]).flat()));
  const two = paletteOf(picture([220, 30, 30], [20, 40, 200]));
  assert.equal(two.length, 4);
  assert.deepEqual(two[0], [220, 30, 30]);
  assert.deepEqual(two[1], [20, 40, 200]);
  assert.equal(paletteOf(picture([90, 90, 90])).length, 4);
});
