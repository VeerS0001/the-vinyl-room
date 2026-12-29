import test from "node:test";
import assert from "node:assert/strict";
import { createOpenPlayer } from "../public/openplayer.js";

const ALBUM = "spotify:album:2noRn2Aes5aoNVsU6iWThc", ONE = "spotify:track:0DiWol3AO6WpXZgp0goxAV", TWO = "spotify:track:4uLU6hMCjMI75M1A2tKUQC";
const settle = () => new Promise((resolve) => setImmediate(() => setImmediate(resolve)));

function setUp({ onState } = {}) {
  const log = [], views = [], on = {}, waiting = [];
  let clock = 1000, ends = 0;
  const problems = [];
  const card = {
    addListener: (name, act) => { on[name] = act; },
    loadUri: (uri) => { log.push(`load ${uri}`); queueMicrotask(() => on.ready({})); },
    play: () => log.push("play"), pause: () => log.push("pause"), resume: () => log.push("resume"), seek: (s) => log.push(`seek ${s}`), destroy: () => log.push("destroy")
  };
  const mount = { hidden: true, ownerDocument: { createElement: () => ({}) }, replaceChildren() {} };
  const player = createOpenPlayer({
    mount, look: async (uri) => ({ uri, title: `about ${uri.slice(8, 13)}`, picture: `cover ${uri}` }),
    load: async () => ({ createController: (_spot, { uri }, ready) => { log.push(`load ${uri}`); ready(card); on.ready({}); } }),
    onState: (view) => { views.push(view); onState?.(view, player); }, onEnd: () => ends++, onProblem: (words) => problems.push(words),
    now: () => clock, timers: { setTimeout: (act, ms) => waiting.push({ act, ms }), clearTimeout: (id) => { if (waiting[id - 1]) waiting[id - 1].act = () => {}; } }
  });
  return {
    player, log, views, mount, problems, get ends() { return ends; }, pass: (ms) => { clock += ms; }, run: (ms) => waiting.filter((w) => w.ms === ms).forEach((w) => w.act()),
    starts: (uri) => on.playback_started({ data: { playingURI: uri } }),
    says: (uri, position, isPaused = false, duration = 200000) => on.playback_update({ data: { playingURI: uri, position, isPaused, duration } })
  };
}

test("a record plays at once when nothing asks it to wait", async () => {
  const { player, log, views, mount } = setUp();
  await player.playRecord(ALBUM);
  assert.deepEqual(log, [`load ${ALBUM}`, "play"]);
  assert.equal(mount.hidden, false);
  assert.equal(views[0].uri, ""); // which song it is isn't known yet
  assert.ok(views[0].pending && views[0].isPlaying && views[0].here);
});

test("no sound until the hand is done", async () => {
  const { player, log } = setUp({ onState: (view, it) => { if (view.pending) it.pause(); } });
  await player.playRecord(ALBUM);
  assert.ok(!log.includes("play"));
  player.seek(0);
  player.resume();
  assert.equal(log.at(-1), "play");
});

test("the first song keeps the record that was put on; the next one is a new record", async () => {
  const { player, views, starts, says } = setUp();
  await player.playRecord(ALBUM);
  starts(ONE); await settle();
  assert.equal(views.at(-1).title, "about track");
  assert.equal(views.at(-1).uri, ONE);
  assert.equal(views.at(-1).pressing, ALBUM);
  assert.equal(views.at(-1).artwork, `cover ${ALBUM}`);
  says(ONE, 199000); starts(TWO); await settle();
  assert.equal(views.at(-1).pressing, TWO);
  assert.equal(views.at(-1).artwork, `cover ${TWO}`);
});

test("only real changes are passed on, not every tick", async () => {
  const { player, views, starts, says, pass } = setUp();
  await player.playSongs([ONE]);
  starts(ONE); await settle(); says(ONE, 0);
  const before = views.length;
  pass(1000); says(ONE, 1000); pass(1000); says(ONE, 2050);
  assert.equal(views.length, before);
  says(ONE, 2100, true);
  assert.equal(views.at(-1).isPlaying, false);
});

test("a song can start partway, to join friends", async () => {
  const { player, log, starts } = setUp();
  await player.playSongs([ONE], 61000);
  starts(ONE);
  assert.equal(log.at(-1), "seek 61");
});

test("the end of the record is noticed, but not a pause or the next song", async () => {
  const it = setUp();
  await it.player.playSongs([ONE]);
  it.starts(ONE); await settle();
  it.says(ONE, 90000); it.says(ONE, 90000, true); it.run(1800);
  assert.equal(it.ends, 0);
  it.says(ONE, 199000); it.says(ONE, 0, true); it.run(1800);
  assert.equal(it.ends, 1);
});

test("when the browser holds the sound back, it says what to press", async () => {
  const { player, problems, run, views } = setUp();
  await player.playSongs([ONE]);
  run(7000);
  assert.match(problems[0], /Press play on the Spotify card/);
  assert.equal(views.at(-1).isPlaying, false);
});

test("a preview is recognised by its length", async () => {
  const { player, starts, says, views } = setUp();
  await player.playSongs([ONE]);
  starts(ONE); await settle(); says(ONE, 0, false, 29713);
  assert.equal(views.at(-1).clip, true);
});
