# Sune

An anime-inspired SaaS project providing scoped MCP servers for Minecraft hosts. The public website now has direct Discord sign-in backed by Cloudflare Workers and Neon PostgreSQL.

The website lives in [`sune-preview/`](sune-preview/). It uses plain HTML, CSS and JavaScript, with local fonts, character artwork and a six-track music player. No npm install or build step is required.

## Run locally

Install Python 3, then run from the repository root:

```sh
python sune-preview/preview-server.py --port 4173 --directory sune-preview
```

Open **http://127.0.0.1:4173/**. On Windows you can also run:

```powershell
.\sune-preview\Start-Preview.ps1
```

See the [website documentation](sune-preview/README.md) for routes and playlist updates.

## Current scope

- Anime landing page with three selectable hero scenes.
- Subtle hero motion, a replayable MCP diagram and a guided maintenance demo with manual approval.
- Minecraft administration dashboard and companion interactions using demo data.
- Per-server MCP endpoint previews, client configuration examples and a canonical tool catalog.
- Host setup previews for a Sune connector or an existing host-side MCP bridge.
- Four-step connection preview with retryable sample errors, permission review and named demo servers.
- Documentation, connection guides, pricing status, integrations and project information pages.
- Per-server demo policies, approval dialogs, offline startup and a 404 route.
- Discord sign-in, first-login account creation, session status and server-side logout.
- English/Vietnamese and light/dark/system preferences.
- Music playback with playlist, seeking, volume and persistent preferences.

Discord sign-in creates a real Sune account and session. MCP connections, Minecraft commands and automation remain interface demonstrations. Music playback uses the bundled audio files and starts only after user interaction.

## Backend

The [backend](backend/README.md) uses Cloudflare Workers, PostgreSQL/Neon and direct Discord OAuth2. Production supports session-scoped workspaces, connector enrollment and real Minecraft observations, MCP OAuth consent/read access and revocation; sample data is reserved for explicit demo mode. Pages forwards API/auth through a private service binding; Hyperdrive uses a restricted database role.

Current source additionally implements credential rotation, two typed commands with human approval, encrypted backup/restore, shared capacity and an isolated operations scheduler. These extensions are not deployed: production remains the last recorded read-only migrations 001–004; source has 30 tables/eight migrations, with 005–008 awaiting rollout. Scheduler defaults disabled/observe. [Progress](docs/backend/PROGRESS.md) estimates the agreed private-beta source scope at about 88%, not production feature coverage.

See [architecture and status](docs/backend/README.md), [release instructions](docs/backend/PRODUCTION_DEPLOYMENT.md), [Discord setup](docs/backend/DISCORD_OAUTH_SETUP.md) and [knowledge.md](knowledge.md) for stack/dataflow/cybersecurity explanations. Google and billing are deferred.

Font licenses are included under `sune-preview/assets/fonts/`. No project-wide license is assigned by this repository.

Staging preparation is documented in [the staging runbook](docs/backend/STAGING_RELEASE.md), with [acceptance evidence](docs/backend/STAGING_ACCEPTANCE.md) and [backup custody guidance](docs/backend/BACKUP_CUSTODY.md). Production remains read-only while recovery gates are pending.
