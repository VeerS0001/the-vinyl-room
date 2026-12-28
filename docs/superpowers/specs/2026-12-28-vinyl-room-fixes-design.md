# The Vinyl Room: fix and finish

## Intent
A vintage turntable web page that mirrors whatever is playing on the listener's Spotify
and controls it. Improve the existing project; do not rebuild it.

## Goals
- Title, artist, album artwork and vinyl label follow Spotify within a few seconds.
- Record spins while playing and pauses at its current angle.
- Spotify login (PKCE) that survives the one-hour token expiry.
- Play/pause, next, previous, seek.
- Keep the existing room design; responsive down to phone width.

## Non-goals
Apple Music, in-browser audio playback, deployment.

## Approaches
1. **Fix in place, poll the Web API** (chosen). Keeps the design; updates lag a few seconds.
2. Web Playback SDK. Instant events, but only while this page is the playing device.
3. Rewrite in a framework. Discards a working design for no user-visible gain.

## Decisions
- Synced lyrics were first ruled out, then added at the owner's request (LRCLIB, personal use).
- Track info and controls return in a slim bar under the shelf.
- Spotify requires Premium for the app owner and for playback control.
