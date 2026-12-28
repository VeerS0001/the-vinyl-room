# The Vinyl Room Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make the existing turntable page mirror and control Spotify.

**Architecture:** Express serves static ES modules. `player.js` holds pure logic, `spotify.js`
holds login and API calls, `app.js` touches the DOM and polls.

**Tech Stack:** Plain JavaScript, Express, `node:test` (no new dependencies).

**Spec:** `docs/superpowers/specs/2026-12-28-vinyl-room-fixes-design.md`

## Global Constraints
- No lyrics, no Apple Music, no rebuild.
- Originals are saved in `backup-original/` (no git in this folder, so no commit steps).

## Review Focus
- Spotify answers a player command with 200 and a non-JSON body: must not show an error.
- Expired or revoked refresh token: page returns to "Connect", no error loop.
- A poll that started before a button press arrives after it: must not undo the press.
- Rate limit (429): polling backs off.
- Opened as `localhost` while the redirect URI is `127.0.0.1`: login still works.

---

### Task 1: Logic modules and script
**Files:** Create `public/player.js`, `public/spotify.js`, `tests/*.test.js`; modify `public/app.js`, `public/index.html`, `package.json`.

**Produces:**
- `formatTime(ms)`, `toView(data)`, `estimateProgress(view, receivedAt, now)`, `nextPollDelay(view, {hidden, retryAfter})`, `errorMessage(error)`
- `createSpotify({clientId, redirectUri, fetch, storage, now})` -> `{isConnected, loginUrl, finishLogin, api}`; throws `SpotifyError {status, reason, retryAfter}`

- [ ] Write failing tests; run `npm test`, expect failure (modules missing)
- [ ] Implement modules; run `npm test`, expect all pass
- [ ] Rewire `app.js` as a module with a single polling timer

### Task 2: Layout
**Files:** Modify `public/styles.css`, `public/index.html`.
- [ ] Info and controls bar under the shelf, range-input seek, artwork on label, pause in place
- [ ] Verify at desktop and 375px width

### Task 3: README, server, run
**Files:** Modify `README.md`, `server.js`; create `.env`, `.claude/launch.json`.
- [ ] Remove lyrics text, bind to 127.0.0.1, document tests
- [ ] Start the server and check in the browser with mocked Spotify responses
