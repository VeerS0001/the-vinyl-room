import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createFriends, identity, cleanFriendCode, showCode, cleanBook } from "../public/friends.js";

const ROOM = "amber-needle-k3f9x2mp";
const memory = () => { const kept = new Map(); return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) }; };
const sign = async (secret, words) => createHmac("sha256", secret).update(words).digest("hex");

/** Browsers wired together in memory, with a clock the test turns. */
function world() {
  let time = 1e9;
  const jobs = new Set(), hubs = new Map();
  const add = (at, run, every) => { const job = { at, run, every }; jobs.add(job); return job; };
  const timers = { setTimeout: (run, ms = 0) => add(time + ms, run), clearTimeout: (j) => jobs.delete(j), setInterval: (run, ms) => add(time + ms, run, ms), clearInterval: (j) => jobs.delete(j) };
  const settle = async () => { for (let i = 0; i < 40; i++) await null; };
  async function pass(ms) {
    const end = time + ms;
    await settle();
    for (;;) {
      const due = [...jobs].filter((j) => j.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      time = Math.max(time, due.at);
      if (due.every) due.at += due.every; else jobs.delete(due);
      due.run();
      await settle();
    }
    time = end;
  }
  function wire() {
    const ends = [0, 1].map(() => ({ hear: [], over: [], open: true }));
    const shut = () => ends.forEach((e) => { if (e.open) { e.open = false; e.over.forEach((f) => f()); } });
    return ends.map((mine, i) => ({
      send: (m) => { const copy = JSON.stringify(m); if (mine.open) timers.setTimeout(() => ends[1 - i].open && ends[1 - i].hear.forEach((f) => f(JSON.parse(copy))), 20); },
      onMessage: (f) => mine.hear.push(f), onClose: (f) => mine.over.push(f), close: () => timers.setTimeout(shut, 25)
    }));
  }
  const network = {
    async join(code) {
      if (!hubs.has(code)) throw Object.assign(new Error("nobody"), { kind: "nobody" });
      const [mine, theirs] = wire();
      hubs.get(code).greet(theirs);
      return mine;
    },
    async host(code) {
      if (hubs.has(code)) throw new Error("taken");
      const hub = {};
      hubs.set(code, hub);
      return { onGuest: (greet) => { hub.greet = greet; }, onClose: () => {}, close: () => hubs.delete(code) };
    }
  };
  function person(name) {
    const storage = memory(), heard = { requests: [], invites: [] };
    storage.setItem("room-name", name);
    const friends = createFriends({ me: identity(storage), network, storage, timers, now: () => time, sign, on: { request: (r) => heard.requests.push(r), invite: (i) => heard.invites.push(i) } });
    return { friends, storage, heard, id: friends.me.id };
  }
  return { network, pass, person };
}
async function pair(w) {
  const a = w.person("Ada"), b = w.person("Bo");
  a.friends.start(); b.friends.start();
  await w.pass(100);
  assert.equal(a.friends.addByCode(b.friends.code), "asked");
  await w.pass(2000);
  assert.ok(b.friends.accept(a.id));
  await w.pass(2000);
  return [a, b];
}

test("a browser keeps the same code, and codes survive being pasted", () => {
  const storage = memory(), { id } = identity(storage);
  assert.equal(identity(storage).id, id);
  assert.equal(cleanFriendCode(`  https://example.com/#friend=${showCode(id).toUpperCase()} `), id);
  for (const junk of ["", null, "hello", "a".repeat(17), {}]) assert.equal(cleanFriendCode(junk), null);
});

test("a request waits for a person to accept it, then both are friends and online", async () => {
  const w = world(), a = w.person("Ada"), b = w.person("Bo");
  a.friends.start(); b.friends.start();
  await w.pass(100);
  a.friends.add({ id: b.id, name: "Bo" });
  await w.pass(60000);
  assert.deepEqual(b.friends.requests, [{ id: a.id, name: "Ada" }]);
  assert.equal(b.heard.requests.length, 1);
  assert.equal(a.friends.list.length + b.friends.list.length, 0);
  b.friends.accept(a.id);
  await w.pass(2000);
  assert.deepEqual(a.friends.list, [{ id: b.id, name: "Bo", online: true, waiting: false }]);
  assert.deepEqual(b.friends.list, [{ id: a.id, name: "Ada", online: true, waiting: false }]);
  assert.equal(a.friends.asked.length, 0);
  await w.pass(300000);
  assert.ok(a.friends.list[0].online, "pings keep them in touch");
});

test("a request to someone away is tried again until they're here, and so is the answer", async () => {
  const w = world(), a = w.person("Ada"), b = w.person("Bo");
  a.friends.start();
  a.friends.add({ id: b.id });
  await w.pass(200000);
  assert.equal(a.friends.asked.length, 1);
  b.friends.start();
  await w.pass(70000);
  assert.equal(b.friends.requests.length, 1);
  a.friends.stop();
  b.friends.accept(a.id);
  await w.pass(5000);
  assert.ok(b.friends.list[0].waiting);
  a.friends.start();
  await w.pass(70000);
  assert.ok(a.friends.list[0]?.online && b.friends.list[0].online && !b.friends.list[0].waiting);
});

test("both accepting at once still leaves one shared secret", async () => {
  const w = world(), a = w.person("Ada"), b = w.person("Bo");
  a.friends.start(); b.friends.start();
  await w.pass(100);
  a.friends.add({ id: b.id }); b.friends.add({ id: a.id });
  await w.pass(2000);
  a.friends.accept(b.id); b.friends.accept(a.id);
  await w.pass(120000);
  const [mine, theirs] = [a, b].map((p) => p.friends.snapshot().book.friends[0]);
  assert.equal(mine.token, theirs.token);
  assert.ok(!mine.waiting && !theirs.waiting && a.friends.list[0].online && b.friends.list[0].online);
});

test("invitations reach a friend, at once or when they appear, and never a stranger", async () => {
  const w = world(), [a, b] = await pair(w);
  assert.equal(a.friends.invite(b.id, ROOM), "sent");
  await w.pass(1000);
  assert.equal(b.heard.invites[0].room, ROOM);
  assert.equal(a.friends.invite(b.id, "nonsense"), "wrong");
  b.friends.stop();
  await w.pass(1000);
  assert.equal(a.friends.list[0].online, false);
  assert.equal(a.friends.invite(b.id, ROOM), "waiting");
  b.friends.start();
  await w.pass(60000);
  assert.equal(b.heard.invites.length, 2);
});

test("nobody can pass as a friend or answer for someone else", async () => {
  const w = world(), [a, b] = await pair(w);
  a.friends.stop();
  await w.pass(1000);
  const talk = async (to, answer) => {
    const line = await w.network.join(`friend-${to}`), heard = [];
    line.onMessage((m) => { heard.push(m); if (m.type === "who") line.send(answer(m)); });
    line.send({ type: "knock" });
    await w.pass(1000);
    line.send({ type: "invite", room: ROOM });
    line.send({ type: "remove" });
    await w.pass(1000);
    return heard;
  };
  const heard = await talk(b.id, () => ({ type: "hello", id: a.id, nonce: "a".repeat(24), proof: "f".repeat(64) }));
  assert.ok(!heard.some((m) => m.type === "yes"));
  assert.equal(b.heard.invites.length, 0);
  assert.equal(b.friends.list.length, 1);
  assert.equal(b.friends.list[0].online, false);
  // Bo asks Cy; a stranger answers in Cy's name
  const cy = w.person("Cy");
  b.friends.add({ id: cy.id });
  await talk(b.id, () => ({ type: "accept", id: cy.id, name: "Cy", ticket: "0".repeat(64), token: "x".repeat(40) }));
  assert.ok(!b.friends.list.some((f) => f.id === cy.id));
  // Someone sitting at Ada's address can't answer Bo either
  const hub = await w.network.host(`friend-${a.id}`);
  hub.onGuest((line) => line.onMessage((m) => line.send(m.type === "knock" ? { type: "who", nonce: "b".repeat(24) } : { type: "yes", proof: "0".repeat(64) })));
  await w.pass(400000);
  assert.equal(b.friends.list[0].online, false);
});

test("removing, declining and blocking", async () => {
  const w = world(), [a, b] = await pair(w);
  a.friends.remove(b.id);
  await w.pass(1000);
  assert.equal(a.friends.list.length + b.friends.list.length, 0);
  a.friends.add({ id: b.id });
  await w.pass(2000);
  b.friends.decline(a.id);
  await w.pass(400000);
  assert.equal(b.friends.requests.length, 0, "no means no");
  b.friends.block(a.id, "Ada");
  a.friends.cancel(b.id);
  a.friends.add({ id: b.id });
  await w.pass(100000);
  assert.equal(b.friends.requests.length, 0);
  assert.equal(b.friends.add({ id: a.id }), "blocked");
});

test("junk is ignored, names are trimmed, and a flood of requests is held back", async () => {
  const w = world(), b = w.person("Bo");
  b.friends.start();
  await w.pass(100);
  for (let i = 0; i < 9; i++) {
    const line = await w.network.join(`friend-${b.id}`);
    const id = "abcdefghjkmnpqr" + "23456789a"[i];
    line.onMessage((m) => m.type === "who" && line.send({ type: "request", id, name: `<b>${"x".repeat(90)}\n`, ticket: "a".repeat(64) }));
    [null, 7, "hi", [], { type: 3 }].forEach((m) => line.send(m));
    line.send({ type: "knock" });
    await w.pass(1000);
  }
  for (const m of [{ type: "hello", id: b.id }, { type: "request", id: "../../x" }, { type: "accept" }]) {
    const line = await w.network.join(`friend-${b.id}`);
    line.onMessage((said) => said.type === "who" && line.send(m));
    line.send({ type: "knock" });
    await w.pass(1000);
  }
  assert.ok(b.friends.requests.length <= 5);
  assert.ok(b.friends.requests.every((r) => r.name.length <= 24));
  assert.equal(cleanBook({ friends: [{ id: "no" }, null, 5], asked: "x" }).friends.length, 0);
});

test("the list survives a reload, and moves to another device through an account", async () => {
  const w = world(), [a, b] = await pair(w);
  const kept = JSON.parse(JSON.stringify(a.friends.snapshot()));
  a.friends.stop();
  await w.pass(1000);
  const other = w.person("Ada");
  assert.ok(other.friends.restore(kept));
  assert.equal(identity(other.storage).id, a.id);
  other.friends.start();
  await w.pass(5000);
  assert.ok(other.friends.list[0].online && b.friends.list[0].online);
  assert.equal(other.friends.restore({ me: { id: "x" } }), false);
});

test("the browser's own signing works", async () => {
  const storage = memory();
  storage.setItem("room-name", "Ada");
  const w = world(), b = w.person("Bo"), friends = createFriends({ me: identity(storage), network: w.network, storage });
  b.friends.start();
  await w.pass(100);
  friends.start();
  friends.add({ id: b.id });
  for (let i = 0; i < 20; i++) { await w.pass(100); await new Promise((r) => setTimeout(r, 5)); }
  friends.stop();
  assert.equal(b.friends.requests.length, 1);
});
