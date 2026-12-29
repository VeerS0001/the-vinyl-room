# The Vinyl Room

A photographic listening room that plays your Spotify, right in the browser. No other Spotify app has to be open: connect, choose a record, and a hand puts it on. You can look around straight away; music needs a Spotify Premium account.

**Live site:** https://veers0001.github.io/the-vinyl-room/

## Credits

- **Founder:** Veer Shah
- **Contributor:** Diganta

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
4. Copy the app's Client ID into `SPOTIFY_CLIENT_ID` in your `.env` file. Without one, the public Client ID in `public/config.json` is used.
5. Ensure `SPOTIFY_REDIRECT_URI` exactly matches the Redirect URI in the dashboard.
6. Restart the server and click **Connect Spotify** in The Vinyl Room.

The app uses Authorization Code with PKCE (no client secret in the browser) and requests:
- `streaming`, `user-read-email`, `user-read-private`: to play music in the page
- `user-read-currently-playing`, `user-read-playback-state`, `user-modify-playback-state`: to show and control what's playing
- `user-library-read`, `user-read-recently-played`, `playlist-read-private`, `playlist-read-collaborative`: to fill the crate of records

## 3. What is included

- Music in the page itself, through Spotify's Web Playback SDK
- A crate of records: search, playlists, liked songs and recent plays
- A hand that lifts the old record off and sets the new one down whenever the song changes
- Eleven small surprises that come along at random: a cat's shadow, a passing car, a moth, a mirror ball, soap bubbles and more. They can be turned off under Settings
- A path-traced room, with separate photographs for wide screens and phones
- A record that turns at 33⅓ rpm while music plays and pauses where it is
- A tonearm that swings in, drops, and tracks inward as the song plays
- Spotify sign-in using PKCE, with automatic token refresh
- Title, artist, album cover, vinyl label and handwritten liner notes that follow Spotify
- Synced lyrics on the wall above the record when LRCLIB has them, with a button to turn them off
- Play/pause, previous/next, seek, volume, shuffle and repeat
- Keyboard: space to play or pause, arrows to skip, `/` to search
- Music playing on another device shows up too, with a button to bring it here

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

The final pictures use `--mode dark`, `--mode light`, `--mode bare` (the platter with its record lifted off) and `--mode arm --frames 0-38` for both `--layout wide` and `--layout tall`. Then run `python scene/pack.py plates public/room`.

The hand, the record it carries and the surprises are live 3D (`public/stage.js`, `public/hand.js`, `public/surprises.js`), drawn with three.js through the same camera that took the photographs. To try a surprise, open the site with `#backstage` on the end of its address and run `backstage.surprises.play("catShadow")` in the browser's console.

## 7. Important limitations

- Spotify decides who can connect. A new app is on its Personal tier: the owner and up to five people added under User Management in the dashboard. Letting anyone connect needs Spotify's Business tier, which is for registered businesses and has to be approved.
- Everyone who listens needs Spotify Premium. Browsers need to support protected audio: Chrome, Edge, Firefox and Safari do.
- Spotify doesn't share the songs in some playlists, such as its own editorial ones. They may still play as a whole.
- For music on another device, the page checks every few seconds.
- Spotify also requires Premium for the account that owns the developer app.
- Spotify's access rules change. Check the current dashboard requirements, platform terms and design guidelines before sharing or distributing the app.
- Lyrics come from [LRCLIB](https://lrclib.net), a community database. To find them, the song's title, artist, album and length are sent there. Not every song has timed lyrics. Lyrics are copyrighted and LRCLIB is not a licensed source, so use a licensed provider if you make the site public.
- You stay signed in on this browser until you press Disconnect under Settings, or for about six months.
- If your system has animations turned off, the record does not rotate, covers fade instead of being changed by hand, and there are no surprises.
