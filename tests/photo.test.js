import test from "node:test";
import assert from "node:assert/strict";
import { detailsOf, shortTitle, typeset, wrap } from "../public/photo-back.js";

test("the back of a cover tells what's known and leaves out the rest", () => {
  const all = detailsOf({ title: "So What", artist: "Miles Davis", album: "Kind of Blue", year: "1959", durationMs: 562000 });
  assert.deepEqual(all.rows, [["Album", "Kind of Blue"], ["Released", "1959"], ["Length", "9:22"], ["From", "Spotify"]]);
  const open = detailsOf({ title: "BbY WOW", artist: "From Today’s Top Hits", album: "Today’s Top Hits", durationMs: 29700, clip: true, open: true });
  assert.deepEqual(open.rows, [["Length", "0:29 preview"], ["From", "Spotify"]]);
  assert.equal(detailsOf(null), null);
  const found = detailsOf({ title: "Get Lucky", artist: "From Dance", album: "Dance", durationMs: 29700, clip: true, open: true }, { artist: "Daft Punk", album: "Random Access Memories", released: "2013-04-19", writer: "Nile Rodgers", lengthMs: 369000, track: 8, tracks: 13 });
  assert.equal(found.artist, "Daft Punk");
  assert.deepEqual(found.rows, [["Album", "Random Access Memories"], ["Released", "19 April 2013"], ["Written by", "Nile Rodgers"], ["Length", "6:09"], ["Track", "8 of 13"]]);
});
test("a long title loses only where it's from", () => {
  assert.equal(shortTitle('All The Stars (with SZA) - From "Black Panther: The Album"'), "All The Stars (with SZA)");
  assert.equal(shortTitle("Come As You Are - Remastered 2021"), "Come As You Are");
  assert.equal(shortTitle('Kesariya (From "Brahmastra")'), "Kesariya");
  assert.equal(shortTitle("From the Start"), "From the Start");
  assert.equal(shortTitle("Don't Stop"), "Don’t Stop");
  assert.equal(typeset('Say "hi"'), "Say “hi”");
});
test("lines break between words", () => {
  assert.deepEqual(wrap("one two three", 7, (t) => t.length), ["one two", "three"]);
});
