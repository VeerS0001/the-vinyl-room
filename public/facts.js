// Everything that can be found out about a song, for the back of its cover. Spotify's own answer comes first, when a
// library is connected. Otherwise the song is looked up by name in Apple's catalogue, and believed only if its cover
// is the same picture. Who wrote and produced it comes from
// MusicBrainz, and when its beats fall from AcousticBrainz. Only the song's name and singer are sent.

const plain = (text) => String(text || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/\s+-\s+.*$/, "").replace(/\s*[([].*?[)\]]/g, "").replace(/&/g, "and").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** The same song, whatever is said after it in brackets. */
export const sameSong = (a, b) => Boolean(plain(a)) && plain(a) === plain(b);
/** How unlike two small pictures are, 0 to 255 (RGBA pixels). */
export function unlike(a, b) {
  let sum = 0, n = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i += 4) for (let k = 0; k < 3; k++) { sum += Math.abs(a[i + k] - b[i + k]); n++; }
  return n ? sum / n : 255;
}
const names = (list) => [...new Set(list.filter(Boolean))].join(", ");

export const fromSpotify = (track) => ({
  artist: names((track.artists || []).map((a) => a.name)), album: track.album?.name || "", released: track.album?.release_date || "",
  track: track.track_number || 0, tracks: track.album?.total_tracks || 0, lengthMs: track.duration_ms || 0, explicit: Boolean(track.explicit)
});
export const fromApple = (song) => ({
  artist: song.artistName || "", album: (song.collectionName || "").replace(/ - (Single|EP)$/, ""), released: (song.releaseDate || "").slice(0, 10),
  track: song.trackCount > 1 ? song.trackNumber || 0 : 0, tracks: song.trackCount || 0, lengthMs: song.trackTimeMillis || 0,
  genre: song.primaryGenreName || "", explicit: song.trackExplicitness === "explicit"
});
/** Writers, composers, lyricists and producers, from a recording and the works it's a recording of. */
export function creditsOf(recording) {
  const found = { composer: [], lyricist: [], writer: [], producer: [] };
  const read = (relations = []) => { for (const each of relations) { if (each.artist && found[each.type]) found[each.type].push(each.artist.name); if (each.work) read(each.work.relations); } };
  read(recording?.relations);
  return Object.fromEntries(Object.entries(found).map(([job, people]) => [job, names(people)]));
}

/** Of several measurements of a song, the one whose length is nearest: { bpm, beats }, beats only when it is surely the same take. */
export function bestBeat(measured, lengthMs) {
  const usable = measured.filter((m) => m?.rhythm?.bpm > 30).map((m) => ({ m, off: Math.abs((m.metadata?.audio_properties?.length || 0) * 1000 - lengthMs) })).sort((a, b) => a.off - b.off);
  if (!usable.length) return null;
  const [{ m, off }] = usable, beats = m.rhythm.beats_position, same = Boolean(lengthMs) && off < 1500;
  return { bpm: m.rhythm.bpm, beats: same && beats?.length > 8 ? beats : null, same, id: m.id };
}

export function createFacts({ fetch, look, api = null, storage = null, wait = (ms) => new Promise((done) => setTimeout(done, ms)) }) {
  const known = new Map();
  /** These are free services, and often busy: after a "later, please", or no answer, it waits longer each time. */
  async function get(url, tries = 0) {
    for (let n = 0; ; n++) {
      let reply = null;
      try { reply = await fetch(url, { headers: { Accept: "application/json" }, signal: globalThis.AbortSignal?.timeout?.(15000) }); } catch (error) { if (n >= tries) throw error; }
      if (reply?.ok) return reply.json();
      if (reply && (n >= tries || ![429, 503].includes(reply.status))) throw new Error(String(reply.status));
      await wait(2000 * 2 ** n);
    }
  }
  async function apple(view, artist) {
    const record = !artist && /^spotify:album:/.test(view.linked || "") ? plain(view.from) : ""; // the album says a lot about whose song it is
    const search = async (more) => (await get(`https://itunes.apple.com/search?${new URLSearchParams({ term: `${plain(view.title)} ${more}`.trim(), entity: "song", limit: 25 })}`)).results || [];
    let results = await search(artist || record);
    if (record && !results.some((song) => sameSong(song.trackName, view.title))) results = await search("");
    const named = results.filter((song) => sameSong(song.trackName, view.title));
    if (artist) { // already sure who sings it
      const first = plain(artist.split(",")[0]), theirs = named.filter((song) => plain(song.artistName).includes(first));
      return theirs.find((song) => sameSong(song.collectionName, view.album)) || theirs[0] || null;
    }
    const cover = view.cover || view.artwork;
    if (!cover || !named.length) return null;
    const mine = await look(cover);
    const seen = new Map(), scored = [];
    for (const song of named.slice(0, 12)) {
      const url = (song.artworkUrl100 || "").replace("100x100", "120x120");
      if (!url) continue;
      if (!seen.has(url)) seen.set(url, look(url).then((theirs) => unlike(mine, theirs), () => 255));
      scored.push([await seen.get(url), song]);
    }
    scored.sort((a, b) => a[0] - b[0]);
    return scored[0]?.[0] < 17 ? scored[0][1] : null;
  }
  // Someone else's go at it has a beat of its own; a radio edit or a remaster hasn't.
  const REMADE = /\b(re-?mix|rmx|mix|miks|mashup|bootleg|live|karaoke|cover|instrumental|a ?cappella|version|edit|demo|tribute|sped|slowed|acoustic)\b/i;
  const remade = (r) => REMADE.test(`${r.title} ${r.disambiguation || ""}`.replace(/\b(album|single|radio|original|explicit|clean|main)\s+(version|edit|mix)\b/gi, ""));
  const BRAINZ = "https://musicbrainz.org/ws/2/recording";
  const sungBy = (r, artist) => { const first = plain(artist.split(/,| & /)[0]), all = r["artist-credit"]; return !all || all.some((a) => plain(a.name || a.artist?.name).includes(first)); };
  async function recordings(title, artist, lengthMs) {
    const quote = (text) => `"${text.replace(/["\\]/g, " ")}"`;
    const { recordings: all = [] } = await get(`${BRAINZ}?${new URLSearchParams({ query: `recording:${quote(plain(title))} AND artist:${quote(artist.split(/,| & /)[0])}`, limit: 60, fmt: "json" })}`, 4);
    return all.filter((r) => r.score >= 60 && sameSong(r.title, title) && sungBy(r, artist) && (REMADE.test(title) || !remade(r)))
      .sort((a, b) => (lengthMs ? Math.abs((a.length || 1e9) - lengthMs) - Math.abs((b.length || 1e9) - lengthMs) : b.score - a.score));
  }
  /** When each of its beats falls, measured by AcousticBrainz from the song itself. Its newest songs are from 2022. */
  async function beatOf(found, lengthMs) {
    const all = await get(`https://acousticbrainz.org/api/v1/low-level?${new URLSearchParams({ recording_ids: found.slice(0, 25).map((r) => r.id).join(";"), features: "rhythm.bpm;rhythm.beats_position;metadata.audio_properties.length" })}`, 3);
    const measured = found.map((r) => all[r.id]?.["0"] && { ...all[r.id]["0"], id: r.id }), beat = bestBeat(measured, lengthMs);
    if (beat?.id && !beat.beats && beat.same) { // the same take, but only its tempo came: ask for the beats themselves
      try { beat.beats = (await get(`https://acousticbrainz.org/api/v1/${beat.id}/low-level`, 2)).rhythm?.beats_position || null; } catch { /* the tempo will do */ }
    }
    return beat && { bpm: beat.bpm, beats: beat.beats?.map((t) => Math.round(t * 1000) / 1000) || null };
  }
  async function find(view, tell) {
    let facts = {};
    const add = (more) => { for (const [key, value] of Object.entries(more || {})) if (value && !facts[key]) facts[key] = value; tell({ ...facts }); };
    const quietly = async (task) => { try { await task(); } catch (error) { if (/^(429|503)$|abort|timeout|fetch/i.test(`${error.message}`)) busy.add(view); /* it's only left out */ } };
    const id = /^spotify:track:(\w+)$/.exec(view.uri || "")?.[1], ask = typeof api === "function" ? api() : null;
    if (id && ask) await quietly(async () => add(fromSpotify(await ask(`/tracks/${id}`))));
    const singer = facts.artist || (view.open ? "" : view.artist);
    await quietly(async () => { const song = await apple({ ...view, from: view.album, album: facts.album || (view.open ? "" : view.album) }, singer); if (song) add(fromApple(song)); });
    let found = [];
    if (facts.artist || singer) await quietly(async () => { found = await recordings(view.title, facts.artist || singer, facts.lengthMs || (view.clip ? 0 : view.durationMs)); });
    if (found.length) await Promise.all([
      quietly(async () => { const beat = await beatOf(found, facts.lengthMs || (view.clip ? 0 : view.durationMs) || 0); if (beat) add({ beat }); }),
      quietly(async () => { await wait(1100); add(creditsOf(await get(`${BRAINZ}/${found[0].id}?inc=artist-rels+work-rels+work-level-rels&fmt=json`, 3))); }) // it asks for no more than one question a second
    ]);
    return facts;
  }
  // What was found is remembered here, so nobody has to be asked twice.
  const busy = new WeakSet();
  let kept = [];
  try { kept = JSON.parse(storage?.getItem("facts")) || []; } catch { /* start again */ }
  function keep(key, facts) {
    kept = [{ key, facts }, ...kept.filter((each) => each.key !== key)].slice(0, 60);
    try { storage?.setItem("facts", JSON.stringify(kept)); } catch { /* it's only asked again */ }
  }
  return {
    /** Calls tell(facts) each time more is known. */
    about(view, tell = () => {}) {
      if (!view || view.demo || view.strange) return Promise.resolve({});
      const key = view.uri || `${view.title}\n${view.artist}`, was = known.get(key);
      if (was) { was.listeners.push(tell); if (was.facts) tell(was.facts); return was.done; }
      const old = view.uri && kept.find((each) => each.key === key);
      if (old) { known.set(key, { facts: old.facts, listeners: [], done: Promise.resolve(old.facts) }); tell(old.facts); return known.get(key).done; }
      const entry = { facts: null, listeners: [tell], done: null };
      known.set(key, entry);
      entry.done = find(view, (facts) => { entry.facts = facts; entry.listeners.forEach((each) => each(facts)); });
      entry.done.then((facts) => { entry.listeners = []; if (busy.has(view) || !Object.keys(facts).length) known.delete(key); else if (view.uri && facts.beat) keep(key, facts); });
      return entry.done;
    }
  };
}

/** A picture as a few pixels, to compare with another. */
export function lookAt(url) {
  return new Promise((done, fail) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas"), x = canvas.getContext("2d", { willReadFrequently: true });
        canvas.width = canvas.height = 16;
        x.imageSmoothingQuality = "high";
        const half = document.createElement("canvas"); // down in two steps, so that every part of it counts
        half.width = half.height = 64;
        half.getContext("2d").drawImage(image, 0, 0, 64, 64);
        x.drawImage(half, 0, 0, 16, 16);
        done(x.getImageData(0, 0, 16, 16).data);
      } catch (error) { fail(error); }
    };
    image.onerror = () => fail(new Error("no picture"));
    image.src = url;
  });
}
