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

## Flat visual system

The UI uses flat surfaces, a floating pill navigation, rounded panels, bold Geist headings and locally bundled Phosphor Bold icons. Blue and cyan form an analogous palette with cool neutral backgrounds; amber provides a complementary attention color, while green and red retain their success/error meanings. Light and dark modes use separate contrast-adjusted tokens. Official icon assets and their MIT license are retained under `assets/icons/phosphor/`; custom chart and flow SVGs remain data visualizations.

`flat-ui.css` applies the shared styling across landing, account, setup and dashboard views. `flat-motion.js` adds a GSAP hero entrance, subtle button feedback and scroll-linked navigation selection. Existing scroll reveals, automatic sample walkthrough and music morph remain active; reduced motion and the visual pause control suppress decorative transitions. Route cleanup disposes timelines, triggers and listeners.

## Music controls

Open the Music button at the bottom right and press Play or choose a track. The panel surface morphs from the launcher using GSAP; its contents enter separately without stretching. Closing reverses the transition, including rapid repeated clicks. Reduced motion or the visual pause preference makes opening/closing immediate. Playback starts only after interaction. Controls include pause, previous/next, seeking, mute, volume and a looping playlist. Music continues across routes, language, theme and hero scenes. Track, volume and mute preferences persist; a page reload starts paused. Intro voice is not included.

To update the bundled playlist on Windows:

```powershell
.\Sync-Music.ps1 -SourceDirectory .\assets\music
```

You can supply another source directory to copy tracks into `assets/music/`. Without an explicit source, the script uses the workspace's sibling `music/` directory when present, otherwise the bundled tracks. Reload the page after syncing. Supported extensions are MP3, M4A, OGG, WAV and FLAC; playback depends on browser codec support.

## Living motion

Immediately after the hero, an original voxel divider leads into the End Portal journey. A large centered Sune wordmark gives way to a twelve-block frame and star surface; GSAP ScrollTrigger scrubs the expansion, inward star travel and exit frame as the user scrolls. The scene uses native CSS sticky positioning in a 340svh section on desktop, 290svh on phones, then continues to the existing product sections. The navbar fades away inside the tunnel and returns at arrival; the skip control stays available. Scrolling backwards reverses the journey. “Skip journey” jumps to the next content and moves keyboard focus there.

The scenery uses original CSS and a deterministic canvas star field, with no game texture downloads or extra rendering library. Canvas resolution is capped and it redraws with scroll progress/resize rather than an independent animation loop. The flat blue palette leads into teal/stone tones and back to the product background. Reduced motion, visual pause or missing GSAP produces a compact static composition. Scoped animation contexts, resize observers and event listeners are cleaned up on route changes.

The hero includes a gentle mascot float. The flat visual treatment hides the previous aura and particle layers. Use the visual motion button to pause or resume effects; this preference persists and does not affect music. Hero effects pause outside the viewport or while the tab is hidden.

Below the hero, a GSAP walkthrough starts automatically when its detail area enters the viewport. It reads a sample snapshot (19.9 TPS, three players), proposes `save-all`, illustrates an example owner's approval, simulates a save and reviews the audit. Counters, a continuous progress rail and brief content transitions accompany the five stages. Autoplay never records actual user approval. Choose “Try it yourself” to restart in manual mode, which waits for your approval or cancellation. Replay demo restarts autoplay. Nothing is sent to a server, and the dashboard's sample data is unchanged. Phase and progress survive language, theme and hero scene changes; playback pauses outside the viewport, in a hidden tab or when visual motion is paused.

The MCP diagram plays one request/response journey when visible, then stays on the result. Use Replay flow to repeat it. With reduced motion enabled, the diagram is static and autoplay shows the completed example immediately. Manual mode still waits for approval, then shows the result immediately.

GSAP ScrollTrigger adds a small scroll progress line, desktop hero depth, section entrances, staggered console/architecture/player rows and sample metric count-ups. Scrolling uses the native browser scroll; touch, keyboard and the custom scrollbar remain available. Keyboard focus immediately reveals its section. Motion respects reduced-motion and the visual pause control. Scoped GSAP contexts and observers are disposed on route changes. GSAP 3.13.0 core and ScrollTrigger are served locally from `assets/vendor/gsap/`, with original license notices retained.

The landing page's TPS chart drifts slowly from right to left, with its grid and sample snapshot fixed. The trace is illustrative, not live telemetry. It follows the same visual pause preference, stops outside the viewport or in a hidden tab, and stays static with reduced motion enabled.

## Structure

- `app.js`: routing, shared demo data, themes, language, dialogs and notifications.
- `flat-ui.css`, `flat-motion.js`: shared flat styling, GSAP entrances and control feedback.
- `end-portal.js`, `end-portal.css`: voxel divider, reversible scroll journey and static fallback.
- `icons.js`, `assets/icons/phosphor/`: locally bundled official Phosphor Bold icon library.
- `public-shell.js`, `public-shell.css`: shared navigation, mobile menu, footer and 404 page.
- `connect.js`, `connect.css`: four-step simulated host setup, connection outcomes and permission review.
- `resources.js`, `resources.css`: documentation, pricing status, connection paths and project information.
- `marketing.js`: landing page and hero scenes.
- `living-motion.js`, `living-motion.css`: hero effects, motion preference and finite MCP diagram.
- `living-workflow.js`, `living-workflow.css`: guided maintenance simulation and approval state.
- `scroll-motion.js`, `scroll-motion.css`: scoped GSAP ScrollTrigger entrances, hero depth and metric counters.
- `status-trend.js`, `status-trend.css`: scrolling illustrative TPS trace.
- `dashboard.js`, `auth.js`: dashboard and account views.
- `music-player.js`, `music-player.css`: shared audio controls outside the route renderer.
- `assets/`: local fonts, character cutouts and playlist.
- `preview-server.py`: local HTTP preview with range support.

The anime hero uses a flat navy field with masked character artwork. Geist, Geist Mono and Newsreader serve compressed WOFF variants with unchanged font tables; original TTF files and their SIL Open Font License files are retained under `assets/fonts/`. The flat UI uses Geist for display headings.

Dashboard, account, connection and resource modules load on demand with their stylesheets. Loading failures offer a retry and a path home; leaving a loading route prevents its callback from replacing the new page. The landing artwork is discovered early, and audio remains unloaded until playback is requested.

## Hero artwork

The main hero serves `assets/mascots/fubuki-hero-v2.webp`, an optimized copy of the transparent cutout prepared from the supplied square artwork. Original PNG artwork is retained. Small WebP thumbnails and separate logo/icon sizes reduce initial downloads. `hero.css` places the character behind the copy and applies a vertical CSS mask to fade the lower body into the background. Mobile uses a separate composition with the face above the text. The scene controls remain manual; the fade does not depend on scrolling.

## Complete frontend journey

Open `#/connect` to choose a panel, VPS or console/RCON path, enter a demo server name and an HTTPS adapter URL, simulate a connection check, and review tool permissions. Choose a sample success, timeout or permission-denied outcome to exercise recovery. The URL is never contacted; passwords and API tokens are not requested. The completed connection adds a named sample server to the dashboard.

New connections allow read checks and block messages and save commands by default. Enabling either requires approval. Administrative operations require confirmation, file deletion stays blocked, and policies apply separately to each sample server. Offline startup has a cancellable loading state; an approved stop changes the sample state to offline.

The public routes are `#/docs`, `#/docs/connect`, `#/docs/permissions`, `#/docs/troubleshooting`, `#/pricing`, `#/integrations` and `#/about`. Unknown application routes show a 404 page. Pricing states that commercial service is not available and prices are unannounced.

Signup enters the connection guide and carries the demo workspace name into the dashboard. Account form drafts survive a theme/language change on the same page, remain in memory only, and clear on navigation. No account, authentication, password reset email, AI request, payment or host operation is performed. Refreshing the page resets demo servers and drafts; language, theme, music and visual preferences can persist locally.
