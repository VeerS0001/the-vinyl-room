// What's in the listener's collection. Takes any api(path) function, so it can be tested in Node.

const names = (people) => (people || []).map((p) => p.name).join(", ");
/** The smallest picture that still looks sharp in a list. */
export function thumbnail(images, want = 100) {
  const sized = [...(images || [])].sort((a, b) => (a.width || 640) - (b.width || 640));
  return (sized.find((i) => (i.width || 640) >= want) || sized.at(-1))?.url || "";
}

export const toSong = (item, album = item?.album) => (item?.uri ? {
  kind: "song", uri: item.uri, title: item.name, by: names(item.artists) || item.show?.name || "",
  picture: thumbnail(album?.images || item.images || album?.pictures), playable: item.is_playable !== false && !item.is_local
} : null);
export const toRecord = (item, kind) => (item?.uri ? {
  kind, uri: item.uri, id: item.id, title: item.name,
  by: kind === "album" ? names(item.artists) : item.owner?.display_name ? `Playlist by ${item.owner.display_name}` : "Playlist",
  picture: thumbnail(item.images), pictures: item.images
} : null);

const page = (data, convert) => ({
  items: (data?.items || []).map(convert).filter(Boolean),
  next: data?.next ? data.offset + data.limit : null
});

export function createLibrary(api) {
  return {
    async search(words) {
      const found = await api(`/search?${new URLSearchParams({ q: words, type: "track,album,playlist", limit: 8 })}`);
      return {
        songs: page(found?.tracks, (t) => toSong(t)).items,
        albums: page(found?.albums, (a) => toRecord(a, "album")).items,
        playlists: page(found?.playlists, (p) => toRecord(p, "playlist")).items
      };
    },
    playlists: async (from = 0) => page(await api(`/me/playlists?limit=50&offset=${from}`), (p) => toRecord(p, "playlist")),
    liked: async (from = 0) => page(await api(`/me/tracks?limit=50&offset=${from}`), (i) => toSong(i.track)),
    async recent() {
      const { items } = page(await api("/me/player/recently-played?limit=50"), (i) => toSong(i.track));
      return { items: items.filter((song, i) => items.findIndex((s) => s.uri === song.uri) === i), next: null };
    },
    async song(uri) {
      const [, kind, id] = uri.split(":");
      return toSong(await api(`/${kind}s/${id}`));
    },
    songs: async (record, from = 0) => (record.kind === "album"
      ? page(await api(`/albums/${record.id}/tracks?limit=50&offset=${from}`), (t) => toSong(t, record))
      : page(await api(`/playlists/${record.id}/items?limit=50&offset=${from}`), (i) => toSong(i.item || i.track)))
  };
}
