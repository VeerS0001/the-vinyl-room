// The side panel for listening together: who is here, what's been asked for, and the chat.
import { cleanCode, cleanName, nextAsked, MAX_PEOPLE } from "./party.js";

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
const button = (className, text, action) => { const node = make("button", className, text); node.type = "button"; node.addEventListener("click", action); return node; };

/** A colour of their own for everyone, always the same one. */
const HUES = ["#e8a45c", "#8fb8de", "#d98a8a", "#a3c585", "#c79be0", "#e0c566", "#7fc7b8", "#e59ac0"];
export const hueOf = (id) => HUES[[...String(id)].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) >>> 0, 7) % HUES.length];

/** act: { start(name), join(code, name), leave(), link(code), say, ask, vote, play(uri), drop, hand, setJam, songOf(uri) } */
export function createPartyPanel({ root, act, name: known, onUnread }) {
  const body = root.querySelector("#party-body");
  let party = null, status = "", unread = 0, invited = null;
  let parts = null;
  const isOpen = () => root.classList.contains("open");

  /* ---------- Before going in ---------- */

  function lobby(message) {
    parts = null;
    const form = make("form", "lobby");
    const nameField = Object.assign(make("input"), { type: "text", maxLength: 24, value: known() || "", autocomplete: "nickname", placeholder: "What friends call you", id: "party-name" });
    const nameLabel = Object.assign(make("label", "", "Your name"), { htmlFor: "party-name" });
    const problem = make("p", "problem", message || "");
    problem.setAttribute("role", "alert");
    const named = () => {
      if (nameField.value.trim()) return cleanName(nameField.value);
      problem.textContent = "Add your name first, so friends know who came in.";
      nameField.focus();
      return null;
    };
    const go = make("button", "text-button primary wide", invited ? "Join the room" : "Start a room");
    go.type = "submit";
    form.append(make("p", "lead", invited ? "You've been invited to listen together." : `Hear the same song at the same moment, up to ${MAX_PEOPLE} of you, wherever you are.`), nameLabel, nameField, go, problem);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const name = named();
      if (name) invited ? act.join(invited, name) : act.start(name);
    });
    body.replaceChildren(form);
    if (invited) {
      form.append(button("quiet", "Start my own room instead", () => { invited = null; lobby(); }));
    } else {
      const join = make("form", "join");
      const code = Object.assign(make("input"), { type: "text", placeholder: "amber-needle-…", autocomplete: "off", spellcheck: false, id: "party-code", autocapitalize: "none" });
      const label = Object.assign(make("label", "", "Have an invite? Paste its link or code"), { htmlFor: "party-code" });
      const row = make("div", "field-row"), enter = make("button", "text-button", "Join");
      row.append(code, enter);
      join.append(label, row);
      join.addEventListener("submit", (event) => {
        event.preventDefault();
        const found = cleanCode(code.value.trim().toLowerCase().split(/[#=\s/]+/).pop());
        if (!found) { problem.textContent = "That doesn't look like an invite. It should end in something like amber-needle-k3f9x2mp."; return; }
        const name = named();
        if (name) act.join(found, name);
      });
      body.append(join);
    }
    body.append(make("p", "small", "Everyone plays the music from their own Spotify Premium. Only the song and its position are shared, straight between your browsers."));
  }

  /* ---------- In the room ---------- */

  function build() {
    const top = make("div", "party-top");
    const invite = make("div", "invite");
    const words = make("div");
    words.append(make("span", "small", "Invite friends"), make("strong", "", party.code));
    const copy = button("text-button", "Copy link", async () => {
      const link = act.link(party.code);
      try { await navigator.clipboard.writeText(link); copy.textContent = "Copied"; } catch { prompt("Copy this link:", link); }
      setTimeout(() => { copy.textContent = "Copy link"; }, 1800);
    });
    invite.append(words, copy);
    const people = make("ul", "people");
    people.setAttribute("aria-label", "In the room");
    const modes = make("div", "modes");
    modes.setAttribute("role", "group");
    modes.setAttribute("aria-label", "Who chooses the music");
    const dj = button("", "DJ", () => act.setJam(false)), jam = button("", "Jam", () => act.setJam(true));
    modes.append(dj, jam);
    const how = make("p", "small how");
    top.append(invite, people, modes, how);

    const asks = make("section", "asks");
    const chat = make("ol", "chat");
    chat.setAttribute("aria-live", "polite");
    chat.setAttribute("aria-label", "Chat");
    const form = make("form", "say");
    const field = Object.assign(make("input"), { type: "text", maxLength: 300, placeholder: "Say something", autocomplete: "off", enterKeyHint: "send" });
    field.setAttribute("aria-label", "Say something");
    const sendButton = make("button", "icon-button");
    sendButton.setAttribute("aria-label", "Send");
    sendButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M12.500 6l6 6-6 6"/></svg>';
    form.append(field, sendButton);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!field.value.trim()) return;
      act.say(field.value);
      field.value = "";
    });
    const scroll = make("div", "party-scroll");
    scroll.append(asks, chat);
    const leave = button("quiet", "Leave the room", act.leave);
    top.append(leave);
    body.replaceChildren(top, scroll, form);
    parts = { people, modes, dj, jam, how, asks, chat, scroll, field, seen: new Set() };
  }

  function drawPeople() {
    const { room, isDj } = party;
    parts.people.replaceChildren(...room.people.map((person) => {
      const line = make("li");
      const dot = make("span", "face", person.name.slice(0, 1).toUpperCase());
      dot.style.background = hueOf(person.id);
      line.append(dot, make("span", "who", person.id === act.me() ? `${person.name} (you)` : person.name));
      if (person.id === room.dj) line.append(make("span", "badge", room.jam ? "Host" : "DJ"));
      else if (isDj) line.append(button("quiet", room.jam ? "Make host" : "Make DJ", () => act.hand(person.id)));
      return line;
    }));
    parts.dj.setAttribute("aria-pressed", !room.jam);
    parts.jam.setAttribute("aria-pressed", room.jam);
    parts.dj.disabled = parts.jam.disabled = !isDj;
    const host = room.people.find((p) => p.id === room.dj)?.name || "Someone";
    parts.how.textContent = room.jam ? "Everyone adds songs and votes. The most wanted plays next."
      : isDj ? "You choose the records. Everyone hears what you play." : `${host} chooses the records. Pick any song to ask for it.`;
  }

  let asksShown = "";
  function drawAsks() {
    const { room, isDj } = party, me = act.me();
    const list = room.jam ? [...room.asks].sort((a, b) => b.votes.length - a.votes.length) : room.asks;
    const now = JSON.stringify([list, isDj, room.jam]);
    if (now === asksShown) return;
    asksShown = now;
    parts.asks.replaceChildren();
    if (!list.length) {
      if (room.jam) parts.asks.append(make("h3", "", "Up next"), make("p", "small", "Nothing yet. Open Records and add the first song."));
      return;
    }
    const items = make("ul");
    const next = room.jam && nextAsked(room.asks);
    for (const ask of list) {
      const line = make("li", ask === next ? "next" : ""), picture = make("span", "no-cover"), words = make("span", "words");
      const title = make("span", "title", ask.uri.startsWith("demo:") ? "A show record" : "A song"), by = make("span", "by", `from ${ask.name}`);
      words.append(title, by);
      line.append(picture, words);
      act.songOf(ask.uri)?.then((song) => {
        if (!song) return;
        title.textContent = song.title;
        by.textContent = `${song.by} · from ${ask.name}`;
        if (song.picture) picture.replaceWith(Object.assign(make("img"), { src: song.picture, alt: "", width: 40, height: 40 }));
      }).catch(() => {});
      if (room.jam) {
        const vote = button("vote", String(ask.votes.length), () => act.vote(ask.uri));
        vote.setAttribute("aria-pressed", ask.votes.includes(me));
        vote.setAttribute("aria-label", `${ask.votes.length} ${ask.votes.length === 1 ? "vote" : "votes"}. ${ask.votes.includes(me) ? "Take yours back" : "Vote for it"}`);
        line.append(vote);
      }
      if (isDj) line.append(button("text-button small-button", "Play", () => act.play(ask.uri)));
      if (isDj || ask.from === me) {
        const drop = button("quiet cross", "×", () => act.drop(ask.uri));
        drop.setAttribute("aria-label", "Take it off the list");
        line.append(drop);
      }
      items.append(line);
    }
    parts.asks.append(make("h3", "", room.jam ? "Up next" : "Asked for"), items);
  }

  function addChat(entry) {
    if (!parts || parts.seen.has(entry.id)) return;
    parts.seen.add(entry.id);
    const { scroll, chat } = parts;
    const atEnd = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 80;
    const line = make("li", entry.note ? "note" : entry.from === act.me() ? "mine" : "");
    if (entry.note) line.textContent = entry.text;
    else {
      const follows = chat.lastElementChild?.dataset.from === entry.from;
      line.dataset.from = entry.from;
      if (!follows && entry.from !== act.me()) {
        const who = make("span", "who", entry.name);
        who.style.color = hueOf(entry.from);
        line.append(who);
      }
      line.append(make("span", "words", entry.text));
    }
    chat.append(line);
    while (chat.children.length > 120) chat.firstElementChild.remove();
    if (atEnd || entry.from === act.me()) scroll.scrollTop = scroll.scrollHeight;
  }

  function draw() {
    if (!party) return;
    if (status !== "in" && !party.room.people.length) {
      parts = null;
      const wait = make("div", "looking");
      wait.append(make("p", "lead", status === "trouble" ? "Still trying to reach the room. Some networks block direct connections." : "Finding the room…"), button("text-button", "Stop", act.leave));
      return body.replaceChildren(wait);
    }
    if (!parts) { build(); asksShown = ""; party.room.chat.forEach(addChat); }
    drawPeople();
    drawAsks();
    root.classList.toggle("away", status !== "in");
  }

  lobby();
  return {
    enter(next) { party = next; status = "looking"; parts = null; draw(); },
    leave(message) { party = null; parts = null; unread = 0; onUnread(0); root.classList.remove("away"); lobby(message); },
    invite(code) { invited = code; if (!party) lobby(); },
    setStatus(next) { status = next; draw(); },
    change: draw,
    chat(entry) {
      addChat(entry);
      if (!entry.note && entry.from !== act.me() && !isOpen()) onUnread(++unread, entry);
    },
    opened() {
      unread = 0;
      onUnread(0);
      if (parts) { parts.scroll.scrollTop = parts.scroll.scrollHeight; if (matchMedia("(pointer: fine)").matches) parts.field.focus(); }
      else body.querySelector("input")?.focus();
    }
  };
}
