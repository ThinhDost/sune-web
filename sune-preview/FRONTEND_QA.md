# Frontend completion check — 2026-10-05

## MCP/OAuth gateway routing — 2026-10-10, source only

Added private service routing for `/oauth` and two fixed OAuth discovery prefixes. Gateway tests cover canonical-origin preview isolation, trusted IP replacement, cookies/manual redirects, static assets and direct SSE stream pass-through. No visual/UI change, Pages deployment or new Minecraft connection is claimed. The uncommitted music playlist stays outside this task's commit.

## Language scroll restoration and readable small text — 2026-10-09

Reproduced a roughly 5,000px upward jump when switching language at the footer: removing portal/console pin spacers during a full redraw clamped native scroll. Same-route redraws now capture the viewport before cleanup and restore the page bottom, active pin progress or reading-section offset after rebuilding. Refresh temporarily disables native smooth scrolling; a font/layout follow-up yields to new user input. Top-of-page and route-navigation behavior remain intact. Footer language controls retain their own keyboard focus instead of focusing the matching header control.

Small navigation/supporting text and footer copy use the existing local Geist face. Footer links are 15px with normal letter spacing; rounded display/body and numeric/mono roles remain. Browser platform-font inspection confirmed Geist for the checked Vietnamese footer link without fallback. Desktop dark and phone light screenshots were inspected.

Local Chrome regression checks passed at 1440×900 dark with motion, 390×844 light with motion, 1280×720 light/reduced motion and 1440×900 dark with GSAP blocked. Each case covers four EN/VI footer switches, section anchoring, footer focus, new user scroll taking priority, route reset and no overflow/JavaScript errors. Motion cases also preserve portal and console progress within 0.01. Additional checks keep hero at scroll zero when changing language. Existing mocked account checks passed across desktop/phone, both languages and both themes after the shared renderer change.

Production release `c548349e` publishes the fix. The same four-case browser regression matrix passed against the public website without mocked assets: repeated language changes, footer focus, section/pin preservation, hero at top, user-scroll cancellation and route reset. These are installed Chrome results; OS-specific text rasterization, physical devices and Safari/Firefox are not claimed. The pre-existing uncommitted playlist remains unchanged and outside this task's commit.

## Discord logo and account copy — 2026-10-09

Published Pages release `c98ded50`. The account button uses the pinned Phosphor Discord logo, served locally as a currentColor mask. Removed the generic provider paragraph, deployment/demo status note and signed-in technical session paragraph. Recovery instructions and actionable error/retry messages remain; the sample dashboard button still identifies its purpose.

Existing account browser checks passed locally and against production assets at desktop 1440×900 EN and phone 390×844 VI, light/dark, using mocked provider/session states. Checks include visible Discord icon, removed status/provider notes, loading/retry, callback cancellation, escaped profile, dashboard account access and logout error/retry. Screenshots were inspected; no JavaScript errors or horizontal overflow occurred. Production account script, icon mapping and Discord SVG match source exactly. JavaScript syntax and whitespace checks passed. Backend authorization and account credentials are unchanged; the user's pre-existing playlist remains outside this commit.

## Production Discord account flow — 2026-10-09

Published Pages release `41c7cb25` at `https://sune-web.pages.dev`. Auth/API routes use the private `SUNE_API` service binding to the deployed `sune-api` Worker and Neon production database. Account routes now offer Discord sign-in, first-login account creation, recovery guidance, session status and real logout. Removed simulated email/password forms from those routes. Existing artwork, motion, music source and Minecraft/MCP sample behavior are retained.

Mocked Chrome account checks passed at 1440×900 EN and 390×844 VI, light/dark. Checks cover loading/anonymous/authenticated states, unavailable providers and retry, cancelled callback, escaped malicious profile names, no CSRF browser storage, fixed login URL, dashboard account access, failed logout retaining signed-in state and retry with CSRF. Phone navigation can scroll to the account link. Desktop and phone sign-in screenshots were inspected. These fixtures do not claim real production consent.

Public checks passed for health/readiness/providers (200), anonymous session (401), OAuth start (302 with browser-bound state and Secure/HttpOnly cookie), callback error recovery (303), exact published frontend contents, audio partial response (206) and blocked preview API (403). Installed Chrome checked fourteen public route/layout combinations across desktop EN/light and phone VI/dark without mocks: sign-in/create/recovery/docs/connect/overview/MCP. Each had one main/H1, no horizontal overflow and no JavaScript errors. Headless navigation reached Discord but did not confirm its consent UI. The user separately completed real production Discord consent, confirmed their Discord name and logout button, then confirmed successful logout and sign-in again. Real local consent was verified earlier. No personal profile/cookie/CSRF values were copied into logs or documentation.

Gateway proxy/canonical-origin/IP/cookie/redirect/error-recovery tests and all eleven audio streaming tests pass. Changed JavaScript parses successfully. Backend checks separately passed 53 Node/PostgreSQL and 6 workerd/PostgreSQL cases. The pre-existing playlist change remains outside task commits. Physical devices, Safari/Firefox and sustained GPU performance were not tested.

## SaaS MCP product update — 2026-10-08

Sune now presents MCP servers for Minecraft hosts. Added `#/dashboard/mcp` with a selected-server endpoint, separate host binding, credential-free client example, copy/selection recovery and twelve canonical tool previews. Setup distinguishes a Sune connector preview from an existing host MCP bridge. Landing, docs, about and metadata describe the SaaS model while retaining explicit demo status. Existing artwork, portal, BMO, fonts and music assets are unchanged.

Policies now use read allow/block and write approval/block across all sample servers. Messages/save default to block; lifecycle/moderation require approval; restore/delete stay blocked. Tool names match the proposed canonical registry rather than generic command execution.

Headless installed Chrome checked 64 route/layout combinations: 1440×900 and 390×844, EN/VI, light/dark, eight public/product routes. All checked cases had one main and H1, named inputs/controls, unique IDs and no horizontal document overflow. Desktop/mobile light/dark MCP screenshots and landing screenshots were inspected. Browser checks passed for both setup modes, escaped names, separate host/client addresses, reopening without duplicates, copying the selected endpoint without credentials, clipboard-denied selection recovery, per-server policy isolation, approval before a sample save, direct MCP deep links, 404, landing animation cleanup and silent playlist opening/Escape.

No JavaScript errors, unexpected HTTP failures or external endpoint requests occurred in the final run. JavaScript syntax, release packaging and whitespace were checked. The pre-existing uncommitted playlist file is preserved and excluded from this task's commit. These are local software-rendered browser results; live MCP/auth/billing, production deployment, physical-device performance and Safari/Firefox were not tested.

The older entries below describe the checks and defaults at their respective dates.

Scope: a complete, locally simulated product journey. No live Minecraft connection, authentication, AI execution, billing or deployment is included.

## Checked behavior

- Landing → host selection → configuration → sample check → permissions → named dashboard server.
- Validation, duplicate names, loading/cancellation, timeout, permission denied, retry and failed workspace opening.
- Reopening a completed connection selects the same server without duplication.
- Per-server allow/approval/block policies; no stale confirmation after route, server, theme or language changes.
- Offline startup, approved stop and cancellation logs attached to the correct sample server.
- Account form validation, in-memory drafts, cleanup of pending submission, signup workspace name and recovery routing.
- Docs, connection/permission/troubleshooting guides, pricing status, integrations, about and explicit 404 routes.
- On-demand module/style loading, load-error retry and protection against a late response replacing a newer route.
- Keyboard menus, Escape, route focus, copy feedback, native FAQ interaction, reduced motion and uninterrupted audio across routes.

## Browser and asset checks

Headless Chrome: 160 layout cases across 360/390/1280/1440 px, EN/VI and light/dark. No horizontal overflow, missing control/input names, duplicate IDs or invalid main/heading structure found in the checked views. The solid-background text contrast check found no violations; gradients and opacity were excluded. Desktop/mobile screenshots were also inspected.

No JavaScript errors, unexpected HTTP failures or requests to sample adapter endpoints in the normal journey. Audio is not requested before playback. A separate recovery check deliberately aborts one module request and verifies retry.

All nine WOFF fonts load, including Vietnamese sample text. Every decompressed font table matches its original TTF table byte for byte; originals and licenses are retained. Total font size falls from 775,268 to 412,508 bytes. Hero, secondary mascot, logo and scene thumbnails have smaller served variants.

The initial copy-feedback test checked before the asynchronous clipboard promise completed. A targeted rerun waits for the actual feedback and verifies copy/selection plus keyboard FAQ interaction; both pass.

## Performance and limits

Historical measurement before the GSAP update below: synthetic cold landing load at 1.6 Mbps, 150 ms latency and 4× CPU slowdown, 1280×720 viewport:

| Metric | Before final optimization | Final |
|---|---:|---:|
| Transfer | 1,469,084 bytes | 910,929 bytes |
| Largest contentful paint | 8.132 s | 5.100 s |
| Cumulative layout shift | 0.00092 | 0.00080 |

Slow-network first load remains a limitation. These local measurements are not a production Core Web Vitals certification or a Lighthouse score. Production hosting compression, caching and real-device measurements remain to be evaluated. Safari/Firefox and actual screen-reader testing were not performed.

## GSAP scrolling, autoplay and music morph — 2026-10-06

GSAP 3.13.0 and ScrollTrigger are served locally, preserving their original license headers. The two distributions add 116,592 bytes before hosting compression. The earlier performance figures do not include this update; no new production performance score is claimed.

Headless Chrome checks: 12 integration cases and 4 targeted checks passed. Desktop 1440×900 and 1280×720; mobile 390×844 and 360×740; EN/VI, light/dark and reduced motion were exercised. Four desktop/mobile screenshots were inspected.

- Native scrolling drives the hero depth and page progress line. Sections and console/architecture/player rows enter with GSAP timelines. Status values interpolate to 19.9 TPS, 3 players, 4.2 GB, 34% CPU and 42 ms.
- The maintenance demo starts only when its detail area is visible, progresses through all five stages, and records autoplay approval as an example rather than actual user consent. Manual mode waits for a click; cancellation, restarting after cancellation and approval pass.
- Demo phase/progress survive language and theme rerenders. Offscreen, hidden-tab and global visual-pause states stop the clock and resume it without restarting. Reduced motion shows the autoplay result immediately and preserves manual approval.
- Music opens from the launcher with a separate animated surface so controls are not scaled. Rapid reversals, Escape, focus restoration, inert closing controls and resize during closing settle correctly.
- Opening the player does not request or play audio. Explicit playback continues across route changes. ScrollTrigger instances are removed when leaving the landing page.
- Product anchor navigation and keyboard focus reveal their target content. The 360px player width includes space for the scrollbar and stays inside the viewport.
- No JavaScript errors or unexpected HTTP failures occurred in the final integration run.

The hidden-tab clock test uses a controlled `document.hidden` getter and a real visibility event. Safari/Firefox, physical mobile devices and sustained FPS measurements were not tested.

## Flat UI, pill navigation and bold icons — 2026-10-06

Flat styling spans landing, connection, documentation, account and dashboard views. The palette uses analogous blue/cyan with cool neutrals, complementary amber attention states and semantic green/red states. Official Phosphor Bold 2.1.1 SVG assets are bundled unchanged as CSS masks with their MIT license. Interface icons use the library; chart/flow SVGs remain data visualizations.

Headless Chrome: 200 layout cases passed across 360/390/768/1280/1440 px, EN/VI and light/dark, covering ten routes. No horizontal overflow, unnamed visible buttons, hand-written `svg.icon` controls, JavaScript errors or HTTP failures occurred. Updated desktop/mobile hero, workflow, music and dashboard screenshots were inspected. Light navigation foregrounds were corrected to remain readable over the hero; mobile artwork receives a stronger contrast overlay.

The solid-background contrast audit checked 1,492 text samples across ten routes in both themes without violations. Background images/gradients, inherited opacity and disabled controls were excluded; this is not a complete WCAG certification.

All 12 GSAP integration checks and four targeted checks passed against the updated preview: automatic five-stage demo, manual approval/cancellation, sample counters, native scroll effects, keyboard reveals, pause/reduced motion, route cleanup, audio persistence, morph reversal, focus restoration and 360px player containment. The counter test waits for its actual animation to begin rather than assuming a fixed delay after scrolling. The mobile pill menu opens and closes with Escape. Changed JavaScript files passed syntax checks.

The preview for this review runs on port 4174 because the existing 4173 service was serving an earlier copy. No production deployment or new performance/FPS measurements were performed. Safari/Firefox and physical-device testing remain outstanding.

## End Portal scroll journey — 2026-10-06

The section follows the hero and includes a stepped voxel divider, centered Sune wordmark, original twelve-block End-inspired frame, star tunnel and an exit frame. ScrollTrigger scrubs transforms/opacity while CSS sticky retains the scene. Native scrolling and existing product anchor navigation remain available; a focusable skip link lands below the journey with room for the floating navbar.

Headless Chrome checks passed for entry/growth, wordmark fade, fullscreen tunnel, exit/arrival and reverse scrolling; light/dark, EN/VI, 1440×900 desktop and 390×844 mobile were exercised. Stage position and horizontal containment were checked at each sampled scroll phase. The navbar hides inside the tunnel and returns at arrival. Skip changes focus to the following content. Reduced motion uses a compact static scene; pause/resume creates/removes the journey trigger and navigation disposes it. No JavaScript or HTTP errors occurred in the final journey run. Desktop and mobile frames, including the static divider, were visually inspected.

The existing 12 GSAP integration checks and 200 route/layout cases passed again after the journey was added. The 200 cases cover five viewport widths, both languages and both themes. The later navbar fade also passed the journey checks and targeted navigation checks.

Initial QA attempts encountered local memory exhaustion while Chrome/the preview server loaded resources. The completed run used a single-process headless renderer to reduce QA resource usage. No browser/FPS or physical-device performance guarantee is claimed.

## Cinematic End Portal revision — 2026-10-06

Supersedes the earlier sticky/arrival-copy implementation above. The actual next content is the ecosystem strip, benefits and maintenance workflow. Marketing passes their existing markup into the portal once. ScrollTrigger pins their containing stage; the cinematic overlay fades away and those same nodes continue in normal flow. No destination clone or extra arrival-content section is created.

Final Chrome checks sampled ten timeline positions at 1440x900, 1280x720, 390x844, 360x740, 768x1024 and 2560x1080, covering light/dark and EN/VI. Verified: centered pin, no horizontal overflow, central-letter consumption before outer letters, diagonal-based opening coverage, three-depth canvas void, inert hidden destination, unchanged theme, single destination DOM, reverse scrolling and a 10px scroll across the unpin seam without a position jump. Desktop/mobile phase screenshots were visually inspected; spacing was adjusted so the returning navbar clears the ecosystem and the skip link clears Music.

Targeted checks passed for native reload restoration at 56% (timeline and trigger both 0.56), desktop-to-mobile resize (0.55988 after settling), theme rerender (0.50021), skip focus, reduced motion, pause/resume, route cleanup and replacing frame/surface/particle assets without rewriting the timeline. Missing-GSAP fallback and manual workflow approval were also checked. Final runs reported no JavaScript errors or unexpected HTTP failures. The hidden workflow does not autoplay while the portal destination is inert.

Changed JavaScript files passed Node syntax checks. The pin uses native scroll, scrub: 1 and anticipatePin: 1; scroll distance is 400vh desktop, 350vh tablet and 280vh mobile. Canvas density and voxel fragments are reduced on smaller screens. Scoped contexts, sprite callbacks, observers, resize timers, animation-frame requests and event listeners are cleaned up on disposal.

An initial long-lived single-process Chrome QA run terminated while starting another viewport case on this memory-constrained host. Completed viewport checks used a fresh renderer per case. No sustained FPS, production Core Web Vitals, Safari/Firefox or physical-device result is claimed. The assets remain procedural placeholders; replacement instructions are in assets/sune/portal/README.md.

## Cloudflare public deployment — 2026-10-06

Production URL: https://sune-web.pages.dev/. Pages project: sune-web, production branch: main. Static source files match the b7ffa05 frontend release; the existing local playlist was included without changing its Git state. The first static deployment was e6af625a; the final audio-enabled deployment is 17604cb5.

The release builder packages 112 runtime/license files plus three generated hosting files, approximately 68.28 MiB. It validates the 25 MiB per-file limit, excludes local helpers/reference documents, never deletes source files and revalidates stable asset filenames. Cloudflare hosts the site independently of the local preview server.

Public Chrome checks passed for desktop/mobile startup, portal/skip, hash routes for docs/connect/dashboard, fonts, no horizontal overflow and no unexpected JavaScript/HTTP errors. Public HTML, portal CSS/JS, marketing and the playlist were compared byte-for-byte with the release files. Home and portal screenshots were inspected.

Cloudflare Pages initially returned 200 for Range requests, which prevented reliable seeking. A route-scoped Pages audio worker now streams partial responses for the bundled music only. Eleven dependency-free cases passed for chunk boundaries, open/suffix/multipart/invalid ranges, validators, GET and HEAD. Public beginning/middle/suffix requests returned 206 and 1024 bytes; an out-of-range request returned 416. Browser playback succeeded and seeking to 50% reached 181 seconds in a 362-second track without a media error. The worker routes only /assets/music/*; other assets remain static.

Cloudflare OAuth credentials remain in Wrangler's local store, outside Git and the release. Automatic GitHub deployment and custom domains are not configured. Redeploy instructions and Node audio checks are in DEPLOY_CLOUDFLARE.md.

## Portal layering and hero note correction — 2026-10-06

The wordmark now appears in front of the portal throughout materialization and consumption. Each letter briefly stretches, accelerates toward the same opening center, contracts and fades only at the end of the pull. Central letters finish first; camera entry begins at 66% after the outer letters finish. The mascot note uses its original tilted italic style with a transparent background, restored by removing the flat UI override.

Desktop (1440×900) and mobile (390×844) browser checks passed for readable foreground letters, decreasing letter distance/scale during consumption, all letters disappearing before camera entry, reverse scrolling, skip focus, reduced-motion access and route cleanup. Hero and intermediate portal screenshots were inspected. No unexpected JavaScript or HTTP errors occurred. JavaScript syntax and Git whitespace checks passed.

## Voxel Dissolve, scroll console and BMO — 2026-10-06

The hero background is unchanged. Its lower edge now dissolves through 50 GSAP-driven voxel tiles (25 visible on phones), falling and converging into the dark portal transition. The portal wordmark ordering and suction remain intact.

Desktop (1440×900) and phone (390×844) checks passed for sequential typing at early/middle/end scroll positions, complete transcript at the end, reverse typing, stable console pin position and no horizontal document overflow. BMO stayed hidden during the portal, appeared after skip/arrival, and selected the Console and each subsequent numbered section through closing/footer. EN/VI switching, collapse/reopen, reduced-motion full transcript and route cleanup passed with no unexpected JavaScript or HTTP errors. The phone check confirmed that BMO hides while the music panel is open and returns on close. Screenshots of the divider, circular smiling avatar, console and Vietnamese summaries were inspected.

Additional checks passed for visual pause/resume, paused floating motion, the full transcript on short landscape viewports, and guide/transcript access when GSAP is unavailable. BMO holds its float on hover/focus so controls remain stable. The transcript remains fully available to assistive technology; visual typed copies are hidden from screen readers. BMO summaries are local authored copy, with no live AI request or server operation added.


## Original divider and spherical BMO — 2026-10-07

The Voxel Dissolve divider has been replaced with the previous navy-to-void technical grid and its inward bend. The hero artwork/background and portal wordmark suction remain intact. The Console now reserves a 240px companion rail, with a 32px gap; ScrollTrigger pins the showcase together. At widths of 900px and above, BMO's diameter is half the terminal height (209.55px / 419.09px in the desktop check). Outside Console the guide follows at 144px; smaller screens use 88px to preserve the transcript width.

A dependency-free WebGL sphere computes 3D surface normals, diffuse/specular lighting and the original smiling JPEG face texture. GSAP quickTo rotates the face with the body in yaw/pitch/roll and adds a small eye glance. Changing the pointer from upper left to lower right moved the mouth center by 44px horizontally and 36px vertically, confirming that the smile moves with the body. Reduced motion and missing GSAP produced identical left/right screenshots. The renderer draws on changes, caps pixel density at 1.75, suspends while hidden/covered, and releases GPU resources on route cleanup. Unsupported/lost WebGL uses the shaded original image fallback.

Headless Chrome checks passed at 1920x1080 (VI/dark), 1440x900 (EN/dark and light), 1280x720 and 390x844 (VI/light), plus reduced motion, missing WebGL and missing GSAP. Checks covered half-height sizing, right-side alignment, sequential/reverse typing, complete transcript, portal gating, section/footer summaries, speech collapse/reopen and route cleanup. Screenshots were inspected. No JavaScript errors, unexpected HTTP failures or horizontal document overflow occurred. Pause/resume, music-panel hiding and resize from desktop to 1024px then phone also passed. Explicit refresh priorities keep the upstream portal pin ahead of the Console after rebuilding motion, preventing the console from pinning over earlier sections.

The 3D checks used Chrome's software WebGL renderer on this host. Portal regression checks also passed for foreground lettering, inward contraction, consumption before camera entry, reverse scroll, skip, desktop/mobile and reduced motion. No physical-device GPU/FPS, Safari or Firefox performance result is claimed. BMO remains an authored local guide and does not contact an AI service.


## Dancing playlist opener and box-relative BMO — 2026-10-07

The supplied 500x500 transparent eight-frame GIF replaces the Music pill. Its SHA-256 matches the original asset. Click/touch/keyboard opens the existing playlist without starting playback; Escape and close restore the opener. The panel sits above the 104px desktop or 76px phone opener. Visual pause/reduced motion renders a still frame in a DOM canvas without editing the source GIF. Two timed captures differed by 3,695 pixels while dancing and zero pixels while frozen. Pages packaging now includes `.gif` assets.

All desktop landing sections reserve one companion rail before ScrollTriggers measure layout. BMO uses each real box's bounds and stays 32px to its right, rather than docking only at Console then returning to the viewport edge. Box-edge handoff works in both scroll directions, uses GSAP quickTo, and keeps a stable threshold independent of summary length/collapse. Speech can sit above the sphere near the viewport bottom. Phone content retains full width with the compact guide.

Headless Chrome checks passed for ten anchors from workflow/routing through footer, at 1440x900 EN/dark, 1280x720 VI/light, 900x900 VI/light, 390x844 EN/dark and VI/light, plus reduced motion. Each desktop settled gap measured 32px. Console-to-status handoff and reverse, no horizontal document overflow, GIF open/Escape/focus restoration, guide hiding while the playlist is open, visual pause/resume, and playlist access after route navigation passed. No JavaScript errors or unexpected HTTP failures occurred. Screenshots of the console, status, setup, footer, GIF and mobile layouts were inspected.


## Fixed-edge draggable BMO and playlist popup — 2026-10-07

BMO now defaults to 16px from the viewport right edge. Scroll updates only the authored section summary; it no longer moves the sphere between panel anchors or switches between eased and immediate positioning. Removed the reserved section rails to restore full-width content. Native pointer capture supports mouse/touch dragging with a 6px click threshold and clamped viewport bounds. A visible drag hint, keyboard arrows (Shift for fine movement), Home and a Reset position button make moving/recovering BMO discoverable. A custom position stays in page memory through renderer changes and adapts to viewport size. Speech repositions within the viewport and hides while dragging. Gaze, whole-sphere rotation, floating and portal visibility remain.

The playlist now fades/lifts above the dancing GIF, with a separate surface and stacking order. No morph shell crosses the character. Rapid open/close reversals continue from the current transform. Escape returns focus, opening remains silent, and reduced motion/visual pause uses immediate transitions.

Headless Chrome checks passed on desktop 1440x900, phone 390x844 (touch input, Vietnamese), reduced-motion light theme 1100x720 and with GSAP requests blocked. Checks covered fixed coordinates across five rapid section jumps, mouse/touch drag without accidental summary toggling, corner bounds for sphere and speech, reset/keyboard controls, collapse/reopen, viewport resize, route cleanup and no document overflow or JavaScript errors. Frame-by-frame popup samples confirmed the dancer remained hit-testable and the popup never intersected it, including interrupted transitions. Minimum measured animated gap exceeded 4px; settled/reduced-motion gap was 12px. Desktop and phone screenshots were inspected.

Console typing still advances and reverses with scroll. Custom coordinates survived a renderer rebuild; after the portal releases, the guide adapted to an 88px sphere on a phone viewport with its speech in bounds. Animation completion is awaited before measuring entrance transforms. Tests use software-rendered Chrome and emulated touch; physical-device, Safari/Firefox and sustained frame-rate measurements are not claimed.


## Hero edge fade and supplied portal artwork — 2026-10-07

Added a fixed 160–240px gradient at the actual hero clipping edge. Its navy matches the divider, so the mascot fades fully before the crop while tabs, copy and controls retain their higher stacking order. The gradient does not move with mascot parallax and is pointer-transparent. The supplied 669×669 transparent End_Portal_29.webp is copied unchanged into assets/sune/portal and replaces the complete procedural frame/surface after loading. Original block/canvas visuals remain a load-error fallback. The centered 60% opening preserves camera coverage and letter suction; the timeline and pin priorities are unchanged.

Headless Chrome checks passed at 1800×980 and 390×844, including foreground word layering, inner-letter contraction, full consumption before camera entry, reverse scrolling, skip focus, destination interactivity, no horizontal overflow and route cleanup. Reduced-motion phone and deliberately blocked artwork checks passed without JavaScript errors. Source/copy SHA-256 hashes match. Desktop divider/portal and phone divider screenshots were inspected. Physical-device and sustained frame-rate testing were not performed.


## Continuous hero background and raised navbar — 2026-10-07

The marketing wrapper establishes its own flow and uses the hero navy behind the header. The hero top margin is zero on desktop/mobile, eliminating the separate band. Main content and footer retain their theme backgrounds. The shared public/product navbar has a 2px dark edge, 5px solid lower shadow, soft ambient shadow and subtle inner highlight, inspired by the supplied Sameko reference.

Headless Chrome checks passed for 1800×980 dark/EN and 390×844 light/VI. Wrapper and hero background colors match (#102B41); hero starts exactly at header bottom (88px desktop, 76px phone). Sticky header settles at 14px/10px after portal skip and scrolling to Console. Phone menu opens/closes with Escape, docs retains the raised navbar, and no horizontal overflow or JavaScript errors occurred. Top hero and phone menu screenshots were inspected; footer backgrounds remain correct for each theme. No physical-device test was performed.

## Rounded interface and technical metric typography — 2026-10-07

Applied self-hosted M PLUS Rounded 1c (400/500/700/800) to interface copy, titles, navigation, buttons and BMO summaries. Chakra Petch (500/600) handles numeric metrics, section indices and playlist timing; console transcripts, commands and JSON retain Geist Mono. Six Latin/Vietnamese WOFF2 subsets total 199,052 bytes, include Vietnamese combining marks, and retain font license metadata. Source links and SIL OFL licenses are included with the assets. The regular and extra-bold interface faces are preloaded.

Headless Chrome checks passed at 1440×900 EN/dark, 1280×720 VI/light and 390×844 EN/dark and VI/light. Eleven screens per case covered the landing page, docs, connect, sign-in, pricing and six dashboard routes. Browser platform-font inspection confirmed the actual custom Rounded Mplus 1c and Chakra Petch faces; console text remained Geist Mono. Vietnamese subset coverage, navbar fit, BMO/playlist typography and absence of horizontal overflow, JavaScript errors and unexpected HTTP failures were checked. Hero and dashboard screenshots were inspected. The final phone check includes workflow and hero inline metrics. Physical devices, Safari and Firefox were not tested.
## Live workspace and connector distribution — 2026-10-10

Initially source-only; subsequently published in the authorized read-only rollout below. Default dashboard/connect routes use session/scoped API; explicit `?demo=1` retains the sample UI and interactions. Preserved styles/assets, public landing motion and the user's uncommitted playlist. Live views have no sample metrics/logs/write success or preset AI companion replies. Setup creates drafts/enrollment/checks/server registrations; MCP/permissions manage real instance/grant metadata and revocation. Public docs explain the read-only connector.

Installed Chrome with isolated API mocks passed live zero/null/stale reads, escaped names, workspace/server changes, draft retry after a lost response with the same key, enrollment/check/register, create/activate/profile, clipboard-denied recovery, grant/connection revoke, viewer role, empty workspace, unavailable API, expired session/cache clearing and explicit demo navigation. 56 layout cases (desktop 1440×900/phone 390×844, EN/VI, light/dark, seven routes) had one main/H1, no duplicate IDs or horizontal overflow. Eight MCP screenshots saved; representative desktop/mobile views inspected. No page JavaScript errors. These mocks do not claim real Discord/Antigravity/Minecraft browser integration.

Standalone connector release (8,343 bytes; SHA256 `6cd7eba0b2a857d1cbcb9e5d1cfdaf3d2548b7bfc88b81cf9316a151b58b5185`) passed a separate real Minecraft 1.21.11/Java 21 → connector process → workerd → OAuth/MCP case, including revoke. It requires Node 24 and no installed npm libraries on the host. Gateway tests and eleven audio cases still pass. Pages packaging includes the `.mjs` artifact and OAuth/discovery routes; route coverage and artifact hash checked. Source syntax/whitespace pass. Playlist hash remains `25338DA096076FFE8BD9031D6170A896EA7B330853E0CD1E4F88B059FBE4F3E6`, excluded from commits. Cloud rollout, Antigravity CLI real consent/call, physical devices and Safari/Firefox remain unverified. Details and test commands: [LIVE_WORKSPACE.md](../docs/backend/LIVE_WORKSPACE.md).

## Production read-only rollout and browser OAuth — 2026-10-10

Published Pages `a77d72fa` with the matching Worker, migrations 001–004 and dedicated OAuth KV. Ten anonymous real-production Chrome cases passed: 1440×900 EN/light and 390×844 VI/dark across signin, connect, MCP, connector docs and explicit demo overview. No JavaScript errors, horizontal overflow or live sample fallback; each view had one main/H1. Six published asset hashes matched source. Preview API stayed 403, audio range stayed 206, and no private settings entered the Pages bundle. Playlist hash remains unchanged and its dirty file remains outside commits.

The user enrolled/checked/registered the local host and confirmed instance ready; the published artifact uploaded real RCON data over HTTPS. Antigravity Authenticate then reported `csrf_rejected`. A Chrome/workerd regression reproduced native form `Origin:null` under no-referrer. The Worker fix gives only consent HTML same-origin policy and permits its validated client callback in CSP; exact Origin/CSRF checks remain. Chrome form → actual loopback callback → PKCE exchange → MCP passed, with no cross-origin Referer. The final workerd suite passed 13 cases and skipped the separately verified real-Minecraft case; post-deploy anonymous smoke checks passed. The user subsequently confirmed actual Antigravity authentication/status/zero-player reads, denial after Agent grant revocation and matching fresh dashboard data. A supplied screenshot shows the expected server, fresh status and empty player list. These are user-confirmed results, separate from automated QA. No frontend visual changes were needed for this OAuth fix. Physical devices, Safari/Firefox and sustained load remain unverified.

## Connector rotation source candidate — 2026-10-10

Frontend interface/layout JavaScript/CSS is unchanged. The Node download asset is rebuilt to 16,693 bytes, SHA256 `75b746190705339a0b1a426c6f46cad17c2ea0f36500bee0afce20ee0b0e45ff`. It passed a real Minecraft/workerd/OAuth/MCP case including machine rotation while retaining the same Agent grant, then revoke denial. Backend has 80 passing Node tests and 13 passing workerd cases with Chrome consent, with the real-Minecraft case exercised separately. Pages candidate packaging has 137 files, identical artifact hash and no private settings/database files. No publish was performed: public release/hash remains the 8,343-byte artifact above until migration 005/Worker/Pages rollout. Playlist SHA256 remains `25338DA096076FFE8BD9031D6170A896EA7B330853E0CD1E4F88B059FBE4F3E6`, excluded from this commit. These checks do not constitute a new cloud/Antigravity production rotation test.

## Approved operations source candidate — 2026-10-12

Live Permissions now edits only messages/save approval policies and shows exact operation arguments/server/client/expiry/outcome with human approve/reject confirmation. Logs shows the same recent history. The Chrome test `backend/test/live-operations-ui.test.mjs` uses isolated API mocks: verifies no decision before confirmation, escaped hostile message/client text, CSRF/Idempotency-Key/If-Match and exact reviewed hash, stale revision error without silently approving a new revision, policy mutation and server switching. 1365×900 desktop/390×844 phone have no horizontal overflow or JavaScript errors. Screenshots are in ignored `backend/.local/operations-ui/`; these are mock UI evidence, not cloud/customer authorization.

Scoped operation wrapping handles long JSON/messages on mobile; marketing and explicit demo behavior are preserved. New source artifact is 26,301 bytes, SHA256 `e8fcc4a41f3d0722f10aa62ef34a66da6270f897d26715364781b3d2f1452563`. It passed real loopback Minecraft/workerd/OAuth read and individually approved save/message commands; Node/PostgreSQL has 91 passing cases and workerd has 13 plus the separately passing Minecraft case. Native browser consent remains covered. No publish was performed; backend migration 005/006 and matching Worker are required first. Playlist remains dirty and unchanged at the hash above, outside commits. Actual Antigravity write scope step-up, production approved writes, other host variants, joined players, load, physical devices and Safari/Firefox are unverified.
