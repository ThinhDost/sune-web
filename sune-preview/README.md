# Sune website

A static frontend prototype using plain HTML, CSS and JavaScript. Fonts, character artwork and music are bundled locally. No build step or backend is required.

## Preview

From this directory, run:

```sh
python preview-server.py --port 4173
```

Or on Windows:

```powershell
.\Start-Preview.ps1
```

Open http://127.0.0.1:4173/. The Python preview server supports byte ranges for audio seeking.

## Explore

- Landing page: `#/`
- Dashboard: `#/dashboard/overview`
- Console, Status, Players, Servers, Automations, Permissions, Logs and Settings: dashboard navigation.
- Account interface previews: `#/signin`, `#/create`, `#/forgot`
- Interaction states: `#/states`
- Design system: `#/design`

English/Vietnamese and light/dark/system preferences persist in the browser. Server state, commands and companion interactions use local sample data. Authentication forms do not submit credentials or create accounts. MCP setup endpoints are examples.

## Music

Open the Music button at the bottom right and press Play or choose a track. Playback starts only after interaction. Controls include pause, previous/next, seeking, mute, volume and a looping playlist. Music continues across routes, language, theme and hero scenes. Track, volume and mute preferences persist; a page reload starts paused. Intro voice is not included.

To update the bundled playlist on Windows:

```powershell
.\Sync-Music.ps1 -SourceDirectory .\assets\music
```

You can supply another source directory to copy tracks into `assets/music/`. Without an explicit source, the script uses the workspace's sibling `music/` directory when present, otherwise the bundled tracks. Reload the page after syncing. Supported extensions are MP3, M4A, OGG, WAV and FLAC; playback depends on browser codec support.

## Structure

- `app.js`: routing, shared demo data, themes, language, dialogs and notifications.
- `marketing.js`: landing page and hero scenes.
- `dashboard.js`, `auth.js`: dashboard and account views.
- `music-player.js`, `music-player.css`: shared audio controls outside the route renderer.
- `assets/`: local fonts, character cutouts and playlist.
- `preview-server.py`: local HTTP preview with range support.

The anime scenery currently uses CSS atmosphere. Geist, Geist Mono and Newsreader include their SIL Open Font License files under `assets/fonts/`.

## Hero artwork

The main hero uses `assets/mascots/fubuki-hero-v2.png`, a transparent cutout prepared from the supplied square artwork. `hero.css` places the character behind the copy and applies a vertical CSS mask to fade the lower body into the background. Mobile uses a separate composition with the face above the text. The scene controls remain manual; the fade does not depend on scrolling.
