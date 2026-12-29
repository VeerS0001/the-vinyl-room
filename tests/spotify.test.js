import test from "node:test";
import assert from "node:assert/strict";
import { createSpotify } from "../public/spotify.js";

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k)
  };
}
const reply = (status, body = "", headers = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: (k) => headers[k] ?? null },
  text: async () => (typeof body === "string" ? body : JSON.stringify(body))
});
const signedIn = (extra = {}) => memoryStorage({
  spotify_access_token: "old", spotify_refresh_token: "r1", spotify_expires_at: "10000000", ...extra
});
function setup(responses, storage = signedIn()) {
  const calls = [];
  const fetch = async (url, options = {}) => { calls.push({ url, options }); return responses.shift(); };
  const spotify = createSpotify({ clientId: "cid", redirectUri: "http://127.0.0.1:3000/", fetch, storage, now: () => 1000 });
  return { spotify, calls, storage };
}

test("loginUrl uses PKCE and remembers the verifier and state", async () => {
  const { spotify, storage } = setup([], memoryStorage());
  const url = new URL(await spotify.loginUrl());
  assert.equal(url.origin + url.pathname, "https://accounts.spotify.com/authorize");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("state"), storage.getItem("spotify_state"));
  assert.ok(storage.getItem("spotify_verifier"));
});

test("finishLogin stores both tokens", async () => {
  const storage = memoryStorage({ spotify_state: "s", spotify_verifier: "v" });
  const { spotify } = setup([reply(200, { access_token: "a", refresh_token: "r", expires_in: 3600 })], storage);
  assert.equal(await spotify.finishLogin("?code=c&state=s"), true);
  assert.equal(storage.getItem("spotify_refresh_token"), "r");
  assert.equal(spotify.isConnected(), true);
});

test("finishLogin rejects a mismatched state and a denied login", async () => {
  const { spotify, calls } = setup([], memoryStorage({ spotify_state: "s" }));
  await assert.rejects(spotify.finishLogin("?code=c&state=other"), /sign-in/i);
  await assert.rejects(spotify.finishLogin("?error=access_denied&state=s"), /cancelled/i);
  assert.equal(calls.length, 0);
});

test("finishLogin ignores an ordinary page load", async () => {
  const { spotify } = setup([], memoryStorage());
  assert.equal(await spotify.finishLogin(""), false);
});

test("an expired token is refreshed before the request", async () => {
  const { spotify, calls } = setup(
    [reply(200, { access_token: "new", expires_in: 3600 }), reply(204)],
    signedIn({ spotify_expires_at: "500" })
  );
  assert.equal(await spotify.api("/me/player/currently-playing"), null);
  assert.match(calls[0].url, /api\/token/);
  assert.equal(calls[1].options.headers.Authorization, "Bearer new");
});

test("a 401 refreshes once and retries", async () => {
  const { spotify, calls } = setup([reply(401), reply(200, { access_token: "new", expires_in: 3600 }), reply(200, { ok: 1 })]);
  assert.deepEqual(await spotify.api("/me/player"), { ok: 1 });
  assert.equal(calls.length, 3);
});

test("a revoked refresh token signs out", async () => {
  const { spotify } = setup([reply(400, { error: "invalid_grant" })], signedIn({ spotify_expires_at: "500" }));
  await assert.rejects(spotify.api("/me/player"), { status: 401 });
  assert.equal(spotify.isConnected(), false);
});

test("a 200 with a non-JSON body is not an error", async () => {
  const { spotify } = setup([reply(200, "Xk3n_snapshot")]);
  assert.equal(await spotify.api("/me/player/next", "POST"), null);
});

test("errors carry status, reason and retry time", async () => {
  const { spotify } = setup([
    reply(404, { error: { reason: "NO_ACTIVE_DEVICE" } }),
    reply(429, "", { "Retry-After": "7" })
  ]);
  await assert.rejects(spotify.api("/me/player/play", "PUT"), { status: 404, reason: "NO_ACTIVE_DEVICE" });
  await assert.rejects(spotify.api("/me/player"), { status: 429, retryAfter: 7 });
});

test("a tab that waited for another tab's refresh uses its token", async () => {
  const kept = new Map([["spotify_access_token", "old"], ["spotify_refresh_token", "once"], ["spotify_expires_at", "0"]]);
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
  const spotify = createSpotify({
    clientId: "cid", redirectUri: "http://127.0.0.1:3000/", storage, now: () => 1000,
    fetch: () => assert.fail("the refresh token must not be used twice"),
    lock: async (task) => { storage.setItem("spotify_access_token", "fresh"); storage.setItem("spotify_expires_at", 9e9); return task(); }
  });
  assert.equal(await spotify.token(), "fresh");
});

test("an account that isn't on the app's list is recognised", async () => {
  const words = "Check settings on https://developer.spotify.com/dashboard, the user may not be registered.";
  const { spotify } = setup([reply(403, words), reply(403, { error: { status: 403, message: words } }), reply(403, { error: { status: 403, message: "Insufficient client scope" } })]);
  await assert.rejects(spotify.api("/me/player"), { status: 403, reason: "NOT_LISTED" });
  await assert.rejects(spotify.api("/me/player"), { status: 403, reason: "NOT_LISTED" });
  await assert.rejects(spotify.api("/me/player"), { status: 403, reason: "" });
});
