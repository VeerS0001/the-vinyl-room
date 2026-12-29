import test from "node:test";
import assert from "node:assert/strict";
import { createAccount, isPublicKey } from "../public/account.js";

const jwt = (role) => ["e30", Buffer.from(JSON.stringify({ role })).toString("base64url"), "sig"].join(".");
const PASSWORD = "correct horse battery";
function setup(answers = {}, more = {}) {
  const kept = new Map(), calls = [], clock = { now: 1e9 };
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
  const fetch = async (url, options) => {
    const { pathname, searchParams } = new URL(url), call = { path: pathname, query: searchParams, ...options, body: options.body && JSON.parse(options.body) };
    calls.push(call);
    const [status, body] = await answers[`${options.method} ${pathname}`]?.(call) || [404, {}];
    return { ok: status < 300, status, json: async () => { if (body === undefined) throw new Error("empty"); return body; } };
  };
  const account = createAccount({ url: "https://abc.supabase.co", key: jwt("anon"), redirectUri: "https://site.test/room/", fetch, storage, now: () => clock.now, ...more });
  return { account, calls, kept, clock };
}
const session = (n = 1) => ({ access_token: `access${n}`, refresh_token: `refresh${n}`, expires_in: 3600, user: { id: "u1", email: "a@b.test" } });

test("only the public key is accepted, and without one nothing is sent", async () => {
  assert.ok(isPublicKey(jwt("anon")) && isPublicKey("sb_publishable_abcdefghijkl"));
  for (const key of [jwt("service_role"), "sb_secret_abcdefghijkl", "", undefined, "junk"]) {
    const { account, calls } = setup({}, { key });
    assert.equal(account.isReady(), false);
    assert.equal(account.user, null);
    await assert.rejects(account.signIn("a@b.test", PASSWORD), /aren't set up/);
    assert.equal(calls.length, 0);
  }
  assert.equal(setup({}, { url: "http://abc.supabase.co" }).account.isReady(), false);
});

test("signing in keeps a session, never the password", async () => {
  const { account, calls, kept } = setup({ "POST /auth/v1/token": () => [200, session()], "POST /auth/v1/logout": () => [204] });
  await account.signIn(" a@b.test ", PASSWORD);
  assert.deepEqual(account.user, { id: "u1", email: "a@b.test" });
  assert.deepEqual(calls[0].body, { email: "a@b.test", password: PASSWORD });
  assert.ok(![...kept.values()].join().includes(PASSWORD));
  await account.signOut();
  assert.equal(account.user, null);
  assert.equal(calls[1].headers.Authorization, "Bearer access1");
});

test("troubles are said in plain words", async () => {
  const { account } = setup({ "POST /auth/v1/token": () => [400, { error_code: "invalid_credentials" }], "POST /auth/v1/signup": () => [429, {}] });
  await assert.rejects(account.signIn("a@b.test", "x"), /don't match/);
  await assert.rejects(account.signUp("a@b.test", PASSWORD), /Too many tries/);
});

test("the profile is read and saved as its owner, with a stale key renewed once", async () => {
  let renewals = 0;
  const { account, calls, clock } = setup({
    "POST /auth/v1/token": (call) => [200, session(call.query.get("grant_type") === "refresh_token" ? 2 + renewals++ : 1)],
    "GET /rest/v1/profiles": () => [200, [{ name: "Ada", place: "beach" }]], "POST /rest/v1/profiles": () => [201]
  });
  await account.signIn("a@b.test", PASSWORD);
  clock.now += 3590 * 1000;
  assert.equal((await account.profile()).name, "Ada");
  assert.equal(renewals, 1);
  const read = calls.at(-1);
  assert.equal(read.query.get("id"), "eq.u1");
  assert.equal(read.headers.Authorization, "Bearer access2");
  await account.saveProfile({ place: "pub", admin: true });
  assert.deepEqual(calls.at(-1).body, { id: "u1", place: "pub" });
});

test("a session that can't be renewed signs out; a lost connection doesn't", async () => {
  let answer = () => { throw new Error("offline"); };
  const { account, clock } = setup({ "POST /auth/v1/token": (call) => (call.query.get("grant_type") === "password" ? [200, session()] : answer()) });
  await account.signIn("a@b.test", PASSWORD);
  clock.now += 4e6;
  await assert.rejects(account.profile(), /No connection/);
  assert.ok(account.user);
  answer = () => [400, {}];
  await assert.rejects(account.profile(), /signed out/);
  assert.equal(account.user, null);
});

test("links from emails work only in the browser that asked", async () => {
  const answers = { "POST /auth/v1/recover": () => [200, {}], "GET /auth/v1/user": () => [200, { id: "u1", email: "a@b.test" }], "PUT /auth/v1/user": () => [200, {}] };
  const link = "#access_token=t&refresh_token=r&expires_in=3600&type=recovery";
  const stranger = setup(answers);
  assert.equal(await stranger.account.finishLink("#room=amber-needle-k3f9x2mp"), null);
  await assert.rejects(stranger.account.finishLink(link), /browser you asked from/);
  assert.equal(stranger.account.user, null);
  const { account, calls } = setup(answers);
  await account.sendReset("a@b.test");
  assert.equal(calls[0].query.get("redirect_to"), "https://site.test/room/");
  assert.equal(await account.finishLink(link), "recovery");
  assert.ok(account.recovering);
  await account.setPassword(PASSWORD);
  assert.equal(account.recovering, false);
  assert.equal(account.user.email, "a@b.test");
});
