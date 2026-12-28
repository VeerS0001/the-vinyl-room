# The Vinyl Room

A photographic listening room for whatever is playing on your Spotify. The album cover on the sleeve and record label always comes from the current song. You can look around straight away; live music needs your own Spotify Client ID.

## 1. Run locally

Requirements: Node.js 18+.

```bash
npm install
cp .env.example .env
npm run dev
```

On Windows PowerShell, use:

```powershell
Copy-Item .env.example .env
npm install
npm run dev
```

Open http://127.0.0.1:3000

## 2. Connect Spotify

1. Open the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard).
2. Create an app and open its settings.
3. Add `http://127.0.0.1:3000/` as a Redirect URI.
4. Copy the app's Client ID into `SPOTIFY_CLIENT_ID` in your `.env` file.
5. Ensure `SPOTIFY_REDIRECT_URI` exactly matches the Redirect URI in the dashboard.
6. Restart the server and click **Connect Spotify** in The Vinyl Room.

The app uses Authorization Code with PKCE (no client secret in the browser) and requests:
- `user-read-currently-playing`
- `user-read-playback-state`
- `user-modify-playback-state`

## 3. What is included

- A path-traced room, with separate photographs for wide screens and phones
- A record that turns at 33⅓ rpm while music plays and pauses where it is
- A tonearm that swings in, drops, and tracks inward as the song plays
- Spotify sign-in using PKCE, with automatic token refresh
- Title, artist, album cover, vinyl label and handwritten liner notes that follow Spotify
- Synced lyrics on the wall above the record when LRCLIB has them, with a button to turn them off
- Play/pause, previous/next and seek controls

## 4. Tests

```powershell
npm test
```

## 5. Publish the site

### GitHub Pages

1. In the repository, open Settings, then Pages, and set the source to GitHub Actions.
2. Put your Spotify Client ID in `public/config.json`. It is public by design; never put the client secret there.
3. In the Spotify dashboard, add `https://<your-name>.github.io/the-vinyl-room/` as another Redirect URI, including the final slash.
4. Push to `main`. The workflow runs the tests, then publishes the `public` folder.

### Vercel

1. In Vercel, import this repository. It needs no build settings.
2. Add the environment variable `SPOTIFY_CLIENT_ID`. The client secret is not used.
3. In the Spotify dashboard, add the site's main address, such as `https://your-app.vercel.app/`, as another Redirect URI. It must match exactly, including the final slash.
4. Open the site at that address. Sign-in does not work on Vercel's preview links.

If sign-in reports a redirect error, set `SPOTIFY_REDIRECT_URI` in Vercel to the address you registered, then redeploy.

## 6. How the room is made

`scene/room.py` models and lights the room in Blender's Cycles renderer. The site shows those photographs from `public/room`, and `public/room.js` adds the live cover, the turning record and the tonearm in the same light. You only need Blender to change the room itself:

```powershell
uv venv --python 3.11 .venv
uv pip install bpy==5.0.1 pillow --extra-index-url https://download.blender.org/pypi/
.venv\Scripts\python scene\room.py --device cpu --layout wide --mode beauty --scale 0.4 --samples 32 --out plates
```

The final pictures use `--mode dark`, `--mode light` and `--mode arm --frames 0-38` for both `--layout wide` and `--layout tall`. Then run `python scene/pack.py plates public/room`.

## 7. Important limitations

- This is a personal project, not a public service: Spotify only lets in people you add to your app.
- It reads and controls your active Spotify device; it does not play audio in the browser. Start a song in any Spotify app first.
- Spotify cannot push changes to a website, so the page checks every few seconds.
- Spotify requires Premium for the account that owns the developer app, and for playback controls. In the app's settings, add any other listener under User Management.
- Spotify's access rules change. Check the current dashboard requirements, platform terms and design guidelines before sharing or distributing the app.
- Lyrics come from [LRCLIB](https://lrclib.net), a community database. To find them, the song's title, artist, album and length are sent there. Not every song has timed lyrics. Lyrics are copyrighted and LRCLIB is not a licensed source, so use a licensed provider if you make the site public.
- You stay signed in until you close the browser tab.
- If your system has animations turned off, the record does not rotate.
