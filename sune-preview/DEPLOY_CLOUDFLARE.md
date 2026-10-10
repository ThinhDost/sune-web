# Cloudflare Pages hosting

The Sune static frontend is hosted at **https://sune-web.pages.dev/**.
Cloudflare project: `sune-web`. Production branch: `main`.

The initial deployment was uploaded directly with Wrangler. Hosting runs on
Cloudflare and does not depend on the local Python preview server. GitHub pushes
do not automatically publish a new version; run the deployment command below
after reviewing frontend changes.

## Prepare a release

From `sune-preview/`, choose a new, empty destination:

```powershell
.\Prepare-Pages.ps1 -Destination .\.pages-build\release-01
```

The script copies HTML/CSS/JavaScript and local runtime assets, retaining font
license files. It excludes local Python/PowerShell helpers, Markdown reference
documents and other repository material. It checks the Pages file-count and
25 MiB per-file limits before copying. It never deletes or modifies source files.
The `_headers` file makes stable asset filenames revalidate after updates.
The script also generates `_worker.js` and `_routes.json`. Music uses the streamed
range handler. Auth/API/MCP/health/readiness requests use the private backend
gateway; other frontend assets are served statically.

## Publish a release

Use an authenticated Cloudflare account with Pages write access:

```powershell
..\backend\node_modules\.bin\wrangler.cmd login --device --scopes account:read user:read pages:write
..\backend\node_modules\.bin\wrangler.cmd pages deploy .\.pages-build\release-01 --project-name sune-web --branch main
```

Skip login while the existing session is valid. Keep credentials in Wrangler's
local credential store or environment variables; do not put them in Git or in
the upload directory. The existing project is a Pages project, so subsequent
uploads use the ordinary `pages deploy` command. Install the pinned Wrangler with
`npm ci --ignore-scripts` in `backend/` first. Run from `sune-preview/` so
`wrangler.jsonc` supplies the production `SUNE_API` service binding. The backend
Worker must already be deployed; Pages write access alone does not deploy it.
Backend provisioning and its additional scopes are documented in
[`PRODUCTION_DEPLOYMENT.md`](../docs/backend/PRODUCTION_DEPLOYMENT.md).

## Application behavior

The application uses hash routes, such as `/#/docs`, `/#/connect` and
`/#/dashboard/overview`; it needs no build command or server-side routing.
The bundled fonts, mascot, icons, GSAP and six music tracks are served locally
from the Pages origin. Cloudflare handles HTTPS. Because the default Pages asset
server returns `200` for byte-range requests, `Cloudflare-Audio-Worker.mjs` adds
streamed `206` responses for the bundled music files, including suffix ranges,
`If-Range`, `HEAD` and invalid-range `416` responses. It does not buffer entire
tracks in memory. The builder supplies exact track sizes for each release.
The source route manifest also sends `/auth/*`, `/api/*`, `/mcp/*`, `/oauth/*`,
`/.well-known/oauth-protected-resource/*`, `/.well-known/oauth-authorization-server/*`,
`/healthz` and `/readyz` to the gateway. The OAuth/discovery additions are part of
the unpublished MCP candidate, not the deployed Discord release. Production uses only the canonical
`https://sune-web.pages.dev` origin; preview URLs return 403 for backend routes.
Gateway requests preserve cookies and redirects, replace the client IP header
and never fall back to the static SPA if the backend binding is missing.

Run its dependency-free checks with Node.js:

```powershell
node .\Cloudflare-Audio-Worker.test.mjs
node .\Cloudflare-Gateway.test.mjs
```

Eleven stream/range cases pass. Public verification checked desktop/mobile,
portal skip, docs/connect/dashboard, fonts, partial music responses and actual
playback plus seeking to 50%. No JavaScript or unexpected HTTP errors occurred.
Discord account views use the real production backend. The published
Minecraft/MCP/automation views remain demonstrations; source dashboard/setup
now use the API, with samples only in explicit `?demo=1` mode. Publish these only
with the matching backend, migrations and OAuth KV; see the candidate rollout
section in [PRODUCTION_DEPLOYMENT.md](../docs/backend/PRODUCTION_DEPLOYMENT.md).
Register `https://sune-web.pages.dev/auth/callback`
in Discord Developer Portal → Sune → OAuth2, retaining the local redirect.
The Python preview server serves static assets only, so it cannot verify this
production account flow.

Release `41c7cb25` was published on 2026-10-09 with the private backend binding.
Public health/readiness/providers, anonymous session, OAuth start/callback
recovery, source matching, preview isolation and audio ranges passed. Desktop
and phone public account/product navigation passed. The user confirmed real
production Discord consent, their account name, logout and sign-in again. See
[FRONTEND_QA.md](FRONTEND_QA.md) for exact scope and limits.

Initial source release: `b7ffa05`, with the current local playlist included in
the public bundle. That pre-existing playlist change was preserved outside
the hosting configuration commit.

Provider references: [Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/),
[Limits](https://developers.cloudflare.com/pages/platform/limits/),
[Headers](https://developers.cloudflare.com/pages/configuration/headers/).
