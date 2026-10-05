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

Synthetic cold landing load at 1.6 Mbps, 150 ms latency and 4× CPU slowdown, 1280×720 viewport:

| Metric | Before final optimization | Final |
|---|---:|---:|
| Transfer | 1,469,084 bytes | 910,929 bytes |
| Largest contentful paint | 8.132 s | 5.100 s |
| Cumulative layout shift | 0.00092 | 0.00080 |

Slow-network first load remains a limitation. These local measurements are not a production Core Web Vitals certification or a Lighthouse score. Production hosting compression, caching and real-device measurements remain to be evaluated. Safari/Firefox and actual screen-reader testing were not performed.
