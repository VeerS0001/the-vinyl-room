import test from "node:test";
import assert from "node:assert/strict";
import { createShelf, spotifyUri, STARTERS } from "../public/shelf.js";

const ID = "4uLU6hMCjMI75M1A2tKUQC";
const storage = (start = {}) => { const map = new Map(Object.entries(start)); return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) }; };
const answers = (status = 200) => { const asked = []; return { asked, fetch: async (url) => { asked.push(url); return { ok: status === 200, status, json: async () => ({ title: "A song", thumbnail_url: "https://x/image/ab67616d00001e02ff" }) }; } }; };

test("a link copied from Spotify is understood in every form", () => {
  for (const text of [`https://open.spotify.com/track/${ID}?si=abc`, `open.spotify.com/intl-de/track/${ID}`, `spotify:track:${ID}`, `Listen: https://open.spotify.com/embed/track/${ID} now`]) {
    assert.equal(spotifyUri(text), `spotify:track:${ID}`);
  }
  for (const text of ["", null, "daft punk", `https://open.spotify.com/user/${ID}`, `https://open.spotify.com/track/${ID}extra`]) assert.equal(spotifyUri(text), null);
});

test("every starter record is a real address", () => {
  assert.ok(STARTERS.every((uri) => spotifyUri(uri) === uri));
  assert.equal(new Set(STARTERS).size, STARTERS.length);
});

test("titles and covers are fetched once, with a larger cover for the sleeve", async () => {
  const { asked, fetch } = answers(), shelf = createShelf({ fetch, storage: storage() });
  const [found] = await Promise.all([shelf.look(`spotify:track:${ID}`), shelf.look(`spotify:track:${ID}`)]);
  assert.equal(asked.length, 1);
  assert.equal(found.title, "A song");
  assert.match(found.picture, /ab67616d0000b273ff$/);
});

test("an added record comes first and is remembered", async () => {
  const kept = storage(), shelf = createShelf({ fetch: answers().fetch, storage: kept }), uri = `spotify:track:${ID}`;
  await shelf.add(uri);
  assert.equal(shelf.uris()[0], uri);
  assert.equal(createShelf({ fetch: answers().fetch, storage: kept }).uris()[0], uri);
  assert.equal(shelf.beside(uri, 1), STARTERS[0]);
  assert.equal(shelf.beside(uri, -1), STARTERS.at(-1));
});

test("a link Spotify doesn't know is not kept", async () => {
  const shelf = createShelf({ fetch: answers(404).fetch, storage: storage() });
  await assert.rejects(shelf.add(`spotify:track:${ID}`), /doesn't know/);
  assert.equal(shelf.uris()[0], STARTERS[0]);
});

test("a damaged shelf starts again", () => {
  assert.deepEqual(createShelf({ fetch: null, storage: storage({ shelf: "{oops" }) }).uris(), STARTERS);
  assert.deepEqual(createShelf({ fetch: null, storage: storage({ shelf: '["javascript:alert(1)"]' }) }).uris(), STARTERS);
});
