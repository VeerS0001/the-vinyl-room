import test from "node:test";
import assert from "node:assert/strict";
import { createLibrary, thumbnail } from "../public/library.js";

const song = (id, more) => ({ uri: `spotify:track:${id}`, name: id, artists: [{ name: "A" }, { name: "B" }], album: { images: [{ url: "big", width: 640 }, { url: "small", width: 64 }] }, ...more });

test("thumbnail picks the smallest picture that is sharp enough", () => {
  const images = [{ url: "640", width: 640 }, { url: "300", width: 300 }, { url: "64", width: 64 }];
  assert.equal(thumbnail(images), "300");
  assert.equal(thumbnail([{ url: "only", width: null }]), "only");
  assert.equal(thumbnail(null), "");
});

test("a playlist's songs are read from item or track, and gaps are skipped", async () => {
  let asked;
  const library = createLibrary(async (path) => { asked = path; return { items: [{ item: song("one") }, { track: song("two") }, { item: null }], next: "more", offset: 50, limit: 50 }; });
  const page = await library.songs({ kind: "playlist", id: "p1" }, 50);
  assert.equal(asked, "/playlists/p1/items?limit=50&offset=50");
  assert.deepEqual(page.items.map((s) => s.title), ["one", "two"]);
  assert.equal(page.items[0].by, "A, B");
  assert.equal(page.next, 100);
});

test("an album's songs borrow the album's cover", async () => {
  const library = createLibrary(async () => ({ items: [song("one", { album: undefined })], next: null }));
  const page = await library.songs({ kind: "album", id: "a1", pictures: [{ url: "sleeve", width: 300 }] });
  assert.equal(page.items[0].picture, "sleeve");
  assert.equal(page.next, null);
});

test("search stays within Spotify's limit and copes with missing results", async () => {
  let asked;
  const library = createLibrary(async (path) => { asked = new URLSearchParams(path.split("?")[1]); return { tracks: { items: [song("one")] }, playlists: { items: [null] } }; });
  const found = await library.search("rain & sun");
  assert.equal(asked.get("q"), "rain & sun");
  assert.ok(Number(asked.get("limit")) <= 10);
  assert.deepEqual([found.songs.length, found.albums.length, found.playlists.length], [1, 0, 0]);
});

test("recent plays list each song once", async () => {
  const library = createLibrary(async () => ({ items: ["a", "b", "a"].map((id) => ({ track: song(id) })) }));
  assert.deepEqual((await library.recent()).items.map((s) => s.title), ["a", "b"]);
});
