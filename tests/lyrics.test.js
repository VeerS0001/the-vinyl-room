import test from "node:test";
import assert from "node:assert/strict";
import { parseLrc, lineAt, findLyrics } from "../public/lyrics.js";

const song = { title: "Paper Boats (feat. Someone)", mainArtist: "The Testers", album: "Harbour", durationMs: 200000 };
const LRC = "[00:10.00]first line\n[00:20.50]second line";
const reply = (status, body) => ({ ok: status === 200, status, json: async () => body });
function server(...responses) {
  const urls = [];
  const fetch = async (url) => { urls.push(new URL(url)); return responses.shift(); };
  return { fetch, urls };
}

test("parseLrc reads times, repeats, offsets and blank lines, in order", () => {
  assert.deepEqual(parseLrc("[ar:Someone]\n[00:20.5]b\r\n[00:10.25][01:00.00] a \n[00:30.00]\nno time"), [
    { at: 10250, text: "a" }, { at: 20500, text: "b" }, { at: 30000, text: "" }, { at: 60000, text: "a" }
  ]);
  assert.deepEqual(parseLrc("[offset:+500]\n[00:10.00]a"), [{ at: 9500, text: "a" }]);
  assert.deepEqual(parseLrc(null), []);
});

test("lineAt finds the line being sung", () => {
  const lines = parseLrc(LRC);
  assert.equal(lineAt(lines, 5000), -1);
  assert.equal(lineAt(lines, 10000), 0);
  assert.equal(lineAt(lines, 99000), 1);
});

test("lineAt ignores a tiny step back in time but follows a real one", () => {
  const lines = parseLrc(LRC);
  assert.equal(lineAt(lines, 20200, 1), 1);
  assert.equal(lineAt(lines, 12000, 1), 0);
});

test("findLyrics asks for the exact recording first", async () => {
  const { fetch, urls } = server(reply(200, { syncedLyrics: LRC }));
  assert.equal((await findLyrics(song, fetch)).length, 2);
  assert.equal(urls[0].pathname, "/api/get");
  assert.equal(urls[0].searchParams.get("duration"), "200");
  assert.equal(urls.length, 1);
});

test("findLyrics falls back to a search and only accepts the same length", async () => {
  const { fetch, urls } = server(reply(404, {}), reply(200, [
    { duration: 240, syncedLyrics: "[00:01.00]live version" },
    { duration: 201, syncedLyrics: null, plainLyrics: "untimed" },
    { duration: 201.4, syncedLyrics: LRC }
  ]));
  assert.equal((await findLyrics(song, fetch))[0].text, "first line");
  assert.equal(urls[1].searchParams.get("track_name"), "Paper Boats");
});

test("findLyrics returns null for instrumentals and songs without timed lyrics", async () => {
  assert.equal(await findLyrics(song, server(reply(200, { instrumental: true })).fetch), null);
  assert.equal(await findLyrics(song, server(reply(404, {}), reply(200, [])).fetch), null);
});

test("findLyrics reports a server fault, so it can be tried again", async () => {
  await assert.rejects(findLyrics(song, server(reply(500, {}), reply(500, {})).fetch));
});
