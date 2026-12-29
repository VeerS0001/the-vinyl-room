// An account, for those who want the room to know them on every device. Entirely optional.
// It lives in a Supabase project of the site owner's, reached with plain requests. Passwords go
// straight there and are never kept or logged here.

const KEY = "account", EXPECTING = "account-link";
const DAY = 86400000;

function payload(token) {
  try { return JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); } catch { return null; }
}
/** Only the key meant for browsers will do. A secret one would open everybody's data to everybody. */
export function isPublicKey(key) {
  if (typeof key !== "string") return false;
  if (key.startsWith("sb_publishable_")) return key.length > 20;
  return payload(key)?.role === "anon";
}
function cleanUrl(url) {
  try {
    const { protocol, hostname, origin } = new URL(url);
    return protocol === "https:" || (protocol === "http:" && ["localhost", "127.0.0.1"].includes(hostname)) ? origin : null;
  } catch { return null; }
}

/** What went wrong, for a person to read. */
function explain(status, body) {
  const code = body?.error_code || body?.code || "", said = String(body?.msg || body?.message || body?.error_description || "");
  if (code === "invalid_credentials" || /invalid login/i.test(said)) return "That email and password don't match.";
  if (code === "email_not_confirmed" || /not confirmed/i.test(said)) return "Open the link in the email we sent you first, then sign in.";
  if (code === "user_already_exists" || code === "email_exists" || /already registered/i.test(said)) return "There's already an account with that email. Sign in instead.";
  if (code === "weak_password") return "Choose a longer password that's harder to guess.";
  if (code === "same_password") return "That's your old password. Choose a new one.";
  if (code === "email_address_invalid" || code === "validation_failed") return "That email address doesn't look right.";
  if (code === "signup_disabled") return "New accounts are closed at the moment.";
  if (status === 429) return "Too many tries. Wait a few minutes, then try again.";
  if (status === 401 || status === 403) return "You've been signed out. Sign in again.";
  return "Accounts can't be reached right now. Try again in a moment.";
}

/**
 * url and key: the project's address and its public (anon or publishable) key.
 * redirectUri: this page, where the links in emails lead. on: { change() }
 */
export function createAccount({ url, key, redirectUri, fetch, storage, on = {}, now = Date.now, lock = (task) => task() }) {
  const base = cleanUrl(url), ready = Boolean(base && isPublicKey(key));
  let recovering = false;

  const session = () => { try { return JSON.parse(storage.getItem(KEY)); } catch { return null; } };
  function keep(reply, user = reply.user) {
    const next = { access: reply.access_token, refresh: reply.refresh_token, expires: now() + (Number(reply.expires_in) || 3600) * 1000, id: user.id, email: user.email };
    storage.setItem(KEY, JSON.stringify(next));
    on.change?.();
    return next;
  }
  function forget() {
    recovering = false;
    if (!storage.getItem(KEY)) return;
    storage.removeItem(KEY);
    on.change?.();
  }

  async function request(path, { method = "GET", body, access, headers } = {}) {
    if (!ready) throw new Error("Accounts aren't set up on this site yet.");
    let reply;
    try {
      reply = await fetch(`${base}${path}`, {
        method, body: body && JSON.stringify(body),
        headers: { apikey: key, ...(body ? { "Content-Type": "application/json" } : {}), ...(access ? { Authorization: `Bearer ${access}` } : {}), ...headers }
      });
    } catch { throw Object.assign(new Error("No connection. Check the internet, then try again."), { status: 0 }); }
    const said = await reply.json().catch(() => null);
    if (!reply.ok) throw Object.assign(new Error(explain(reply.status, said)), { status: reply.status });
    return said;
  }

  /** A key that still works, renewed shortly before it runs out. One tab at a time: each renewal can be used once. */
  async function access({ renew = false } = {}) {
    const seen = session();
    if (!seen) throw Object.assign(new Error("Sign in first."), { status: 401 });
    if (!renew && seen.expires - now() > 60000) return seen.access;
    return lock(async () => {
      const current = session();
      if (!current) throw Object.assign(new Error("Sign in first."), { status: 401 });
      if (current.access !== seen.access) return current.access; // another tab has just done it
      try {
        const reply = await request("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: current.refresh } });
        return keep(reply, reply.user || current).access;
      } catch (error) {
        if (error.status >= 400 && error.status < 500 && error.status !== 429) { forget(); throw Object.assign(new Error("You've been signed out. Sign in again."), { status: 401 }); }
        throw error;
      }
    });
  }
  async function signed(path, options) {
    try { return await request(path, { ...options, access: await access() }); } catch (error) {
      if (error.status !== 401 || !session()) throw error;
      return request(path, { ...options, access: await access({ renew: true }) });
    }
  }

  const back = () => `?redirect_to=${encodeURIComponent(redirectUri)}`;
  const expect = () => storage.setItem(EXPECTING, String(now()));
  let waiting = {}, timer = null;

  async function saveProfile(part) {
    const { id } = session() || {};
    if (!id) return;
    const row = { id };
    for (const field of ["name", "place", "player", "settings", "friends"]) if (part[field] !== undefined) row[field] = part[field];
    await signed("/rest/v1/profiles?on_conflict=id", { method: "POST", body: row, headers: { Prefer: "resolution=merge-duplicates,return=minimal" } });
  }

  return {
    isReady: () => ready,
    get user() { const kept = ready && session(); return kept ? { id: kept.id, email: kept.email } : null; },
    /** They came from a "new password" email, and should choose one now. */
    get recovering() { return recovering; },

    /** "in", or "confirm" when there's an email to open first. */
    async signUp(email, password) {
      const reply = await request(`/auth/v1/signup${back()}`, { method: "POST", body: { email: email.trim(), password } });
      if (!reply?.access_token) { expect(); return "confirm"; }
      keep(reply);
      return "in";
    },
    async signIn(email, password) { keep(await request("/auth/v1/token?grant_type=password", { method: "POST", body: { email: email.trim(), password } })); },
    async signOut() {
      const kept = session();
      clearTimeout(timer);
      waiting = {};
      forget();
      if (kept) await request("/auth/v1/logout?scope=local", { method: "POST", access: kept.access }).catch(() => {}); // signed out here either way
    },
    async sendReset(email) {
      await request(`/auth/v1/recover${back()}`, { method: "POST", body: { email: email.trim() } });
      expect();
    },
    async setPassword(password) {
      await signed("/auth/v1/user", { method: "PUT", body: { password } });
      recovering = false;
      on.change?.();
    },

    /**
     * Coming back from an email: give it location.hash, then clear the address bar if it returns anything but null.
     * Only a link this browser asked for is taken, or a stranger's link could sign someone in to the stranger's account.
     */
    async finishLink(hash) {
      const found = new URLSearchParams(String(hash).replace(/^#/, ""));
      const type = found.get("type"), token = found.get("access_token");
      if (!token && !found.get("error_description")) return null;
      if (!ready) return null;
      const asked = Number(storage.getItem(EXPECTING)) || 0;
      if (!token) throw new Error("That link has run out. Ask for a new one.");
      if (now() - asked > DAY) throw new Error(type === "recovery" ? "Open that link in the browser you asked from, or ask for a new one here." : "Your email is confirmed. Sign in to carry on.");
      storage.removeItem(EXPECTING);
      const user = await request("/auth/v1/user", { access: token });
      recovering = type === "recovery";
      keep({ access_token: token, refresh_token: found.get("refresh_token"), expires_in: found.get("expires_in") }, user);
      return recovering ? "recovery" : "in";
    },

    /** { name, place, player, settings, friends }, or null before anything has been saved. */
    async profile() {
      const rows = await signed(`/rest/v1/profiles?id=eq.${encodeURIComponent(session()?.id)}&select=name,place,player,settings,friends`);
      return rows?.[0] || null;
    },
    saveProfile,
    /** Saves in a moment, so a run of small changes goes as one. */
    saveSoon(part) {
      if (!ready || !session()) return;
      waiting = { ...waiting, ...part };
      clearTimeout(timer);
      timer = setTimeout(() => {
        const all = waiting;
        waiting = {};
        saveProfile(all).catch((error) => console.warn("Not saved to the account:", error.message));
      }, 1500);
    }
  };
}
