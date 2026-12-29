// The crate of records: search, playlists, liked songs and recent plays. Without an account it holds the open shelf instead.
import { errorMessage } from "./player.js";
import { spotifyUri, kindOf } from "./shelf.js";

const TABS = { playlists: "Playlists", liked: "Liked", recent: "Recent" };
const EMPTY = {
  playlists: "No playlists yet. Search for an album instead.",
  liked: "Songs you like on Spotify will be here.",
  recent: "Nothing played lately. Put something on."
};

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function createCrate({ root, library, shelf, isOpen = () => false, onPlay }) {
  const search = root.querySelector("#crate-search"), tabs = root.querySelector("#crate-tabs"), list = root.querySelector("#crate-list");
  let tab = "playlists", visit = 0, playing = "";

  for (const [key, name] of Object.entries(TABS)) {
    const button = make("button", "tab", name);
    button.dataset.tab = key;
    button.addEventListener("click", () => { tab = key; search.value = ""; show(); });
    tabs.append(button);
  }

  /** One line in the list: picture, title, who it's by. */
  function row(item, action) {
    const line = make("li");
    const button = make("button", "entry");
    button.disabled = item.playable === false;
    const picture = item.picture ? make("img") : make("span", "no-cover");
    if (item.picture) Object.assign(picture, { src: item.thumb || item.picture, alt: "", loading: "lazy", width: 48, height: 48 });
    const words = make("span", "words");
    words.append(make("span", "title", item.title), make("span", "by", item.by));
    button.append(picture, words);
    button.dataset.uri = item.uri;
    button.addEventListener("click", action);
    line.append(button);
    return line;
  }
  const mark = () => list.querySelectorAll(".entry").forEach((entry) => entry.toggleAttribute("aria-current", entry.dataset.uri === playing));

  const say = (text) => list.replaceChildren(make("li", "note", text));

  /** Fills the list, unless something else was asked for in the meantime. */
  async function fill(load, draw) {
    const mine = ++visit;
    say("Looking through the crate…");
    try {
      const found = await load();
      if (mine !== visit) return;
      list.replaceChildren();
      root.querySelector(".crate-scroll").scrollTop = 0;
      draw(found);
      mark();
    } catch (error) {
      if (mine !== visit) return;
      say(errorMessage(error));
      const again = make("button", "text-button", "Try again");
      again.addEventListener("click", () => fill(load, draw));
      list.append(again);
    }
  }

  /** Adds a page of results, and a button for the next one. */
  function addPage({ items, next }, more, toRow) {
    list.append(...items.map(toRow));
    if (next === null) return;
    const line = make("li"), button = make("button", "text-button more", "Show more");
    button.addEventListener("click", async () => {
      const mine = visit;
      button.disabled = true;
      try {
        const page = await more(next);
        if (mine !== visit) return;
        line.remove();
        addPage(page, more, toRow);
        mark();
      } catch (error) {
        button.disabled = false;
        button.textContent = `${errorMessage(error)} Try again`;
      }
    });
    line.append(button);
    list.append(line);
  }

  const recordRow = (record) => row(record, () => openRecord(record));
  /** Songs picked from a loose list carry on through the rest of that list. */
  function songRows(songs) {
    return (song) => {
      songs.push(song);
      return row(song, () => {
        const from = songs.indexOf(song);
        onPlay({ songs: songs.slice(from, from + 100).filter((s) => s.playable).map((s) => s.uri) });
      });
    };
  }

  /** The open shelf: ready records, anything pasted, and a way to find more on Spotify. */
  function showShelf() {
    const words = search.value.trim(), uri = spotifyUri(words);
    if (uri) return fill(() => shelf.add(uri), (found) => {
      search.value = "";
      showShelf();
      play(found);
    });
    fill(() => Promise.all(shelf.uris().map((each) => shelf.look(each).catch(() => null))), (found) => {
      if (/^https?:|^spotify:/i.test(words)) list.append(make("li", "note", "That isn't a link to a song, album or playlist on Spotify."));
      else if (words) {
        const line = make("li", "find"), link = make("a", "text-button", `Find “${words}” on Spotify`);
        Object.assign(link, { href: `https://open.spotify.com/search/${encodeURIComponent(words)}`, target: "_blank", rel: "noopener" });
        line.append(link, make("p", "small", "On Spotify, choose Share, then Copy link, and paste it above."));
        list.append(line);
      }
      const known = found.filter(Boolean), match = known.filter((record) => record.title.toLowerCase().includes(words.toLowerCase()));
      if (!known.length) return list.append(make("li", "note", "Couldn't reach Spotify. Check your connection."));
      list.append(...match.map((record) => row({ ...record, picture: record.thumb }, () => play(record))));
    });
  }
  const play = (record) => onPlay(["track", "episode"].includes(kindOf(record.uri)) ? { songs: [record.uri] } : { record: record.uri });

  function show() {
    tabs.hidden = isOpen();
    search.placeholder = isOpen() ? "Paste a Spotify link, or type a name" : "Songs, albums, playlists";
    if (isOpen()) return showShelf();
    tabs.querySelectorAll(".tab").forEach((button) => button.setAttribute("aria-pressed", !search.value.trim() && button.dataset.tab === tab));
    const words = search.value.trim();
    if (words) return fill(() => library.search(words), ({ songs, albums, playlists }) => {
      if (!songs.length && !albums.length && !playlists.length) return say(`Nothing in the crate for “${words}”.`);
      const section = (name, items, toRow) => { if (items.length) list.append(make("li", "heading", name), ...items.map(toRow)); };
      section("Songs", songs, songRows([]));
      section("Albums", albums, recordRow);
      section("Playlists", playlists, recordRow);
    });
    const load = library[tab], toRow = tab === "playlists" ? recordRow : songRows([]);
    fill(() => load(), (page) => (page.items.length ? addPage(page, load, toRow) : say(EMPTY[tab])));
  }

  function openRecord(record) {
    const top = () => {
      const back = make("button", "back", "Back");
      back.addEventListener("click", show);
      const start = make("button", "text-button primary", "Play this record");
      start.addEventListener("click", () => onPlay({ record: record.uri }));
      const head = make("li", "record-head");
      const words = make("div", "words");
      words.append(make("h3", "", record.title), make("p", "", record.by), start);
      if (record.picture) head.append(Object.assign(make("img"), { src: record.picture, alt: "" }));
      head.append(words);
      const line = make("li");
      line.append(back);
      list.append(line, head);
    };
    const load = (from) => library.songs(record, from);
    // Spotify keeps some playlists' contents to itself, but still lets them be played whole.
    fill(() => load().catch((error) => { if (error.status === 403 || error.status === 404) return null; throw error; }), (page) => {
      top();
      if (!page?.items.length) return list.append(make("li", "note", page ? "This one is empty." : "Spotify doesn't share this playlist's songs, but you can still play it."));
      addPage(page, load, (song) => row(song, () => onPlay({ record: record.uri, song: song.uri })));
    });
  }

  let typing;
  search.addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(show, 350); });
  root.querySelector("form").addEventListener("submit", (event) => { event.preventDefault(); clearTimeout(typing); show(); });

  return {
    /** Loads the current tab; called each time the crate is opened. */
    open() { if (isOpen() || !list.children.length || tab === "recent" || list.querySelector(".note")) show(); },
    clear() { visit++; list.replaceChildren(); search.value = ""; },
    setPlaying(uri) { playing = uri || ""; mark(); }
  };
}
