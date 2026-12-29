// Friends, without a server: everyone's browser keeps its own list, and they call each other
// directly. A request or an invitation arrives only while the other person has the site open,
// so requests wait here and are tried again until they do.
//
// Being friends means sharing a secret nobody else has. It is handed over once, when a request is
// accepted, straight to the address the request came from. After that both sides prove they
// know it without ever saying it again, so nobody can pass themselves off as a friend.
//
// No DOM here, and the network is passed in, so it can be tested in Node.
import { cleanCode, cleanName } from "./party.js";

export const MAX_FRIENDS = 200;
const MAX_ASKED = 20, MAX_REQUESTS = 20, MAX_STRANGERS = 12;
const PING_EVERY = 20000, GONE_AFTER = 65000, PATIENCE = 10000;
const RETRY_ASKED = 45000, RETRY_FRIENDS = 300000, RETRY_HOST = 15000;
const FORGET_NO = 7 * 86400000, FORGET_ASKED = 30 * 86400000, INVITE_LASTS = 15 * 60000;
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"; // none that look alike

const letters = (count) => [...crypto.getRandomValues(new Uint8Array(count))].map((b) => LETTERS[b % LETTERS.length]).join("");
const isId = (id) => typeof id === "string" && /^[a-hjkmnp-z2-9]{16}$/.test(id);
const isSecret = (secret) => typeof secret === "string" && /^[a-z0-9]{32,64}$/.test(secret);
const isNonce = (nonce) => typeof nonce === "string" && /^[a-z0-9]{24}$/.test(nonce);
const address = (id) => `friend-${id}`;

/** A friend code out of whatever was pasted: the code itself, with or without dashes, or a link ending in it. */
export function cleanFriendCode(pasted) {
  const code = String(pasted ?? "").trim().toLowerCase().split(/[#=/?&]+/).pop().replace(/[\s-]/g, "");
  return isId(code) ? code : null;
}
export const showCode = (id) => id.match(/.{4}/g).join("-");

/** Who this browser is to its friends: the same every time, until its storage is cleared. */
export function identity(storage) {
  let kept = null;
  try { kept = JSON.parse(storage.getItem("friend-me")); } catch { /* damaged: start again */ }
  if (!isId(kept?.id) || !isSecret(kept?.key)) {
    kept = { id: letters(16), key: letters(40) };
    storage.setItem("friend-me", JSON.stringify(kept));
  }
  return { id: kept.id, key: kept.key, name: storage.getItem("room-name") || "" };
}

async function hmac(secret, words) {
  const bytes = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", bytes.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, bytes.encode(words)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Hears one message at a time: checking a signature takes a moment, and the next must wait for it. */
function inTurn(line, handle) {
  let last = Promise.resolve();
  return (message) => { last = last.then(() => handle(message)).catch(() => line.close()); };
}

/** The list as it should be, from storage or an account: anything unexpected is left out. */
export function cleanBook(book) {
  const list = (value, most, keep) => {
    const seen = new Set();
    return (Array.isArray(value) ? value : []).map((each) => {
      if (!isId(each?.id) || seen.has(each.id)) return null;
      const kept = keep(each);
      if (kept) seen.add(each.id);
      return kept;
    }).filter(Boolean).slice(0, most);
  };
  const at = (value) => (Number.isFinite(value) ? value : 0);
  return {
    changed: at(book?.changed),
    // waiting: accepted here, but they haven't heard yet. ticket: what their request came with.
    friends: list(book?.friends, MAX_FRIENDS, (f) => isSecret(f.token) && { id: f.id, name: cleanName(f.name), token: f.token, ...(f.waiting && isSecret(f.ticket) ? { waiting: true, ticket: f.ticket } : {}) }),
    asked: list(book?.asked, MAX_ASKED, (a) => ({ id: a.id, name: cleanName(a.name), at: at(a.at), got: Boolean(a.got) })),
    requests: list(book?.requests, MAX_REQUESTS, (r) => isSecret(r.ticket) && { id: r.id, name: cleanName(r.name), ticket: r.ticket, at: at(r.at) }),
    refused: list(book?.refused, 200, (r) => ({ id: r.id, at: at(r.at) })),
    blocked: list(book?.blocked, 500, (b) => ({ id: b.id, name: cleanName(b.name) }))
  };
}

/**
 * me: { id, key, name } from identity(). network: { join(code) → line, host(code) → hub }, the same as for rooms.
 * on: { change(), request({ id, name }), invite({ id, name, room, at }) }
 */
export function createFriends({ me, network, storage, on = {}, now = Date.now, timers = globalThis, sign = hmac }) {
  const { setTimeout, clearTimeout, setInterval, clearInterval } = timers;
  let book = read(), running = false, hub = null, beat = null, retry = null, strangers = 0, arrivals = [];
  const lines = new Map(); // id → the open lines to that friend, each { line, heard, invited }
  const calling = new Set(), called = new Map(); // who is being tried now, and when each was last tried
  const outbox = new Map(); // invitations waiting for someone to appear: id → { room, at }
  let invites = [];

  function read() { try { return cleanBook(JSON.parse(storage.getItem("friends"))); } catch { return cleanBook(null); } }
  function save(next) {
    book = { ...book, ...next, changed: now() };
    storage.setItem("friends", JSON.stringify(book));
    on.change?.();
  }
  const without = (list, id) => list.filter((each) => each.id !== id);
  const friend = (id) => book.friends.find((f) => f.id === id);
  const isBlocked = (id) => book.blocked.some((b) => b.id === id);
  const online = (id) => Boolean(lines.get(id)?.size);
  /** Goes with a request to one person only, so their answer can't come from anyone else. */
  const ticketFor = (id) => sign(me.key, `ticket|${me.id}|${id}`);

  function befriend(id, name, token, more = {}) {
    save({
      friends: [...without(book.friends, id), { id, name: cleanName(name), token, ...more }].slice(-MAX_FRIENDS),
      requests: without(book.requests, id), refused: without(book.refused, id),
      asked: more.waiting ? book.asked : without(book.asked, id)
    });
  }

  /* ---------- An open line to a friend ---------- */

  function trust(id, line, name) {
    if (!friend(id)) return line.close();
    const entry = { line, heard: now(), invited: -Infinity };
    if (!lines.has(id)) lines.set(id, new Set());
    lines.get(id).add(entry);
    if (name && cleanName(name) !== friend(id).name) rename(id, name);
    line.onClose(() => { if (lines.get(id)?.delete(entry)) on.change?.(); });
    const waiting = outbox.get(id);
    outbox.delete(id);
    if (waiting && now() - waiting.at < INVITE_LASTS) line.send({ type: "invite", room: waiting.room });
    on.change?.();
    return entry;
  }
  const rename = (id, name) => save({ friends: book.friends.map((f) => (f.id === id ? { ...f, name: cleanName(name) } : f)) });

  function hear(id, entry, message) {
    entry.heard = now();
    if (!friend(id)) return entry.line.close();
    if (message.type === "name" && cleanName(message.name) !== friend(id).name) return rename(id, message.name);
    if (message.type === "remove") return drop(id);
    if (message.type === "invite") {
      const room = cleanCode(message.room);
      if (!room || now() - entry.invited < 5000) return;
      entry.invited = now();
      const invite = { id, name: friend(id).name, room, at: now() };
      invites = [...invites.filter((i) => i.id !== id), invite].slice(-10);
      on.invite?.(invite);
      on.change?.();
    }
  }

  function hangUp(id) {
    const open = [...(lines.get(id) || [])];
    lines.delete(id);
    open.forEach(({ line }) => line.close());
  }
  function drop(id) {
    hangUp(id);
    outbox.delete(id);
    invites = invites.filter((i) => i.id !== id);
    save({ friends: without(book.friends, id) });
  }

  /* ---------- Calling someone ---------- */

  async function call(id) {
    if (!running || calling.has(id) || online(id) || isBlocked(id)) return;
    if (!friend(id) && !book.asked.some((a) => a.id === id)) return;
    calling.add(id);
    called.set(id, now());
    try { await talk(id, await network.join(address(id))); } catch { /* not here just now */ } finally { calling.delete(id); }
  }

  /** Finishes once they've answered, or haven't in time. */
  function talk(id, line) {
    return new Promise((done) => {
      const late = setTimeout(() => line.close(), PATIENCE);
      const nonce = letters(24);
      let entry = null, said = "";
      const settle = () => { clearTimeout(late); done(); };
      line.onClose(settle);
      line.onMessage(inTurn(line, async (message) => {
        if (!message || typeof message !== "object") return;
        if (entry) return hear(id, entry, message);
        const known = friend(id);
        if (message.type === "who" && !said && isNonce(message.nonce)) {
          if (known?.waiting) { said = "accept"; return line.send({ type: said, id: me.id, name: me.name, ticket: known.ticket, token: known.token }); }
          if (known) { said = "hello"; return line.send({ type: said, id: me.id, nonce, proof: await sign(known.token, `hello|${me.id}|${id}|${message.nonce}`) }); }
          said = "request";
          return line.send({ type: said, id: me.id, name: me.name, ticket: await ticketFor(id) });
        }
        if (message.type === "got" && said === "request") {
          save({ asked: book.asked.map((a) => (a.id === id ? { ...a, got: true } : a)) });
          return line.close();
        }
        if (message.type === "paired" && said === "accept" && known) {
          befriend(id, known.name, known.token);
          entry = trust(id, line);
          return settle();
        }
        if (message.type === "yes" && said === "hello" && known && message.proof === await sign(known.token, `yes|${id}|${me.id}|${nonce}`)) {
          entry = trust(id, line, message.name);
          line.send({ type: "name", name: me.name });
          return settle();
        }
        line.close();
      }));
      line.send({ type: "knock" });
      if (!running) line.close();
    });
  }

  /* ---------- Being called ---------- */

  function greet(line) {
    if (strangers >= MAX_STRANGERS) return line.close();
    strangers++;
    const nonce = letters(24);
    let entry = null, who = null, asked = false, spoke = false, counted = true;
    const known = () => { if (counted) { counted = false; strangers--; } clearTimeout(late); };
    const late = setTimeout(() => line.close(), PATIENCE);
    line.onClose(known);
    line.onMessage(inTurn(line, async (message) => {
      if (!message || typeof message !== "object") return;
      if (entry) return hear(who, entry, message);
      if (message.type === "knock" && !asked) { asked = true; return line.send({ type: "who", nonce }); }
      if (!asked || spoke || !isId(message.id) || message.id === me.id || isBlocked(message.id)) return line.close();
      spoke = true; // one chance each
      const { id } = message;

      if (message.type === "hello") {
        const { token } = friend(id) || {};
        if (!token || !isNonce(message.nonce) || message.proof !== await sign(token, `hello|${id}|${me.id}|${nonce}`)) return line.close();
        if (friend(id)?.waiting) befriend(id, friend(id).name, token); // they had the good news after all
        who = id;
        known();
        line.send({ type: "yes", name: me.name, proof: await sign(token, `yes|${me.id}|${id}|${message.nonce}`) });
        entry = trust(id, line); // after answering, since a waiting invitation goes straight out
        return;
      }
      if (message.type === "accept") {
        // Only the person I asked was given this ticket.
        if (!book.asked.some((a) => a.id === id) || !isSecret(message.token) || message.ticket !== await ticketFor(id)) return line.close();
        if (friend(id)?.waiting && me.id < id) return line.close(); // we both said yes at once: mine counts
        befriend(id, message.name, message.token);
        who = id;
        known();
        line.send({ type: "paired" });
        entry = trust(id, line);
        return;
      }
      if (message.type === "request" && isSecret(message.ticket)) take(id, message);
      line.send({ type: "got" }); // said to everyone, whatever became of it
      setTimeout(() => line.close(), 400);
    }));
  }

  function take(id, { name, ticket }) {
    if (friend(id)?.waiting) { setTimeout(() => call(id), 500); return; } // already accepted: tell them so
    if (book.refused.some((r) => r.id === id && now() - r.at < FORGET_NO)) return;
    const before = book.requests.find((r) => r.id === id);
    if (before) { if (before.ticket !== ticket) save({ requests: book.requests.map((r) => (r.id === id ? { ...r, ticket } : r)) }); return; }
    arrivals = arrivals.filter((at) => now() - at < 60000);
    if (arrivals.length >= 5 || book.requests.length >= MAX_REQUESTS) return;
    arrivals.push(now());
    const request = { id, name: cleanName(name), ticket, at: now() };
    save({ requests: [...book.requests, request] });
    on.request?.({ id, name: request.name });
  }

  /* ---------- Staying in touch ---------- */

  async function open() {
    if (!running || hub) return;
    try {
      const opened = await network.host(address(me.id));
      if (!running || hub) return opened.close();
      hub = opened;
      hub.onGuest(greet);
      hub.onClose(() => { if (hub === opened) { hub = null; if (running) retry = setTimeout(open, RETRY_HOST); } });
      on.change?.();
    } catch { if (running) retry = setTimeout(open, RETRY_HOST); } // most likely another tab has it
  }

  let sweeping = false;
  /** Tries those who are owed something, and now and then friends who seem to be away. */
  async function sweep() {
    if (sweeping) return;
    sweeping = true;
    const due = (id, every) => now() - (called.get(id) ?? -Infinity) >= every;
    const queue = [
      ...book.friends.filter((f) => !online(f.id) && due(f.id, f.waiting || outbox.has(f.id) ? RETRY_ASKED : RETRY_FRIENDS)),
      ...book.asked.filter((a) => !friend(a.id) && due(a.id, a.got ? RETRY_FRIENDS : RETRY_ASKED))
    ].map((each) => each.id);
    const worker = async () => { while (running && queue.length) await call(queue.shift()); };
    await Promise.all([worker(), worker(), worker()]);
    sweeping = false;
  }

  function tick() {
    for (const [id, open] of lines) {
      for (const entry of [...open]) {
        if (now() - entry.heard > GONE_AFTER) entry.line.close(); else entry.line.send({ type: "ping" });
      }
      if (!open.size) lines.delete(id);
    }
    const fresh = invites.filter((i) => now() - i.at < INVITE_LASTS);
    if (fresh.length !== invites.length) { invites = fresh; on.change?.(); }
    if (book.asked.some((a) => now() - a.at > FORGET_ASKED)) save({ asked: book.asked.filter((a) => now() - a.at <= FORGET_ASKED) });
    sweep();
  }

  function start() {
    if (running || !me.name.trim()) return;
    running = true;
    open();
    beat = setInterval(tick, PING_EVERY);
    sweep();
    on.change?.();
  }
  function stop() {
    running = false;
    clearInterval(beat);
    clearTimeout(retry);
    [...lines.keys()].forEach(hangUp);
    called.clear();
    const closing = hub;
    hub = null;
    closing?.close();
    on.change?.();
  }

  /* ---------- What a person can do ---------- */

  /** Asks someone to be friends. Says what came of it: "asked", "accepted", "already", "self", "wrong", "blocked" or "full". */
  function add({ id, name } = {}) {
    if (!isId(id)) return "wrong";
    if (id === me.id) return "self";
    if (isBlocked(id)) return "blocked";
    if (friend(id)) return "already";
    if (book.friends.length >= MAX_FRIENDS || book.asked.length >= MAX_ASKED) return "full";
    if (book.requests.some((r) => r.id === id)) return accept(id) ? "accepted" : "full";
    if (!book.asked.some((a) => a.id === id)) save({ asked: [...book.asked, { id, name: name ? cleanName(name) : showCode(id), at: now(), got: false }], refused: without(book.refused, id) });
    call(id);
    return "asked";
  }
  function accept(id) {
    const request = book.requests.find((r) => r.id === id);
    if (!request || (book.friends.length >= MAX_FRIENDS && !friend(id))) return false;
    hangUp(id);
    befriend(id, request.name, letters(40), { waiting: true, ticket: request.ticket });
    call(id);
    return true;
  }
  function remove(id) {
    if (!friend(id)) return;
    for (const { line } of lines.get(id) || []) line.send({ type: "remove" });
    drop(id);
  }

  return {
    get me() { return { id: me.id, name: me.name }; },
    get code() { return showCode(me.id); },
    get running() { return running; },
    get list() {
      return book.friends.map(({ id, name, waiting }) => ({ id, name, online: online(id), waiting: Boolean(waiting) }))
        .sort((a, b) => b.online - a.online || a.name.localeCompare(b.name));
    },
    get asked() { return book.asked.filter((a) => !friend(a.id)).map(({ id, name }) => ({ id, name })); },
    get requests() { return book.requests.map(({ id, name }) => ({ id, name })); },
    get invites() { return invites; },
    get blocked() { return book.blocked; },
    start, stop, add, accept, remove,
    addByCode: (pasted) => add({ id: cleanFriendCode(pasted) }),
    decline: (id) => save({ requests: without(book.requests, id), refused: [...without(book.refused, id), { id, at: now() }].slice(-200) }),
    cancel: (id) => save({ asked: without(book.asked, id) }),
    block(id, name) {
      if (!isId(id) || id === me.id) return;
      const known = friend(id)?.name || book.requests.find((r) => r.id === id)?.name || name;
      hangUp(id);
      outbox.delete(id);
      invites = invites.filter((i) => i.id !== id);
      save({
        friends: without(book.friends, id), requests: without(book.requests, id), asked: without(book.asked, id),
        blocked: [...without(book.blocked, id), { id, name: cleanName(known) }].slice(-500)
      });
    },
    unblock: (id) => save({ blocked: without(book.blocked, id) }),
    /** Invites a friend to a room. "sent", or "waiting" until they open the site (for a quarter of an hour). */
    invite(id, room) {
      const code = cleanCode(room), open = [...(lines.get(id) || [])][0];
      if (!friend(id) || !code) return "wrong";
      if (open) { open.line.send({ type: "invite", room: code }); return "sent"; }
      outbox.set(id, { room: code, at: now() });
      call(id);
      return "waiting";
    },
    dismiss(id) { invites = invites.filter((i) => i.id !== id); on.change?.(); },
    rename(name) {
      me.name = cleanName(name);
      for (const open of lines.values()) for (const { line } of open) line.send({ type: "name", name: me.name });
      on.change?.();
    },
    /** Another tab changed the list. */
    reload() {
      book = read();
      for (const id of [...lines.keys()]) if (!friend(id)) hangUp(id);
      on.change?.();
    },
    /** Everything needed to be the same person on another device. It holds secrets: only for this person's own account. */
    snapshot: () => ({ me: { id: me.id, key: me.key }, book }),
    /** Takes on what an account remembers. Whichever list changed last wins. */
    restore(kept) {
      if (!isId(kept?.me?.id) || !isSecret(kept.me.key)) return false;
      const theirs = cleanBook(kept.book), same = kept.me.id === me.id;
      if (same && theirs.changed <= book.changed) return false;
      const again = running;
      if (again) stop();
      // Friends made here under another code know this browser by that code, so they have to be asked again.
      const extra = same ? [] : book.friends.filter((f) => f.id !== kept.me.id && !theirs.friends.some((t) => t.id === f.id));
      Object.assign(me, { id: kept.me.id, key: kept.me.key });
      storage.setItem("friend-me", JSON.stringify({ id: me.id, key: me.key }));
      book = theirs;
      save({ asked: [...theirs.asked, ...extra.filter((f) => !theirs.asked.some((a) => a.id === f.id)).map(({ id, name }) => ({ id, name, at: now(), got: false }))].slice(0, MAX_ASKED) });
      if (again) start();
      return true;
    }
  };
}
