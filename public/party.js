// A room to listen in together. No server: browsers talk to each other directly (WebRTC),
// and whoever is in the room first keeps it running. If they go, someone else takes over.
// Only a song's address and position are shared; everyone plays it from their own Spotify.
//
// No DOM here, and the network is passed in, so it can be tested in Node.

export const MAX_PEOPLE = 8; // Friends in a room, not an audience.
const PING_EVERY = 4000, GONE_AFTER = 20000, DJ_GRACE = 12000, HISTORY = 40;

const WORDS = [
  "amber velvet quiet golden midnight dusty silver crimson mellow sunny wooden honey indigo paper copper gentle".split(" "),
  "needle groove lantern ferry porch saxophone teapot window harbor sofa kettle comet orchard matchbox piano balcony".split(" ")
];

/** A room's name is also its only key, so it ends in something nobody could guess. */
export function newRoomCode(random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  const bytes = random(10), letters = "abcdefghjkmnpqrstuvwxyz23456789";
  return [WORDS[0][bytes[0] % 16], WORDS[1][bytes[1] % 16], [...bytes.slice(2)].map((b) => letters[b % letters.length]).join("")].join("-");
}
export const cleanCode = (text) => (/^[a-z]+-[a-z]+-[a-z0-9]{8}$/.test(text || "") ? text : null);

const text = (value, longest) => String(value ?? "").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").trim().slice(0, longest);
export const cleanName = (name) => text(name, 24) || "Guest";
const number = (value, low, high) => (Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : low);
export const isSong = (uri) => /^spotify:(track|episode):[A-Za-z0-9]{22}$/.test(uri || "") || /^demo:[0-3]$/.test(uri || "");

/** What the DJ has on, from anyone's message: nothing unexpected gets through. */
export function cleanDeck(deck) {
  if (!deck || !isSong(deck.uri)) return null;
  return {
    uri: deck.uri, playing: Boolean(deck.playing),
    position: number(deck.position, 0, 86400000), duration: number(deck.duration, 0, 86400000),
    at: number(deck.at, 0, Number.MAX_SAFE_INTEGER) // the room's clock when it was there
  };
}
export const cleanMood = (mood, places) => ({
  place: places.includes(mood?.place) ? mood.place : places[0],
  bpm: Math.round(number(mood?.bpm, 0, 200)), beatAt: number(mood?.beatAt, 0, Number.MAX_SAFE_INTEGER)
});

/** What the room wants next: most votes first, then whoever asked first. */
export const nextAsked = (asks) => [...(asks || [])].sort((a, b) => b.votes.length - a.votes.length)[0] || null;

/** Where the DJ's record has got to by now. */
export function deckPosition(deck, now) {
  if (!deck) return 0;
  return Math.min(deck.duration || Infinity, deck.position + (deck.playing ? Math.max(0, now - deck.at) : 0));
}

/**
 * What a listener's player should do to match the DJ.
 * mine: { uri, playing, position } or null. asked: the last song this player was told to start.
 */
export function follow(deck, mine, { now, asked, slack = 900 }) {
  if (!deck) return null;
  const position = deckPosition(deck, now);
  const early = deck.playing && now < deck.at; // The DJ's hand is still setting the record down.
  const ending = deck.duration && position > deck.duration - 1200;
  const same = mine && (mine.uri === deck.uri || mine.linked === deck.uri || asked === deck.uri);
  if (!same) return deck.playing && !ending ? { do: "play", uri: deck.uri, position } : null;
  if (!deck.playing || early) return mine.playing ? { do: "pause" } : null;
  if (ending) return null; // The DJ's next record is about to arrive.
  if (!mine.playing) return { do: "resume", position };
  return Math.abs(mine.position - position) > slack ? { do: "seek", position } : null;
}

/**
 * network: { join(code) → line, host(code) → hub }. A line has send, close, onMessage and onClose;
 * a hub has onGuest(line), onClose and close. join fails with kind "nobody" when the room is empty.
 * on: { change(room, what), chat(entry), skip(), status("looking" | "in" | "full" | "moved" | "trouble") }
 */
export function createParty({ code, me, places = ["home"], network, on, now = Date.now, timers = globalThis }) {
  const { setTimeout, clearTimeout, setInterval, clearInterval } = timers;
  let hub = null, line = null, closed = false, offset = 0, best = Infinity, waiting = null, tries = 0;
  /** What everyone in the room can see. */
  let room = { people: [], dj: null, deck: null, jam: false, mood: cleanMood(null, places), chat: [], asks: [] };

  const roomNow = () => now() + offset;
  const isDj = () => room.dj === me.id;
  const show = (what) => { if (!closed) on.change?.(room, what); };

  /* ---------- Keeping the room (whoever got here first) ---------- */

  const lines = new Map(); // id → { line, key, heard }
  let beat = null, absent = null, skipped = -Infinity;

  function tell(message, except) {
    for (const [id, entry] of lines) if (id !== except) entry.line.send(message);
  }
  const share = (what) => { tell({ type: "room", what, room: { ...room, chat: undefined } }); show(what); };

  function note(words) { addLine({ id: `n${now()}${Math.random()}`, note: true, text: words }); }
  function addLine(entry) {
    room = { ...room, chat: [...room.chat, entry].slice(-HISTORY) };
    tell({ type: "chat", entry });
    if (!closed) { on.chat?.(entry); show("chat"); }
  }

  function settleDj() {
    clearTimeout(absent);
    if (room.people.some((p) => p.id === room.dj)) return;
    const next = room.people[0];
    if (!next) return;
    room = { ...room, dj: next.id };
    note(`${next.name} is the DJ now.`);
  }

  function leaveRoom(id) {
    const person = room.people.find((p) => p.id === id);
    lines.get(id)?.line.close();
    lines.delete(id);
    if (!person) return;
    room = { ...room, people: room.people.filter((p) => p.id !== id), asks: room.asks.filter((a) => a.from !== id) };
    note(`${person.name} left.`);
    if (id === room.dj) { // They may only be reloading the page.
      clearTimeout(absent);
      absent = setTimeout(() => { settleDj(); share("people"); }, DJ_GRACE);
    }
    share("people");
  }

  /** Everything a person in the room can do. Runs only in the browser that keeps the room. */
  function act(id, message) {
    const person = room.people.find((p) => p.id === id);
    if (!person) return;
    if (message.type === "say") {
      const words = text(message.text, 300);
      const entry = lines.get(id);
      if (!words) return;
      if (entry) { // A few lines at a time is a chat; more is a flood.
        entry.said = (entry.said || []).filter((at) => now() - at < 8000);
        if (entry.said.length >= 6) return;
        entry.said.push(now());
      }
      return addLine({ id: `${id}-${now()}-${Math.random().toString(36).slice(2, 6)}`, from: id, name: person.name, text: words });
    }
    if (message.type === "name") {
      const name = cleanName(message.name);
      if (name === person.name) return;
      room = { ...room, people: room.people.map((p) => (p.id === id ? { ...p, name } : p)) };
      return share("people");
    }
    if (message.type === "ask" && isSong(message.uri) && (room.jam || id !== room.dj)) {
      const already = room.asks.find((a) => a.uri === message.uri);
      if (already) return already.votes.includes(id) ? undefined : act(id, { type: "vote", uri: message.uri });
      if (room.asks.filter((a) => a.from === id).length >= (room.jam ? 10 : 3)) return;
      room = { ...room, asks: [...room.asks, { uri: message.uri, from: id, name: person.name, votes: [id] }] };
      return share("asks");
    }
    if (message.type === "vote") {
      const turn = (votes) => (votes.includes(id) ? votes.filter((v) => v !== id) : [...votes, id]);
      room = { ...room, asks: room.asks.map((a) => (a.uri === message.uri ? { ...a, votes: turn(a.votes) } : a)) };
      return share("asks");
    }
    if (message.type === "drop" && (id === room.dj || room.asks.some((a) => a.uri === message.uri && a.from === id))) {
      room = { ...room, asks: room.asks.filter((a) => a.uri !== message.uri) };
      return share("asks");
    }
    if (message.type === "skip" && room.jam && id !== room.dj) { // anyone may, in a Jam
      if (now() - skipped < 3000) return;
      skipped = now();
      note(`${person.name} skipped this one.`);
      return room.dj === me.id ? on.skip?.() : lines.get(room.dj)?.line.send({ type: "skip" });
    }
    if (id !== room.dj) return; // The rest is the DJ's.
    if (message.type === "deck") {
      const deck = cleanDeck(message.deck);
      const changed = deck?.uri !== room.deck?.uri;
      room = { ...room, deck, asks: deck ? room.asks.filter((a) => a.uri !== deck.uri) : room.asks };
      return share(changed ? "record" : "deck");
    }
    if (message.type === "mood") { room = { ...room, mood: cleanMood({ ...room.mood, ...message.mood }, places) }; return share("mood"); }
    if (message.type === "jam") {
      if (room.jam === Boolean(message.on)) return;
      room = { ...room, jam: Boolean(message.on) };
      note(room.jam ? "This is a Jam now: everyone adds songs and votes." : "The DJ picks the records again.");
      return share("asks");
    }
    if (message.type === "hand" && room.people.some((p) => p.id === message.to)) {
      room = { ...room, dj: message.to };
      note(`${room.people.find((p) => p.id === message.to).name} is the DJ now.`);
      return share("people");
    }
  }

  function welcome(guest) {
    let id = null;
    const late = setTimeout(() => guest.close(), 10000); // someone who never says who they are
    guest.onMessage((message) => {
      if (!message || typeof message !== "object") return;
      if (id) {
        const entry = lines.get(id);
        if (entry?.line !== guest) return;
        entry.heard = now();
        if (message.type === "ping") return guest.send({ type: "pong", sent: message.sent, clock: now() });
        if (message.type === "bye") return leaveRoom(id);
        return act(id, message);
      }
      if (message.type !== "hello") return;
      clearTimeout(late);
      const wanted = text(message.id, 40), known = lines.get(wanted);
      if (!wanted || wanted === me.id || (known && known.key !== message.key)) return guest.close();
      if (!known && room.people.length >= MAX_PEOPLE) { guest.send({ type: "full" }); return setTimeout(() => guest.close(), 500); }
      id = wanted;
      if (known) { known.line.send({ type: "moved" }); known.line.close(); } // The same person, back again or in another tab.
      lines.set(id, { line: guest, key: String(message.key), heard: now(), said: known?.said });
      const name = cleanName(message.name);
      if (!room.people.some((p) => p.id === id)) {
        room = { ...room, people: [...room.people, { id, name, friend: /^[a-z0-9]{16}$/.test(message.friend) ? message.friend : undefined }] };
        note(`${name} came in.`);
      }
      if (id === room.dj) clearTimeout(absent);
      guest.send({ type: "welcome", room, clock: now() });
      share("people");
    });
    guest.onClose(() => { clearTimeout(late); if (id && lines.get(id)?.line === guest) leaveRoom(id); });
  }

  function keep(opened) {
    hub = opened;
    line = null;
    offset = 0; // This browser's clock is now the room's.
    const before = room;
    room = {
      ...room, people: [{ id: me.id, name: cleanName(me.name), friend: me.friend }], dj: before.dj || me.id,
      // The old keeper's clock went with them; carry on from where the record was.
      deck: before.deck && { ...before.deck, position: deckPosition(before.deck, keptClock()), at: now() }
    };
    lastOffset = 0;
    if (before.dj && before.dj !== me.id) absent = setTimeout(() => { settleDj(); share("people"); }, DJ_GRACE);
    hub.onGuest(welcome);
    hub.onClose(() => { if (!closed && hub === opened) { hub = null; stopKeeping(); again(); } });
    beat = setInterval(() => {
      for (const [id, entry] of [...lines]) if (now() - entry.heard > GONE_AFTER) leaveRoom(id);
    }, PING_EVERY);
    tries = 0;
    on.status?.("in");
    show("people");
  }
  function stopKeeping() {
    clearInterval(beat);
    clearTimeout(absent);
    for (const { line: each } of lines.values()) each.close();
    lines.clear();
  }

  /* ---------- Being in someone else's ---------- */

  let lastOffset = 0;
  const keptClock = () => now() + lastOffset;
  let pinging = null, heard = 0;

  function sit(opened) {
    line = opened;
    best = Infinity;
    heard = now();
    const ping = () => line?.send({ type: "ping", sent: now() });
    opened.onMessage((message) => {
      if (line !== opened || !message) return;
      heard = now();
      if (message.type === "pong") {
        const trip = now() - message.sent;
        // The quickest answer tells the time best; slowly forget it, since clocks drift.
        if (trip <= best) { best = trip; offset = lastOffset = message.clock + trip / 2 - now(); show("clock"); }
        best += 2;
        return;
      }
      if (message.type === "full") { close(); return on.status?.("full"); }
      if (message.type === "moved") { close(); return on.status?.("moved"); }
      if (message.type === "welcome") {
        tries = 0;
        offset = lastOffset = message.clock - now();
        room = { ...room, ...message.room };
        on.status?.("in");
        ping(); setTimeout(ping, 400); setTimeout(ping, 900);
        return show("record");
      }
      if (message.type === "skip") return on.skip?.();
      if (message.type === "chat") {
        if (room.chat.some((c) => c.id === message.entry.id)) return;
        room = { ...room, chat: [...room.chat, message.entry].slice(-HISTORY) };
        on.chat?.(message.entry);
        return show("chat");
      }
      if (message.type === "room") { room = { ...room, ...message.room, chat: room.chat }; show(message.what); }
    });
    const lost = () => {
      if (line !== opened) return;
      line = null;
      clearInterval(pinging);
      if (!closed) again();
    };
    opened.onClose(lost);
    clearInterval(pinging);
    pinging = setInterval(() => {
      if (now() - heard > GONE_AFTER) { opened.close(); return lost(); }
      ping();
    }, PING_EVERY);
    opened.send({ type: "hello", id: me.id, key: me.key, name: cleanName(me.name), friend: me.friend });
  }

  /* ---------- Getting in ---------- */

  function again() {
    if (closed) return;
    on.status?.("looking");
    // Those who have been here longest try first, so two people don't both start the room.
    const turn = Math.max(0, room.people.findIndex((p) => p.id === me.id) - 1);
    waiting = setTimeout(enter, Math.min(8000, 300 + turn * 1500 + tries * 900));
  }

  async function enter() {
    if (closed) return;
    tries++;
    try {
      const opened = await network.join(code);
      if (closed) return opened.close();
      return sit(opened);
    } catch (error) {
      if (closed) return;
      if (error?.kind !== "nobody") { if (tries > 5) on.status?.("trouble"); return again(); }
    }
    try {
      const opened = await network.host(code);
      if (closed) return opened.close();
      keep(opened);
    } catch { again(); } // Someone else got there first: join them.
  }

  function send(message) { if (hub) act(me.id, message); else line?.send(message); }

  function close() {
    if (closed) return;
    line?.send({ type: "bye" });
    closed = true;
    clearTimeout(waiting);
    clearInterval(pinging);
    stopKeeping();
    line?.close();
    hub?.close();
    line = hub = null;
  }

  on.status?.("looking");
  enter();

  return {
    code,
    get room() { return room; },
    get isDj() { return isDj(); },
    get keeping() { return Boolean(hub); },
    now: roomNow,
    say: (words) => send({ type: "say", text: words }),
    rename(name) { me.name = name; send({ type: "name", name }); },
    ask: (uri) => send({ type: "ask", uri }),
    vote: (uri) => send({ type: "vote", uri }),
    skip: () => send({ type: "skip" }),
    setJam: (jam) => send({ type: "jam", on: jam }),
    drop: (uri) => send({ type: "drop", uri }),
    hand: (to) => send({ type: "hand", to }),
    setDeck: (deck) => { if (isDj()) send({ type: "deck", deck }); },
    setMood: (mood) => { if (isDj()) send({ type: "mood", mood }); },
    close
  };
}
