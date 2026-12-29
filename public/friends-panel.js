// The side panel for friends: who has asked, who is here, and how to add someone. An account goes below, for those who want one.
import { hueOf } from "./party-panel.js";
import { cleanName } from "./party.js";

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
const button = (className, text, action, label) => {
  const node = make("button", className, text);
  node.type = "button";
  if (label) node.setAttribute("aria-label", label);
  node.addEventListener("click", action);
  return node;
};
function field(id, label, options) {
  const input = Object.assign(make("input"), { id, type: "text", ...options });
  return [Object.assign(make("label", "", label), { htmlFor: id }), input];
}

const ANSWERS = {
  asked: "Asked. They'll see it when they have the site open.", accepted: "You're friends now.", already: "You're friends already.", self: "That's your own code.",
  wrong: "That isn't a friend code. It should look like abcd-efgh-jkmn-pqrs.", blocked: "You've blocked them. Unblock them first.", full: "Your list is full. Remove someone first."
};

/**
 * act: { room() → the code of the room I'm in, or null; start() → starts a room and gives its code; join(code);
 *   people() → [{ id, name, friend }] in my room; link(code) → a link that adds me; rename(name); toast(words); setOn(on); isOn() }
 */
export function createFriendsPanel({ root, friends, account, act }) {
  root.classList.add("friends");
  const lists = make("div"), problem = make("p", "problem"), about = make("div"), signing = make("section", "account");
  problem.setAttribute("role", "alert");
  let shown = "", signingShown = null, removing = null, signUp = false;

  const tell = (outcome) => { problem.textContent = outcome === "asked" || outcome === "accepted" ? "" : ANSWERS[outcome]; if (!problem.textContent) act.toast(ANSWERS[outcome]); };

  /* ---------- Lists ---------- */

  function row(person, note, buttons, online) {
    const line = make("li"), words = make("span", "words"), dot = make("span", "face", person.name.slice(0, 1).toUpperCase());
    dot.style.background = hueOf(person.id);
    dot.setAttribute("aria-hidden", "true");
    if (online) dot.classList.add("online");
    words.append(make("span", "title", person.name));
    if (note) words.append(make("span", "by", note));
    line.append(dot, words, ...buttons);
    return line;
  }
  function section(title, rows, empty) {
    if (!rows.length && !empty) return [];
    const list = make("ul");
    list.append(...rows);
    return [make("h3", "", title), rows.length ? list : make("p", "small", empty)];
  }
  function invite(id, name) {
    const code = act.room() || act.start();
    if (!code) return;
    const outcome = friends.invite(id, code);
    act.toast(outcome === "sent" ? `Invited ${name}.` : `${name} isn't here. They'll get it if they open the site in the next 15 minutes.`);
  }

  function drawLists() {
    const mine = friends.list, asked = friends.asked, known = new Set([...mine, ...asked, ...friends.requests].map((f) => f.id));
    const nearby = act.people().filter((p) => p.friend && p.friend !== friends.me.id && !known.has(p.friend) && !friends.blocked.some((b) => b.id === p.friend));
    const now = JSON.stringify([mine, asked, friends.requests, friends.invites, friends.blocked, nearby, removing, friends.running]);
    if (now === shown) return;
    shown = now;
    const block = (person) => button("quiet", "Block", () => friends.block(person.id, person.name), `Block ${person.name}`);
    lists.replaceChildren(
      ...section("Invitations", friends.invites.map((i) => row(i, "wants you to listen along", [
        button("text-button small-button", "Join", () => { friends.dismiss(i.id); act.join(i.room); }, `Join ${i.name}`),
        button("quiet", "Not now", () => friends.dismiss(i.id), `Not now, ${i.name}`)
      ]))),
      ...section("Friend requests", friends.requests.map((r) => row(r, "", [
        button("text-button small-button", "Accept", () => friends.accept(r.id), `Accept ${r.name}`),
        button("quiet", "Decline", () => friends.decline(r.id), `Decline ${r.name}`), block(r)
      ]))),
      ...section("In this room", nearby.map((p) => row({ id: p.friend, name: p.name }, "", [
        button("text-button small-button", "Add friend", () => tell(friends.add({ id: p.friend, name: p.name })), `Add ${p.name} as a friend`)
      ]))),
      ...section("Your friends", mine.map((f) => {
        if (removing === f.id) return row(f, "Remove them?", [
          button("text-button small-button", "Remove", () => { removing = null; friends.remove(f.id); }, `Remove ${f.name}`), block(f),
          button("quiet", "Keep", () => { removing = null; draw(); }, `Keep ${f.name}`)
        ]);
        return row(f, f.online ? "Here now" : f.waiting ? "Hasn't heard yet" : "Away", [
          button("text-button small-button", "Invite", () => invite(f.id, f.name), `Invite ${f.name} to listen`),
          button("quiet cross", "×", () => { removing = f.id; draw(); lists.querySelector(".removing button")?.focus(); }, `Remove or block ${f.name}`)
        ], f.online);
      }), "Nobody yet. Add people from a room you're in, or swap friend codes."),
      ...section("Asked", asked.map((a) => row(a, "Waiting for an answer", [button("quiet", "Take back", () => friends.cancel(a.id), `Take back the request to ${a.name}`)])))
    );
    if (removing) [...lists.querySelectorAll("li")].find((line) => line.textContent.includes("Remove them?"))?.classList.add("removing");
    if (friends.blocked.length) {
      const more = make("details");
      more.append(make("summary", "", `Blocked (${friends.blocked.length})`), ...section("", friends.blocked.map((b) => row(b, "", [button("quiet", "Unblock", () => friends.unblock(b.id), `Unblock ${b.name}`)]))).slice(1));
      lists.append(more);
    }
  }

  /* ---------- Your name, your code, and adding someone ---------- */

  function buildAbout() {
    const naming = make("form"), nameRow = make("div", "field-row");
    const [nameLabel, name] = field("friends-name", "Your name", { maxLength: 24, value: friends.me.name, autocomplete: "nickname", placeholder: "What friends call you" });
    nameRow.append(name, make("button", "text-button", "Save"));
    naming.append(nameLabel, nameRow);
    naming.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!name.value.trim()) { problem.textContent = "Add your name first, so friends know who's asking."; return name.focus(); }
      problem.textContent = "";
      name.value = cleanName(name.value);
      friends.rename(name.value);
      act.rename(name.value);
      if (act.isOn()) friends.start();
      act.toast("Name saved.");
    });

    const adding = make("form"), addRow = make("div", "field-row");
    const [codeLabel, code] = field("friends-code", "Add someone by their friend code", { autocomplete: "off", spellcheck: false, autocapitalize: "none", placeholder: "abcd-efgh-jkmn-pqrs", maxLength: 200 });
    addRow.append(code, make("button", "text-button", "Add"));
    adding.append(codeLabel, addRow);
    adding.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!friends.me.name) { problem.textContent = "Add your name first, so friends know who's asking."; return name.focus(); }
      const outcome = friends.addByCode(code.value);
      tell(outcome);
      if (outcome === "asked" || outcome === "accepted") code.value = "";
    });

    const own = make("div", "invite"), words = make("div"), copied = make("strong", "", friends.code);
    words.append(make("span", "small", "Your friend code"), copied);
    const copy = button("text-button", "Copy", async () => {
      try { await navigator.clipboard.writeText(friends.code); copy.textContent = "Copied"; } catch { getSelection().selectAllChildren(copied); }
      setTimeout(() => { copy.textContent = "Copy"; }, 1800);
    }, "Copy your friend code");
    own.append(words, copy);

    const reachable = make("label", "switch"), box = Object.assign(make("input"), { type: "checkbox", checked: act.isOn() });
    reachable.append(box, make("span", "", "Let friends reach me"));
    box.addEventListener("change", () => { act.setOn(box.checked); if (box.checked) friends.start(); else friends.stop(); });
    about.replaceChildren(naming, adding, problem, own, reachable,
      make("p", "small", "Requests and invitations arrive while you both have the site open. Friends connect straight to each other's browsers, so they can see each other's internet address."));
    about.sync = () => { copied.textContent = friends.code; if (document.activeElement !== name && !name.value) name.value = friends.me.name; };
  }

  /* ---------- An account ---------- */

  function drawAccount() {
    const now = JSON.stringify([account?.isReady(), account?.user, account?.recovering, signUp]);
    if (now === signingShown) return;
    signingShown = now;
    if (!account?.isReady()) return signing.replaceChildren(make("p", "small", "Signing in to keep your friends on every device isn't set up on this site yet."));
    const trouble = make("p", "problem");
    trouble.setAttribute("role", "alert");
    const [emailLabel, email] = field("account-email", "Email", { type: "email", autocomplete: "email", required: true, maxLength: 254 });
    const choosing = signUp || account.recovering;
    const [passwordLabel, password] = field("account-password", account.recovering ? "New password" : "Password", { type: "password", autocomplete: choosing ? "new-password" : "current-password", required: true, minLength: choosing ? 8 : 1, maxLength: 72 });
    const form = make("form"), go = make("button", "text-button primary wide");
    const during = async (work) => {
      trouble.textContent = "";
      go.disabled = true;
      try { await work(); } catch (error) { trouble.textContent = error.message; }
      go.disabled = false;
    };

    if (account.recovering) {
      go.textContent = "Save new password";
      form.append(passwordLabel, password, go, trouble);
      form.addEventListener("submit", (event) => { event.preventDefault(); during(async () => { await account.setPassword(password.value); act.toast("Password changed."); }); });
      return signing.replaceChildren(make("h3", "", "Choose a new password"), form);
    }
    if (account.user) {
      return signing.replaceChildren(make("h3", "", "Your account"), make("p", "small", `Signed in as ${account.user.email}. Your name, friends and choices are kept there.`), button("quiet", "Sign out", () => account.signOut()));
    }
    go.textContent = signUp ? "Create account" : "Sign in";
    form.append(emailLabel, email, passwordLabel, password);
    if (signUp) form.append(make("p", "small", "At least 8 characters. Use one you don't use anywhere else."));
    form.append(go, trouble);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      during(async () => {
        if (!signUp) return account.signIn(email.value, password.value);
        if (await account.signUp(email.value, password.value) === "confirm") {
          password.value = "";
          trouble.textContent = "Almost there. Open the link we've emailed you, in this browser.";
        }
      });
    });
    const swap = button("quiet", signUp ? "I have an account already" : "Create an account", () => { signUp = !signUp; drawAccount(); signing.querySelector("input")?.focus(); });
    const forgot = button("quiet", "Forgot your password?", () => {
      if (!email.value.trim() || !email.checkValidity()) { trouble.textContent = "Type your email above first."; return email.focus(); }
      during(async () => { await account.sendReset(email.value); trouble.textContent = "If there's an account with that email, a link is on its way. Open it in this browser."; });
    });
    const links = make("div", "account-links");
    links.append(swap, ...(signUp ? [] : [forgot]));
    signing.replaceChildren(make("h3", "", signUp ? "Create an account" : "Sign in"), make("p", "small", "Optional. It keeps your name, friends and choices on every device."), form, links);
  }

  function draw() { drawLists(); about.sync(); drawAccount(); }
  buildAbout();
  root.append(lists, about, signing);
  draw();
  return { change: draw };
}
