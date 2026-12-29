import test from "node:test";
import assert from "node:assert/strict";
import { createParty, newRoomCode, cleanCode, cleanDeck, deckPosition, follow, nextAsked, MAX_PEOPLE } from "../public/party.js";

const SONG = `spotify:track:${"a".repeat(22)}`, OTHER = `spotify:track:${"b".repeat(22)}`;

/** Browsers wired together in memory, with a clock the test turns. */
function world() {
  let time = 1e6;
  const jobs = new Set(), hubs = new Map();
  const timers = {
    setTimeout: (run, ms = 0) => { const job = { at: time + ms, run }; jobs.add(job); return job; },
    clearTimeout: (job) => jobs.delete(job),
    setInterval: (run, ms) => { const job = { at: time + ms, run, every: ms }; jobs.add(job); return job; },
    clearInterval: (job) => jobs.delete(job)
  };
  const settle = async () => { for (let i = 0; i < 25; i++) await null; };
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
    await settle();
  }
  function wire() {
    const end = () => ({ hear: [], over: [], open: true });
    const a = end(), b = end();
    const side = (mine, theirs) => ({
      send: (m) => { const copy = JSON.stringify(m); if (mine.open) timers.setTimeout(() => theirs.hear.forEach((f) => f(JSON.parse(copy))), 20); },
      onMessage: (f) => mine.hear.push(f), onClose: (f) => mine.over.push(f),
      close: () => { if (!mine.open) return; mine.open = theirs.open = false; timers.setTimeout(() => { mine.over.forEach((f) => f()); theirs.over.forEach((f) => f()); }, 30); }
    });
    return [side(a, b), side(b, a)];
  }
  const network = {
    async join(code) {
      const hub = hubs.get(code);
      if (!hub) throw Object.assign(new Error("nobody"), { kind: "nobody" });
      const [mine, theirs] = wire();
      hub.greet(theirs);
      return mine;
    },
    async host(code) {
      if (hubs.has(code)) throw Object.assign(new Error("taken"), { kind: "unavailable-id" });
      const hub = { greet: null };
      hubs.set(code, hub);
      return { onGuest: (f) => { hub.greet = f; }, onClose() {}, close: () => hubs.delete(code) };
    }
  };
  const person = (name, skew = 0, id = name) => {
    const seen = { status: null, chat: [] };
    const party = createParty({
      code: "amber-needle-abcdefgh", me: { id, key: `${name}-key`, name }, places: ["home", "pub"], network, timers, now: () => time + skew,
      on: { status: (s) => { seen.status = s; }, chat: (c) => seen.chat.push(c), skip: () => { seen.skips = (seen.skips || 0) + 1; } }
    });
    return Object.assign(party, { seen });
  };
  return { pass, person, hubs, time: () => time };
}

test("room codes are easy to read and hard to guess", () => {
  const code = newRoomCode();
  assert.equal(cleanCode(code), code);
  assert.notEqual(newRoomCode(), code);
  for (const bad of ["", null, "amber-needle", "../../x", "amber-needle-ABCDEFGH"]) assert.equal(cleanCode(bad), null);
});

test("the first one in is the DJ, and everyone sees the same room", async () => {
  const w = world(), ana = w.person("Ana");
  await w.pass(500);
  const ben = w.person("Ben", 5000);
  await w.pass(2000);
  assert.equal(ana.keeping, true);
  assert.equal(ben.keeping, false);
  assert.deepEqual(ben.room.people.map((p) => p.name), ["Ana", "Ben"]);
  assert.equal(ana.isDj, true);
  assert.equal(ben.isDj, false);
  assert.ok(Math.abs(ben.now() - ana.now()) < 60, "clocks agree although Ben's is five seconds fast");
});

test("only the DJ changes the record; others can ask", async () => {
  const w = world(), ana = w.person("Ana");
  await w.pass(500);
  const ben = w.person("Ben");
  await w.pass(1500);
  ana.setDeck({ uri: SONG, playing: true, position: 1000, duration: 200000, at: ana.now() });
  ben.setDeck({ uri: OTHER, playing: true, position: 0, duration: 1, at: 0 });
  await w.pass(1000);
  assert.equal(ben.room.deck.uri, SONG);
  assert.ok(Math.abs(deckPosition(ben.room.deck, ben.now()) - 2000) < 60);
  ben.ask(OTHER);
  await w.pass(200);
  assert.deepEqual(ana.room.asks.map((a) => [a.uri, a.name]), [[OTHER, "Ben"]]);
  ana.setDeck({ uri: OTHER, playing: true, position: 0, duration: 200000, at: ana.now() });
  await w.pass(200);
  assert.equal(ben.room.asks.length, 0, "a song that has been put on is no longer asked for");
});

test("chat reaches everyone, newcomers catch up, and floods are held back", async () => {
  const w = world(), ana = w.person("Ana");
  await w.pass(500);
  const ben = w.person("Ben");
  await w.pass(1500);
  ben.say("  hello\u0007 there ");
  await w.pass(200);
  assert.deepEqual(ana.room.chat.filter((c) => !c.note).map((c) => [c.name, c.text]), [["Ben", "hello  there"]]);
  const cy = w.person("Cy");
  await w.pass(1500);
  assert.ok(cy.room.chat.some((c) => c.text === "hello  there"));
  for (let i = 0; i < 20; i++) ben.say(`x${i}`);
  await w.pass(500);
  assert.equal(ana.room.chat.filter((c) => /^x/.test(c.text)).length, 5);
});

test("the DJ can hand over, and only the DJ sets the place", async () => {
  const w = world(), ana = w.person("Ana");
  await w.pass(500);
  const ben = w.person("Ben");
  await w.pass(1500);
  ben.setMood({ place: "pub" });
  await w.pass(200);
  assert.equal(ana.room.mood.place, "home");
  ana.hand("Ben");
  await w.pass(200);
  assert.equal(ben.isDj, true);
  ben.setMood({ place: "pub", bpm: 120 });
  await w.pass(200);
  assert.deepEqual([ana.room.mood.place, ana.room.mood.bpm], ["pub", 120]);
  ben.setMood({ place: "nowhere" });
  await w.pass(200);
  assert.equal(ana.room.mood.place, "home");
});

test("the room outlives whoever opened it", async () => {
  const w = world(), ana = w.person("Ana");
  await w.pass(500);
  const ben = w.person("Ben", 7000);
  await w.pass(1500);
  const cy = w.person("Cy", -3000);
  await w.pass(1500);
  ana.setDeck({ uri: SONG, playing: true, position: 0, duration: 200000, at: ana.now() });
  await w.pass(1000);
  ana.close();
  await w.pass(20000);
  assert.equal([ben, cy].filter((p) => p.keeping).length, 1);
  assert.deepEqual(ben.room.people.map((p) => p.name).sort(), ["Ben", "Cy"]);
  assert.equal(ben.room.dj, cy.room.dj);
  assert.ok(["Ben", "Cy"].includes(ben.room.dj));
  assert.ok(Math.abs(deckPosition(ben.room.deck, ben.now()) - 21000) < 300, "the record kept its place");
  assert.ok(Math.abs(deckPosition(cy.room.deck, cy.now()) - 21000) < 300);
});

test("a DJ who only reloads the page stays the DJ", async () => {
  const w = world(), ana = w.person("Ana");
  await w.pass(500);
  let ben = w.person("Ben");
  await w.pass(1500);
  ana.hand("Ben");
  await w.pass(200);
  ben.close();
  await w.pass(3000);
  ben = w.person("Ben");
  await w.pass(15000);
  assert.equal(ben.isDj, true);
  ben.close();
  await w.pass(15000);
  assert.equal(ana.isDj, true, "but not for ever");
});

test("nobody can take another's seat, and the room has a limit", async () => {
  const w = world(), ana = w.person("Ana");
  await w.pass(500);
  w.person("Ben");
  await w.pass(1000);
  const thief = w.person("Mal", 0, "Ben");
  await w.pass(1000);
  assert.deepEqual(ana.room.people.map((p) => p.name), ["Ana", "Ben"]);
  thief.close();
  for (let i = 0; i < MAX_PEOPLE - 2; i++) w.person(`P${i}`);
  await w.pass(3000);
  const late = w.person("Late");
  await w.pass(3000);
  assert.equal(ana.room.people.length, MAX_PEOPLE);
  assert.equal(late.seen.status, "full");
});

test("following the DJ: the least that puts things right", () => {
  const deck = { uri: SONG, playing: true, position: 10000, duration: 200000, at: 1000 }, at = { now: 6000 };
  assert.deepEqual(follow(deck, null, at), { do: "play", uri: SONG, position: 15000 });
  assert.deepEqual(follow(deck, { uri: OTHER, playing: true, position: 0 }, at), { do: "play", uri: SONG, position: 15000 });
  assert.equal(follow(deck, { uri: SONG, playing: true, position: 15400 }, at), null);
  assert.deepEqual(follow(deck, { uri: SONG, playing: true, position: 12000 }, at), { do: "seek", position: 15000 });
  assert.deepEqual(follow(deck, { uri: SONG, playing: false, position: 0 }, at), { do: "resume", position: 15000 });
  assert.deepEqual(follow({ ...deck, playing: false }, { uri: SONG, playing: true, position: 0 }, at), { do: "pause" });
  // Another country's copy of the same song counts as the same song
  assert.equal(follow(deck, { uri: OTHER, playing: true, position: 15000 }, { ...at, asked: SONG }), null);
  assert.equal(follow(deck, { uri: OTHER, linked: SONG, playing: true, position: 15000 }, at), null);
  // Wait while the DJ's hand sets the record down, and at the very end of a song
  assert.deepEqual(follow({ ...deck, position: 0, at: 9000 }, { uri: SONG, playing: true, position: 300 }, at), { do: "pause" });
  assert.equal(follow({ ...deck, at: -189500 }, { uri: OTHER, playing: false, position: 0 }, at), null);
  assert.equal(follow(null, null, at), null);
});

test("a message can't smuggle anything in as a song", () => {
  assert.equal(cleanDeck({ uri: "javascript:alert(1)" }), null);
  assert.equal(cleanDeck({ uri: "spotify:local:a:b:c:1" }), null);
  assert.deepEqual(cleanDeck({ uri: SONG, playing: 1, position: -5, duration: Infinity, at: 3, extra: "x" }), { uri: SONG, playing: true, position: 0, duration: 0, at: 3 });
});

test("in a Jam everyone adds, votes and skips", async () => {
  const w = world(), ana = w.person("Ana");
  await w.pass(500);
  const ben = w.person("Ben"), cy = w.person("Cy");
  await w.pass(2500);
  ben.skip();
  ben.setJam(true);
  await w.pass(200);
  assert.equal(ana.seen.skips, undefined);
  assert.equal(ana.room.jam, false, "only the DJ starts one");
  ana.setJam(true);
  await w.pass(200);
  ana.ask(SONG);
  await w.pass(200);
  ben.ask(OTHER);
  await w.pass(200);
  assert.equal(nextAsked(cy.room.asks).uri, SONG, "first asked, first played");
  cy.vote(OTHER);
  await w.pass(200);
  assert.equal(nextAsked(ana.room.asks).uri, OTHER);
  cy.vote(OTHER);
  cy.ask(SONG); // asking for what is already there is a vote for it
  await w.pass(200);
  assert.deepEqual(ana.room.asks.map((a) => a.votes), [["Ana", "Cy"], ["Ben"]]);
  ben.skip(); cy.skip();
  await w.pass(200);
  assert.equal(ana.seen.skips, 1, "two at once is one skip");
  cy.drop(OTHER);
  await w.pass(200);
  assert.equal(ana.room.asks.length, 2);
  ben.drop(OTHER);
  await w.pass(200);
  assert.equal(ana.room.asks.length, 1);
});
