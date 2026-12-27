# Sune website

A frontend using plain HTML, CSS and JavaScript, with locally bundled fonts, character artwork and music. The [public website](https://sune-web.pages.dev/#/signin) connects account views to the production Discord backend. The local Python server previews assets and sample server views without a build step; it does not proxy authentication.

The published website includes the [API workspace and connector setup](../docs/backend/LIVE_WORKSPACE.md). Default dashboard/setup routes use the real session/API; `#/dashboard/overview?demo=1` and `#/connect?demo=1` explicitly retain the sample experience. Empty/unavailable reads never fall back to fixtures. The user confirmed real Antigravity OAuth/status/player reads, grant revocation denial and matching fresh dashboard data. Deployment details are in [PRODUCTION_DEPLOYMENT.md](../docs/backend/PRODUCTION_DEPLOYMENT.md).

The downloadable connector asset in source now includes [credential rotation/recovery](../docs/backend/CONNECTOR_ROTATION.md). This candidate is not published and needs migration 005 plus the new Worker first; the public artifact remains the previous release. Frontend interface/layout code is unchanged for this backend milestone.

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
- MCP endpoints and client configuration: `#/dashboard/mcp`
- Console, Status, Players, Servers, Automations, Permissions, Logs and Settings: dashboard navigation.
- Discord sign-in/account creation/recovery guidance: `#/signin`, `#/create`, `#/forgot`
- Interaction states: `#/states`
- Design system: `#/design`

Sune provides scoped MCP endpoints for Minecraft hosts. The read-only connector supplies observations from private RCON; an existing host MCP adapter remains future work. Instances share a gateway and do not provision a separate VPS per customer. Administrative operations and billing remain outside this release.

English/Vietnamese and light/dark/system preferences persist in the browser. Sample server commands/companion interactions remain in explicit demo mode. Live source reads scoped API observations and uses instance endpoints returned by the backend, with unavailable metrics shown as null. Discord first sign-in creates a real Sune account. Copying a configuration does not authorize a client or establish a connection. Host passwords, Discord tokens, MCP tokens and CSRF values are not stored in browser storage.

## Production account flow

`session.js` checks `/auth/providers` and `/api/v1/session` using same-origin requests. `account-view.js` handles loading, anonymous/authenticated states, network retry, callback errors and logout. There are no Sune password/email forms. Discord handles account recovery. The dashboard account link displays the escaped Discord name and opens the account/logout screen; phone navigation scrolls to reach it.

The primary button opens a fixed `/auth/login` URL. The server owns OAuth state and redirects back to the dashboard. Session cookies are HttpOnly/Secure; CSRF stays in memory and accompanies logout. Nothing writes session/CSRF values to browser storage. A failed logout remains visible for retry. Plain Python preview has no backend binding, so it shows an unavailable sign-in check while the demo remains accessible. Use the production URL for real sign-in.

The generated Pages gateway routes auth/API requests through `SUNE_API`, a private binding to the `sune-api` Worker. Preview deployment URLs cannot use production authentication. See [deployment instructions](DEPLOY_CLOUDFLARE.md) and [backend architecture/database access](../docs/backend/PRODUCTION_DEPLOYMENT.md).

## Flat visual system

The UI uses flat surfaces, a floating pill navigation, rounded panels, bold M PLUS Rounded 1c headings and locally bundled Phosphor Bold icons. Blue and cyan form an analogous palette with cool neutral backgrounds; amber provides a complementary attention color, while green and red retain their success/error meanings. Light and dark modes use separate contrast-adjusted tokens. Official icon assets and their MIT license are retained under `assets/icons/phosphor/`; custom chart and flow SVGs remain data visualizations.

`flat-ui.css` applies the shared styling across landing, account, setup and dashboard views. `flat-motion.js` adds a GSAP hero entrance, subtle button feedback and scroll-linked navigation selection. Existing scroll reveals, automatic sample walkthrough and music morph remain active; reduced motion and the visual pause control suppress decorative transitions. Route cleanup disposes timelines, triggers and listeners.

Same-route language/theme redraws preserve the reading position before tearing down GSAP pins: the footer bottom, an active pin's progress, or the visible content section. Restoration waits for rebuilt layout/fonts and yields to new user input; route navigation still starts at the top. Repeated language controls preserve the focused instance rather than moving footer keyboard focus to the header.

Rounded headings and body copy remain. Small navigation/supporting labels and footer text use the existing local Geist face; footer links are 15px for better readability. Numeric and code font roles are unchanged.

## Music controls

Click the supplied dancing BMO GIF at the bottom right to open the playlist, then press Play or choose a track. The original transparent GIF is retained as `assets/companions/bmo-dancing.gif`; opening the panel does not start playback. A canvas still of the current frame replaces the animation while visual motion is paused or reduced motion is enabled. The panel fades and lifts into place above the dancer using GSAP. The GIF stays visible and clickable throughout the transition, with a clear gap below the panel. Interrupted opening/closing transitions continue from their current pose, including rapid repeated clicks. Reduced motion or the visual pause preference makes opening/closing immediate. Playback starts only after interaction. Controls include pause, previous/next, seeking, mute, volume and a looping playlist. Music continues across routes, language, theme and hero scenes. Track, volume and mute preferences persist; a page reload starts paused. Intro voice is not included.

To update the bundled playlist on Windows:

```powershell
.\Sync-Music.ps1 -SourceDirectory .\assets\music
```

You can supply another source directory to copy tracks into `assets/music/`. Without an explicit source, the script uses the workspace's sibling `music/` directory when present, otherwise the bundled tracks. Reload the page after syncing. Supported extensions are MP3, M4A, OGG, WAV and FLAC; playback depends on browser codec support.

## Living motion

Immediately after the hero, the original technical grid divider blends the navy field into the End void (220px desktop, 170px phones). A fixed fade at the hero’s lower edge blends the mascot into the divider without a hard crop. Its grid bends toward the origin as the page scrolls. The hero background stays unchanged. A pinned near-black scene holds a giant rounded Sune wordmark before a square twelve-block Minecraft End Portal materializes. The two central letters are consumed before the outer letters, voxel fragments and grid contract inward, and the frame expands past every viewport corner. A short canvas void passage exits directly into the existing ecosystem strip, benefits and maintenance workflow. Those sections are rendered once inside the pinned stage and remain in normal flow at release; no arrival section or content clone is added.

GSAP ScrollTrigger uses native scrolling, a one-second scrub and approximately 400vh of travel on desktop, 350vh on tablet and 280vh on phones, plus the divider. Scrolling backward reverses the timeline. The opening scale uses the viewport diagonal with a safety margin. Mobile reduces particle and fragment counts. Canvas stars have three depth/speed groups and redraw on timeline updates and resize rather than a separate endless animation loop. Pin spacing, contexts, resize handlers and observers are disposed on route changes. Reload uses native scroll restoration; breakpoint changes preserve the current phase after the existing motion modules finish refreshing.

The navbar clears the interior and returns during the exit. Skip journey remains above the music control, completes the scrub immediately and focuses the real destination. The destination is inert until arrival so its controls and automatic workflow cannot run behind the scene. Reduced motion, visual pause or missing GSAP uses a compact static Sune/portal composition followed immediately by the same product content. The theme preference is never changed by the portal.

The portal displays the supplied transparent `assets/sune/portal/End_Portal_29.webp` as a complete frame and starfield. The original CSS frame/canvas remain a load-error fallback. See `assets/sune/portal/README.md` for `portalFrameTexture`, `portalSurfaceTexture`, `particleTexture` and optional noise URLs. Replacing artwork does not require editing the timeline.

## Scroll console and BMO guide

Section 02 pins the console below the navigation while GSAP ScrollTrigger types its seven sample log lines sequentially. Native scroll controls typing and reverse scroll rewinds it. The transcript reserves its full dimensions to prevent layout jumps. Screen readers receive the complete original transcript without character-by-character announcements. Reduced motion, visual pause, missing GSAP or a viewport too short for the terminal displays the full transcript in normal flow.

BMO appears only after the End Portal releases the actual destination, then stays on the right through the footer. Its brief EN/VI summaries follow the section being read.

BMO defaults to a fixed position 16px from the viewport’s right edge. Scrolling changes only its section summary, never its coordinates. Drag the sphere with a mouse, pen or touch; a movement threshold separates dragging from clicking. Pointer capture keeps a drag attached to the sphere, and viewport bounds prevent losing it offscreen. Arrow keys move it (Shift for fine movement), Home or Reset position restores its default. A custom position survives route/theme/language renders in page memory and adapts proportionally on resize. Speech stays within the viewport and hides during dragging. Desktop diameter is half the Console height, capped at 240px; screens below 900px use 88px. Sections retain their full content width.

`bmo-sphere.js` renders a procedural WebGL sphere with surface lighting and the supplied `assets/companions/bmo-smile.jpg` as its face texture. GSAP quickTo smoothly rotates the whole face/body in yaw, pitch and roll toward the pointer, with a smaller independent eye glance. A GLB model is not required for this spherical form. When WebGL is unavailable or its context is lost, the original face remains visible through a shaded circular CSS fallback.

BMO floats gently, holds its floating motion on hover/focus, suspends rendering while hidden, supports collapsing and reopening its speech, and temporarily hides while the music panel or mobile navigation is open. The guide remains usable without animation; all triggers, tweens and listeners are cleaned up on navigation. Summaries are authored locally and do not call an AI service.

The portal sits behind the Sune wordmark. Letters stretch slightly, accelerate toward the opening, shrink and fade at its center; camera entry starts after the final letter is consumed. The hero mascot note retains its original tilted italic lettering without a background panel.

The hero includes a gentle mascot float. The flat visual treatment hides the previous aura and particle layers. Use the visual motion button to pause or resume effects; this preference persists and does not affect music. Hero effects pause outside the viewport or while the tab is hidden.

Below the hero, a GSAP walkthrough starts automatically when its detail area enters the viewport. It reads a sample snapshot (19.9 TPS, three players), proposes `save-all`, illustrates an example owner's approval, simulates a save and reviews the audit. Counters, a continuous progress rail and brief content transitions accompany the five stages. Autoplay never records actual user approval. Choose “Try it yourself” to restart in manual mode, which waits for your approval or cancellation. Replay demo restarts autoplay. Nothing is sent to a server, and the dashboard's sample data is unchanged. Phase and progress survive language, theme and hero scene changes; playback pauses outside the viewport, in a hidden tab or when visual motion is paused.

The MCP diagram plays one request/response journey when visible, then stays on the result. Use Replay flow to repeat it. With reduced motion enabled, the diagram is static and autoplay shows the completed example immediately. Manual mode still waits for approval, then shows the result immediately.

GSAP ScrollTrigger adds a small scroll progress line, desktop hero depth, section entrances, staggered console/architecture/player rows and sample metric count-ups. Scrolling uses the native browser scroll; touch, keyboard and the custom scrollbar remain available. Keyboard focus immediately reveals its section. Motion respects reduced-motion and the visual pause control. Scoped GSAP contexts and observers are disposed on route changes. GSAP 3.13.0 core and ScrollTrigger are served locally from `assets/vendor/gsap/`, with original license notices retained.

The landing page's TPS chart drifts slowly from right to left, with its grid and sample snapshot fixed. The trace is illustrative, not live telemetry. It follows the same visual pause preference, stops outside the viewport or in a hidden tab, and stays static with reduced motion enabled.

## Structure

- `app.js`: routing, shared demo data, themes, language, dialogs and notifications.
- `flat-ui.css`, `flat-motion.js`: shared flat styling, GSAP entrances and control feedback.
- `end-portal.js`, `end-portal.css`: technical grid divider, reversible scroll journey and static fallback.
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
- `mcp-preview.js`: lazily loaded endpoint previews, canonical tool catalog and credential-free client examples.
- `music-player.js`, `music-player.css`: shared audio controls outside the route renderer.
- `assets/`: local fonts, character cutouts and playlist.
- `preview-server.py`: local HTTP preview with range support.

The anime hero uses a flat navy field with masked character artwork. M PLUS Rounded 1c serves interface text and headings (400/500/700/800); Chakra Petch serves numeric metrics and indices (500/600). Geist Mono remains the face for commands, logs and JSON. New fonts are local Latin/Vietnamese WOFF2 subsets, about 195 KiB in total, with original license notices retained under `assets/fonts/`. Typography roles are defined in `typography.css`. Existing legacy font assets remain available but unused faces are not requested.

Dashboard, account, connection and resource modules load on demand with their stylesheets. Loading failures offer a retry and a path home; leaving a loading route prevents its callback from replacing the new page. The landing artwork is discovered early, and audio remains unloaded until playback is requested.

## Hero artwork

The main hero serves `assets/mascots/fubuki-hero-v2.webp`, an optimized copy of the transparent cutout prepared from the supplied square artwork. Original PNG artwork is retained. Small WebP thumbnails and separate logo/icon sizes reduce initial downloads. `hero.css` places the character behind the copy and applies a vertical CSS mask to fade the lower body into the background. Mobile uses a separate composition with the face above the text. The scene controls remain manual; the fade does not depend on scrolling.

## Complete frontend journey

Open `#/connect` to choose a panel, VPS or console/RCON path and a connection mode, enter a demo server name (plus an HTTPS example URL only for an existing MCP bridge), simulate a connection check, and review tool permissions. Choose a sample success, timeout or permission-denied outcome to exercise recovery. The URL is never contacted; passwords and API tokens are not requested. The completed connection adds a named sample server to the dashboard.

Choose a Sune connector preview or an existing host MCP bridge during setup. The existing MCP host address is separate from the Sune endpoint shown on MCP Servers. The Sune connector path previews private outbound enrollment without requesting a public host address or issuing an enrollment code. Both paths simulate connection checks and permission review; neither installs software or contacts a host.

All sample servers allow read checks and block messages and save commands by default. Enabling either requires approval. Administrative operations require confirmation, restore and file deletion stay blocked, and policies apply separately to each sample server. Offline startup has a cancellable loading state; an approved stop changes the sample state to offline.

The public routes are `#/docs`, `#/docs/connect`, `#/docs/permissions`, `#/docs/troubleshooting`, `#/pricing`, `#/integrations` and `#/about`. Unknown application routes show a 404 page. Pricing states that commercial service is not available and prices are unannounced.

First Discord sign-in creates an account and returns to the sample dashboard. Connection setup, AI requests, payments and host operations remain simulated. Refreshing resets demo servers; language, theme, music and visual preferences can persist locally. Account authentication and logout use the backend, independently of those sample states.

## Public hosting

Source update 2026-10-12: live Permissions adds policy controls for approved broadcast/save, exact proposal review and approve/reject; Logs/Audit shows operation history. The connector download now includes rotation and explicit host opt-in writes. These additions require backend migrations 005/006 and the matching Worker; **they are not published**. Production remains the read-only release. See [APPROVED_OPERATIONS.md](../docs/backend/APPROVED_OPERATIONS.md). Existing demo/marketing layouts and the user's uncommitted music playlist are preserved.

The frontend is public at **https://sune-web.pages.dev/** on Cloudflare Pages.
See [DEPLOY_CLOUDFLARE.md](DEPLOY_CLOUDFLARE.md) for preparing and publishing releases.
The deployment is independent of the local preview server. Git pushes do not
currently deploy automatically. A small Pages audio handler preserves range
requests and seeking, and forwards account/API requests to the private Worker.
Other frontend assets are served statically.


The marketing page’s header area uses the same navy as the hero, with no separate top strip or extra hero margin. The shared public navbar uses a dark 2px edge, a 5px lower shadow and a soft ambient shadow to appear raised. Product content/footer retain their theme background; mobile menu and sticky behavior remain unchanged.
