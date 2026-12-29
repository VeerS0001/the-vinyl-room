import test from "node:test";
import assert from "node:assert/strict";
import { keepFresh, newer } from "../public/fresh.js";

test("a new version is noticed once, and never interrupts", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: 1e9 });
  assert.ok(newer(5000, 1000) && !newer(1000, 1000) && !newer(NaN, 1000));
  let busy = true, reloads = 0;
  const asked = [], box = new Map();
  const check = keepFresh({
    page: { hidden: false, lastModified: "12/29/2026 10:00:00", addEventListener() {} }, busy: () => busy,
    place: { origin: "https://a.b", pathname: "/room/", reload: () => reloads++ }, storage: { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v) },
    files: () => ["https://a.b/room/app.js", "https://a.b/room/x.webp", "https://other.c/y.js"],
    fetch: async (url, how) => { asked.push([url, how.cache]); return { headers: new Headers({ "last-modified": "Wed, 30 Dec 2026 23:00:00 GMT" }) }; }
  });
  await check();
  assert.equal(reloads, 0);
  busy = false; t.mock.timers.setTime(1e9 + 61000);
  await check();
  assert.equal(reloads, 1);
  assert.deepEqual(asked.slice(2), [["https://a.b/room/", "reload"], ["https://a.b/room/app.js", "reload"]]);
  t.mock.timers.setTime(1e9 + 200000);
  await check();
  assert.equal(reloads, 1);
});
