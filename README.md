# The Vinyl Room

A photographic listening room that plays your Spotify, right in the browser, alone or together with friends. Press play and a hand puts a record on: there's nothing to install, no Client ID to enter and no sign-in on the site.

**Live site:** https://veers0001.github.io/the-vinyl-room/

## Credits

- **Main:** Veer Shah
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

## 2. How the music plays

Music starts straight away through [Spotify's own player card](https://developer.spotify.com/documentation/embeds) (the iFrame API), which needs no Client ID and no approval. Visitors who are logged in to Spotify in the same browser can hear whole songs; everyone else hears previews of up to 30 seconds. Pick one of the ready records, or paste a link to any song, album or playlist. The card itself is at the foot of **Records**, unaltered, as Spotify asks.

### Connect a library (optional)

Connecting an account adds its playlists, liked songs, search, volume, shuffle and synced lyrics. It uses Spotify's Web API, which only lets in the accounts that the app's owner has listed.

1. Open the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard).
2. Create an app and open its settings.
3. Add `http://127.0.0.1:3000/` as a Redirect URI.
4. Copy the app's Client ID into `SPOTIFY_CLIENT_ID` in your `.env` file. Without one, the public Client ID in `public/config.json` is used.
5. Ensure `SPOTIFY_REDIRECT_URI` exactly matches the Redirect URI in the dashboard.
6. Restart the server and choose **Connect my library** under Settings.

The app uses Authorization Code with PKCE (no client secret in the browser) and requests:
- `streaming`, `user-read-email`, `user-read-private`: to play music in the page
- `user-read-currently-playing`, `user-read-playback-state`, `user-modify-playback-state`: to show and control what's playing
- `user-library-read`, `user-read-recently-played`, `playlist-read-private`, `playlist-read-collaborative`: to fill the crate of records

## 3. What is included

**The music**
- Music in the page itself, with no set-up. A crate of ready records, and any Spotify link you paste
- Play/pause, previous/next and seek. Keyboard: space, arrows, `/` to search, `F` to fill the screen, `D` for the disco, `O` for Lofi, `E` for earphones
- Click the cover and the hand takes it out, holds it up and turns it over: the song's details are on the back: who sings it, the album, when it came out, and who wrote and produced it when that is known. They come from Spotify when a library is connected, and otherwise from Apple's catalogue and [MusicBrainz](https://musicbrainz.org)
- With a connected library: your playlists, liked songs, recent plays and search, volume, shuffle and repeat, music brought over from another device, and synced lyrics when LRCLIB has them
- **Open in Spotify**, and **Watch the video**, which looks the song up on YouTube in a new tab

**The room**
- Seven places: home, a pub, a cyberpunk city, a beach, a rooftop, a cabin and a café. Each has its own desk, lamp, record pressing, weather, sounds and display: a framed print, a TV, a neon panel, an easel or a tablet
- Four players: turntable, radio, laptop and cassette stereo. A hand changes the song the way each one needs: it swaps the record, tunes the radio, clicks the laptop or changes the cassette. The next song starts only once the hand is done
- Lamps that are lit and put out as they really are: a switch, a pull chain, a neon transformer, or a match and a breath for the candle and the lantern
- Earphones: one goes in each ear, then the plug goes into the player, and the room falls away step by step. The room's own band is flat and echoing without them, as from a small speaker across the room, and close and full with them on
- A disco: a mirror ball is let down, its light goes round the room with coloured beams, and while no song is chosen a rock band plays with double kicks, a deep bass and a distorted guitar
- Sound that sits around you: the place on every side, the player and the band where they stand on the desk, the lamp to the right, and each place with an echo of its own. Best with headphones
- Lofi: warm, soft and slow, with a quiet beat of the room's own while no song is chosen, and a lofi playlist one tap away. A Spotify song itself is never changed
- Lights and a graph that move with the rhythm and are still when nothing sounds, rain, and about 130 small things that happen at random. Nothing flashes faster than 2.5 times a second
- Everything can be switched off separately under **Places and lights** and **Settings**

**Together**
- Rooms with an invite link: everyone hears the same song at the same moment, each from their own Spotify
- One DJ, who can hand over the records; a Jam, where everyone adds songs; song requests and a chat
- Friends: a friend link, requests, who's here, and an invitation to your room

### The rhythm

No sound, no beat: when a song is paused the graph and the lights are still. Spotify doesn't give web pages the sound of a song, so its beat is found in one of these ways, the best one first:

1. **Follow the real sound** (Chrome and Edge on a computer): you share this tab's sound with the page. **Listen with the microphone** listens to the room instead. Either is only measured in your browser; it is never recorded or sent.
2. The song's own beats, measured by [AcousticBrainz](https://acousticbrainz.org) for songs up to 2022. A whole song is followed beat by beat; a preview only at the right speed, because Spotify doesn't say where in the song it starts.
3. A beat you tap yourself.

If none of these is known, the graph only breathes gently. To look a song up, its name and singer are sent to Apple, MusicBrainz and AcousticBrainz, and what they answer is kept in your browser.

### Accounts (optional)

Without this, friends are kept in each browser. To let people sign in and keep their friends on every device:

1. Create a free project at [Supabase](https://supabase.com) and run `database.sql` in its SQL editor.
2. Under Authentication, URL Configuration, set the Site URL and a Redirect URL to the address of your site.
3. Put the project's address and its **public** (anon or publishable) key in `public/config.json` as `supabaseUrl` and `supabaseKey`. Never put the secret or service key there.

## 4. Tests

```powershell
npm test
```

## 5. Publish the site

### GitHub Pages

1. In the repository, open Settings, then Pages, and set the source to GitHub Actions.
2. Only for connected libraries: put your Spotify Client ID in `public/config.json`. It is public by design; never put the client secret there.
3. Also only for those: in the Spotify dashboard, add `https://<your-name>.github.io/the-vinyl-room/` as another Redirect URI, including the final slash.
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

For another place add `--place pub` (or `cyberpunk`, `beach`, `rooftop`, `cabin`, `cafe`), and for another player `--mode player --player radio`. `--mode unlit` is the room with its lamp off. `scene/shade.py` finishes the pub's lamp, `scene/frames.py` renders the frames of the displays, and `scene/sounds.py` cuts the sounds.

The hand is sculpted: it comes from the [Human Base Meshes](https://www.blender.org/download/demo-files/) by Blender Studio (CC0). The scripts in `scene/hand` cut it out, bind it to its bones, bake its relief and light, and paint its skin, in this order: `cut`, `crop`, `build`, `bake`, `pack`, `paint`.

The hand, the record it carries, the players' moving parts and the surprises are live 3D (`public/stage.js`, `public/hand.js`, `public/gear.js`, `public/surprises.js`), drawn with three.js through the same camera that took the photographs. To try a surprise, open the site with `#backstage` on the end of its address and run `backstage.surprises.play("catShadow")` in the browser's console.

### Where things come from

- The views outside are photographs from [Poly Haven](https://polyhaven.com) (CC0).
- Most sounds are cut from recordings by Joseph Sardin at [BigSoundBank](https://bigsoundbank.com) (CC0). A few small clicks, and the disco's guitar and bass, are made in code.
- The disco's drums are new takes made by [earshot](https://github.com/Leonxlnx/earshot) from public-domain recordings.

## 7. Important limitations

- The room's own sounds are only heard while no Spotify song is playing: Spotify doesn't allow other sound over its music, or a site to change its bass. During a song the disco is the ball and the lights. Earphones change the room and its picture, not the song itself.
- People in a room, and friends, connect straight to each other's browsers through [PeerJS](https://peerjs.com), so their internet addresses can be seen by each other. Only share an invite link with people you know.
- Before you open rooms to the public, check Spotify's terms on listening together and on moving pictures set to music.

- Spotify's card has no volume or shuffle for a site to control, and doesn't tell it who the artist is, so lyrics aren't shown until a library is connected.
- Spotify decides who can connect a library. A new app is on its Personal tier: the owner and up to five people added under User Management in the dashboard. Letting anyone connect needs Spotify's Business tier, which is for registered businesses and has to be approved.
- A connected library needs Spotify Premium. Browsers need to support protected audio: Chrome, Edge, Firefox and Safari do.
- Spotify doesn't share the songs in some playlists, such as its own editorial ones. They may still play as a whole.
- For music on another device, the page checks every few seconds.
- Spotify also requires Premium for the account that owns the developer app.
- Spotify's access rules change. Check the current dashboard requirements, platform terms and design guidelines before sharing or distributing the app.
- Lyrics come from [LRCLIB](https://lrclib.net), a community database. To find them, the song's title, artist, album and length are sent there. Not every song has timed lyrics. Lyrics are copyrighted and LRCLIB is not a licensed source, so use a licensed provider if you make the site public.
- You stay signed in on this browser until you press Disconnect under Settings, or for about six months.
- If your system has animations turned off, the record does not rotate, covers fade instead of being changed by hand, and there are no surprises.
