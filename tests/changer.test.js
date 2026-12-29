import test from "node:test";
import assert from "node:assert/strict";
import { createChanger } from "../public/changer.js";
import { shuffleBag } from "../public/shuffle-bag.js";

const view = (title) => ({ title, artist: "x", album: "y" });
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

function setUp({ withHand = true, machine = null } = {}) {
  const log = [];
  let let_go;
  const room = {
    front: "old", turn: 1,
    pressing: async (v) => v.title || "plain", show: (s) => log.push(`sleeve ${s}`),
    hold: async () => log.push("hold"), release: () => log.push("release"), setLifted: (l) => log.push(`lifted ${l}`)
  };
  const stage = {
    alone: (task) => Promise.resolve().then(task),
    take: (_source, _turn, onGrip) => new Promise((done) => { onGrip(); let_go = done; }),
    bring: async (source, onSet) => { log.push(`bring ${source}`); onSet(); },
    leave: async () => log.push("leave")
  };
  return { log, change: createChanger({ room, stage: () => (withHand ? stage : null), machine: () => machine, onDown: (v) => log.push(`playing ${v?.title}`) }), letGo: () => let_go() };
}

test("the hand lifts one record off and sets the next one down", async () => {
  const { log, change, letGo } = setUp();
  change(view("one"));
  await settle(); letGo(); await settle();
  assert.deepEqual(log, ["hold", "lifted 1", "sleeve one", "bring one", "lifted 0", "release", "playing one", "leave"]);
});

test("skipping quickly fetches only the latest record", async () => {
  const { log, change, letGo } = setUp();
  change(view("one"));
  await settle();
  change(view("two")); change(view("three"));
  letGo(); await settle();
  assert.deepEqual(log.filter((l) => l.startsWith("bring")), ["bring three"]);
});

test("without a hand the cover still changes, and the same song changes nothing", async () => {
  const { log, change } = setUp({ withHand: false });
  await change(view("one"));
  await change(view("one"));
  assert.deepEqual(log, ["sleeve one", "playing one"]);
});

test("a radio or a stereo changes the song its own way, and only then does it play", async () => {
  const steps = [], machine = { change: async (arrive, ready) => { const { view: found } = await arrive(); steps.push(found.title); ready(); }, show: (v) => steps.push(v ? v.title : "off") };
  const { log, change } = setUp({ machine });
  await change(view("one"));
  assert.deepEqual(log, ["sleeve one", "playing one"]);
  await change(null);
  assert.deepEqual(steps, ["one", "off"], "with nothing on, it shows nothing");
});

test("every surprise has its turn before any comes back", () => {
  const names = ["a", "b", "c", "d", "e"], next = shuffleBag(names);
  let last = null;
  for (let round = 0; round < 40; round++) {
    const dealt = names.map(() => { const name = next(); assert.notEqual(name, last); last = name; return name; });
    assert.deepEqual(dealt.sort(), names);
  }
});
