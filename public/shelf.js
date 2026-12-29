// The records anyone can play without connecting an account: a few to begin with, and any Spotify link they add.
// Titles and covers come from Spotify's open oEmbed service, which needs no Client ID.

const LINK = /(?:open\.spotify\.com\/(?:intl-[a-z-]+\/)?(?:embed\/)?|spotify:)(track|album|playlist|episode)[/:]([A-Za-z0-9]{22})(?![A-Za-z0-9])/;
const KINDS = { track: "Song", album: "Album", playlist: "Playlist", episode: "Episode" };
const KEPT = 40;

export const LOFI = "spotify:playlist:37i9dQZF1DWWQRwui0ExPn"; // lofi beats
export const STARTERS = [
  "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M", // Today's Top Hits
  "spotify:playlist:37i9dQZF1DX0XUfTFmNBRM", // Hot Hits Hindi
  "spotify:album:4m2880jivSbbyEGAKfITCa", // Random Access Memories
  "spotify:album:4yP0hdKOZPNshxUOjY0cZj", // After Hours
  LOFI,
  "spotify:album:4LH4d3cOWNNsVw41Gqt2kv", // The Dark Side of the Moon
  "spotify:playlist:37i9dQZF1DWXRqgorJj26U", // Rock Classics
  "spotify:playlist:37i9dQZF1DX0SM0LYsmbMT", // Jazz Vibes
  "spotify:album:2guirTSEqLizK7j9i1MTTZ", // Nevermind
  "spotify:playlist:37i9dQZF1DX4sWSpwq3LiO", // Peaceful Piano
  "spotify:album:7eyQXxuf2nGj9d2367Gi5f", // In Rainbows
  "spotify:playlist:37i9dQZF1DX4WYpdgoIcn6" // Chill Hits
];

/** The address inside anything copied from Spotify, or null. */
export function spotifyUri(text) {
  const [, kind, id] = LINK.exec(text || "") || [];
  return kind ? `spotify:${kind}:${id}` : null;
}
export const kindOf = (uri) => uri.split(":")[1];
export const kindName = (uri) => KINDS[kindOf(uri)] || "Record";

/** The same cover, large enough for the sleeve. */
const large = (url) => (url || "").replace("/ab67616d00001e02", "/ab67616d0000b273");

export function createShelf({ fetch, storage }) {
  const known = new Map();
  let kept = [];
  try { kept = (JSON.parse(storage.getItem("shelf")) || []).filter((uri) => spotifyUri(uri) === uri).slice(0, KEPT); } catch { /* start again */ }

  /** What a record is called and looks like. Throws if Spotify doesn't know it. */
  function look(uri) {
    if (!known.has(uri)) {
      const asking = (async () => {
        const [, kind, id] = uri.split(":");
        const response = await fetch(`https://open.spotify.com/oembed?${new URLSearchParams({ url: `https://open.spotify.com/${kind}/${id}` })}`);
        if (!response.ok) throw new Error(response.status === 404 ? "Spotify doesn't know that link." : "Spotify didn't answer. Try again in a moment.");
        const { title, thumbnail_url: thumb } = await response.json();
        return { kind, uri, title: title || KINDS[kind], by: kindName(uri), thumb: thumb || "", picture: large(thumb) };
      })();
      known.set(uri, asking);
      asking.catch(() => known.delete(uri)); // it may work next time
    }
    return known.get(uri);
  }

  const uris = () => [...kept, ...STARTERS.filter((uri) => !kept.includes(uri))];
  return {
    look, uris,
    /** Puts a record at the front, for next time as well. */
    async add(uri) {
      const found = await look(uri);
      kept = [uri, ...kept.filter((other) => other !== uri)].slice(0, KEPT);
      storage.setItem("shelf", JSON.stringify(kept));
      return found;
    },
    /** The one before or after, going round at the ends. */
    beside(uri, step) {
      const all = uris(), at = all.indexOf(uri);
      return all[at < 0 ? 0 : (at + step + all.length) % all.length];
    }
  };
}
