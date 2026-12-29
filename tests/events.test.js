import test from "node:test";
import assert from "node:assert/strict";
import { EVENTS, createEvents } from "../public/events.js";
import { PLACE_IDS } from "../public/places.js";

const names = Object.keys(EVENTS);
const FIRST = 11, FIRST_AWAY = 7; // those written straight into surprises.js, and how many work outside

test("there are more than a hundred things that can happen", () => {
  assert.ok(names.length >= 100, `${names.length}`);
  assert.ok(names.length + FIRST >= 110);
});

test("every event belongs somewhere real", () => {
  for (const [name, { places, kind }] of Object.entries(EVENTS)) {
    assert.ok(["table", "air", "hand", "light", "shadow", "far"].includes(kind), name);
    if (places) for (const id of places) assert.ok(PLACE_IDS.includes(id), `${name}: ${id}`);
  }
});

test("every place has plenty, and some of its own", () => {
  for (const id of PLACE_IDS) {
    const here = names.filter((name) => !EVENTS[name].places || EVENTS[name].places.includes(id));
    assert.ok(here.length + FIRST_AWAY >= 35, `${id}: ${here.length}`);
    assert.ok(here.filter((name) => EVENTS[name].places).length >= 5, id);
  }
});

test("each name has something behind it, and nothing is missing from the list", () => {
  globalThis.document ??= { createElement: () => ({}) };
  const THREE = new Proxy({}, { get: () => class {} });
  const made = createEvents({ stage: { THREE }, room: {}, far: {}, shadows: {}, kit: { ease: {} } });
  assert.deepEqual(Object.keys(made).sort(), [...names].sort());
  for (const run of Object.values(made)) assert.equal(typeof run, "function");
});
