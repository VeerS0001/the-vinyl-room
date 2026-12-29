// A browser may keep this page for a while after a new version is published, or a tab may stay open for days.
// This notices, fetches the new files, and starts again when nobody is in the middle of something.

/** Whether what's published is newer than what's open. Both are dates in milliseconds, or NaN when not known. */
export const newer = (published, open) => published - open > 1500;

export function keepFresh({ page = document, place = location, fetch = (...args) => globalThis.fetch(...args), storage = sessionStorage, files = () => performance.getEntriesByType("resource").map((entry) => entry.name), busy }) {
  let checked = 0;
  async function check() {
    if (page.hidden || Date.now() - checked < 60000) return;
    checked = Date.now();
    try {
      const here = place.origin + place.pathname, stamp = (await fetch(here, { method: "HEAD", cache: "no-store" })).headers.get("last-modified");
      if (!stamp || !newer(Date.parse(stamp), Date.parse(page.lastModified)) || storage.getItem("fresh") === stamp || busy()) return;
      const own = [...new Set(files())].filter((url) => url.startsWith(here) && /\.(js|css|json)$/.test(url));
      await Promise.all([here, ...own].map((url) => fetch(url, { cache: "reload" })));
      if (busy()) return;
      storage.setItem("fresh", stamp); // once for each version, whatever happens
      place.reload();
    } catch { /* offline: next time */ }
  }
  page.addEventListener("visibilitychange", check);
  setInterval(check, 5 * 60000);
  setTimeout(check, 3000);
  return check;
}
