import test from "node:test";
import assert from "node:assert/strict";
import { stationOf, playerNamed, PLAYERS, LOW, HIGH } from "../public/gear-math.js";

test("every song has its own steady place on the dial, inside the printed numbers", () => {
  const stations = Array.from({ length: 300 }, (_, i) => stationOf(`spotify:track:${i}`));
  for (const s of stations) assert.ok(s > LOW && s < HIGH);
  assert.equal(stationOf("spotify:track:7"), stations[7]);
  assert.ok(new Set(stations).size > 120, "spread out over the dial");
  assert.ok(stationOf("") > LOW && stationOf(null) < HIGH);
});
test("an unknown player is the turntable", () => {
  assert.equal(playerNamed("radio"), "radio");
  for (const odd of [null, "", "gramophone", "__proto__"]) assert.equal(playerNamed(odd), "turntable");
  assert.equal(PLAYERS.length, 4);
});
