# Frontend completion check — 2026-10-05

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
