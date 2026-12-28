// Timed lyrics from LRCLIB (https://lrclib.net), a community database.
// Only the song's title, artist, album and length are sent.

const LRCLIB = "https://lrclib.net/api";
const LENGTH_TOLERANCE = 3; // seconds; a different length means a different recording

/** Reads LRC text into [{ at: milliseconds, text }], in order. */
export function parseLrc(text) {
  const offset = Number(/\[offset:\s*([+-]?\d+)\s*\]/i.exec(text || "")?.[1] || 0);
  const lines = [];
  for (const row of (text || "").split(/\r?\n/)) {
    const stamps = [...row.matchAll(/\[(\d+):(\d{1,2}(?:[.:]\d{1,3})?)\]/g)];
    if (!stamps.length) continue;
    const words = row.replace(/\[[^\]]*\]/g, "").trim();
    for (const [, minutes, seconds] of stamps) {
      const at = Math.round((Number(minutes) * 60 + Number(seconds.replace(":", "."))) * 1000) - offset;
      lines.push({ at: Math.max(0, at), text: words });
    }
  }
  return lines.sort((a, b) => a.at - b.at);
}

/** Index of the line being sung, or -1 before the first. Spotify's clock can slip back
    a moment between checks, so a tiny step back keeps the previous line. */
export function lineAt(lines, position, previous = -1) {
  let index = -1;
  while (index + 1 < lines.length && lines[index + 1].at <= position) index++;
  if (index === previous - 1 && lines[previous]?.at - position < 600) return previous;
  return index;
}

/** Timed lines for a song, or null if there are none. Throws if the service can't be reached. */
export async function findLyrics({ title, mainArtist, album, durationMs }, fetch) {
  const seconds = Math.round(durationMs / 1000);
  const ask = async (path, params) => {
    const response = await fetch(`${LRCLIB}/${path}?${new URLSearchParams(params)}`);
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`Lyrics request failed (${response.status}).`);
    return response.json();
  };

  const exact = await ask("get", { track_name: title, artist_name: mainArtist, album_name: album, duration: seconds });
  if (exact?.instrumental) return null;
  const lines = parseLrc(exact?.syncedLyrics);
  if (lines.length) return lines;

  // "Song (feat. Someone)" and "Song - Remastered 2011" are often filed under the plain title.
  const plainTitle = title.replace(/\s*[([](feat|ft|with)\b.*?[)\]]/gi, "").replace(/\s+-\s+.*(remaster|version|edit|mix).*$/i, "").trim() || title;
  const found = (await ask("search", { track_name: plainTitle, artist_name: mainArtist })) || [];
  const apart = (entry) => Math.abs(entry.duration - durationMs / 1000);
  const best = found.filter((entry) => entry.syncedLyrics && apart(entry) <= LENGTH_TOLERANCE).sort((a, b) => apart(a) - apart(b))[0];
  const searched = parseLrc(best?.syncedLyrics);
  return searched.length ? searched : null;
}
