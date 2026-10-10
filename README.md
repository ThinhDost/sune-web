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

The [backend](backend/README.md) provides PostgreSQL migrations, direct Discord OAuth2, sessions, tenant-scoped REST reads, transactional workspace creation, revision checks and explicit local fixtures. Its [OpenAPI contract](backend/openapi.json) is generated from runtime schemas. Frontend account views use the same-origin production API; server and MCP views still use sample data.

The [target architecture and implementation status](docs/backend/README.md) distinguish production from locally tested extensions and planned features. Connection lifecycle and [Agent OAuth/MCP](docs/backend/AGENT_OAUTH_MCP.md) are built and tested locally, awaiting deployment and real host integration. Production runs at [sune-web.pages.dev](https://sune-web.pages.dev/#/signin): Pages forwards API/auth requests through a private service binding to a Worker, then Hyperdrive connects to a separate Neon production database using a restricted role. See [deployment and database access](docs/backend/PRODUCTION_DEPLOYMENT.md) and [Discord setup](docs/backend/DISCORD_OAUTH_SETUP.md). Google comes later. Read [knowledge.md](knowledge.md) for stack and cybersecurity notes. No live Minecraft host connection is implemented; billing is deferred.

Font licenses are included under `sune-preview/assets/fonts/`. No project-wide license is assigned by this repository.
