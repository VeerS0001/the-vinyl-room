// Spotify sign-in (Authorization Code with PKCE) and Web API requests.

const TOKEN_URL = "https://accounts.spotify.com/api/token";
const SCOPES = [
  "streaming", "user-read-email", "user-read-private", // playing in the page itself
  "user-read-currently-playing", "user-read-playback-state", "user-modify-playback-state",
  "user-library-read", "user-read-recently-played", "playlist-read-private", "playlist-read-collaborative" // choosing a record
].join(" ");
const KEYS = ["spotify_access_token", "spotify_refresh_token", "spotify_expires_at"];

export class SpotifyError extends Error {
  constructor(status, reason = "", retryAfter = 0, message = `Spotify request failed (${status}).`) {
    super(message);
    this.status = status;
    this.reason = reason;
    this.retryAfter = retryAfter;
  }
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const randomString = (length) => base64url(crypto.getRandomValues(new Uint8Array(length)));
const parseJson = (text) => { try { return JSON.parse(text); } catch { return null; } };

/** lock: runs one refresh at a time across tabs, since a refresh token may only work once. */
export function createSpotify({ clientId, redirectUri, fetch, storage, now = Date.now, lock = (task) => task() }) {
  let refreshing = null;

  const signOut = () => KEYS.forEach((key) => storage.removeItem(key));
  const expired = () => now() > Number(storage.getItem("spotify_expires_at") || 0) - 30000;
  const isConnected = () =>
    Boolean(storage.getItem("spotify_refresh_token")) ||
    (Boolean(storage.getItem("spotify_access_token")) && !expired());

  async function requestToken(fields) {
    const response = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, ...fields })
    });
    const data = parseJson(await response.text());
    if (!response.ok || !data?.access_token) {
      throw new SpotifyError(response.status, data?.error || "", 0, data?.error_description || "Spotify sign-in failed.");
    }
    storage.setItem("spotify_access_token", data.access_token);
    storage.setItem("spotify_expires_at", now() + data.expires_in * 1000);
    // Spotify does not always send a new refresh token; keep the old one then.
    if (data.refresh_token) storage.setItem("spotify_refresh_token", data.refresh_token);
  }

  // One refresh at a time: refresh tokens can be single-use.
  function refresh() {
    const stale = storage.getItem("spotify_access_token");
    refreshing ||= Promise.resolve(lock(async () => {
      // Another tab may have done it while this one waited.
      if (storage.getItem("spotify_access_token") !== stale && !expired()) return;
      const token = storage.getItem("spotify_refresh_token");
      if (!token) { signOut(); throw new SpotifyError(401); }
      try {
        await requestToken({ grant_type: "refresh_token", refresh_token: token });
      } catch (error) {
        if (error.status === 400 || error.status === 401) { signOut(); throw new SpotifyError(401); }
        throw error;
      }
    })).finally(() => { refreshing = null; });
    return refreshing;
  }

  async function loginUrl() {
    const verifier = randomString(64);
    const state = randomString(16);
    const challenge = base64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
    storage.setItem("spotify_verifier", verifier);
    storage.setItem("spotify_state", state);
    const params = new URLSearchParams({
      client_id: clientId, response_type: "code", redirect_uri: redirectUri,
      code_challenge_method: "S256", code_challenge: challenge, scope: SCOPES, state
    });
    return `https://accounts.spotify.com/authorize?${params}`;
  }

  /** Completes sign-in if the page was opened by Spotify's redirect. */
  async function finishLogin(search) {
    const params = new URLSearchParams(search);
    const code = params.get("code");
    const denied = params.get("error");
    if (!code && !denied) return false;
    const expectedState = storage.getItem("spotify_state");
    if (!expectedState || params.get("state") !== expectedState) {
      throw new Error("Spotify sign-in could not be verified. Please try again.");
    }
    storage.removeItem("spotify_state");
    if (denied) throw new Error("Spotify sign-in was cancelled.");
    await requestToken({
      grant_type: "authorization_code", code, redirect_uri: redirectUri,
      code_verifier: storage.getItem("spotify_verifier")
    });
    storage.removeItem("spotify_verifier");
    return true;
  }

  /** A working access token, for Spotify's own player. */
  async function token() {
    if (!isConnected()) { signOut(); throw new SpotifyError(401); }
    if (expired()) await refresh();
    return storage.getItem("spotify_access_token");
  }

  async function api(path, method = "GET", body) {
    if (!isConnected()) { signOut(); throw new SpotifyError(401); }
    if (expired()) await refresh();
    const send = () => fetch(`https://api.spotify.com/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${storage.getItem("spotify_access_token")}`, ...(body && { "Content-Type": "application/json" }) },
      ...(body && { body: JSON.stringify(body) })
    });
    let response = await send();
    if (response.status === 401) {
      await refresh();
      response = await send();
      if (response.status === 401) signOut();
    }
    if (response.status === 204) return null;
    // Player commands can answer 200 with a body that is not JSON.
    const text = await response.text(), data = parseJson(text) || (response.ok ? null : { error: { message: text } });
    if (!response.ok) {
      // Signing in works for everyone; it's here that Spotify turns away anyone not on the app's list.
      const unlisted = response.status === 403 && !data?.error?.reason && /registered/i.test(data?.error?.message || String(data?.error || ""));
      throw new SpotifyError(response.status, unlisted ? "NOT_LISTED" : data?.error?.reason || "", Number(response.headers.get("Retry-After")) || 0);
    }
    return data;
  }

  return { isConnected, loginUrl, finishLogin, signOut, token, api };
}
