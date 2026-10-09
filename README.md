# Sune

An anime-inspired SaaS frontend prototype providing scoped MCP servers for Minecraft hosts.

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
- Sign-in, registration and recovery interface previews.
- English/Vietnamese and light/dark/system preferences.
- Music playback with playlist, seeking, volume and persistent preferences.

MCP connections, Minecraft commands, authentication and automation are interface demonstrations. They do not connect to a live server or create accounts. Music playback uses the bundled audio files and starts only after user interaction.

## Backend

The [backend foundation](backend/README.md) now provides PostgreSQL migrations, sessions, tenant-scoped REST reads, transactional workspace creation, revision checks and explicit local fixtures. Its [OpenAPI contract](backend/openapi.json) is generated from runtime schemas. The frontend still previews the SaaS host-to-endpoint journey and is not connected to this API.

The [target architecture and implementation status](docs/backend/README.md) distinguish available features from planned MCP transport/OAuth, live host adapters, approvals, connectors and billing. Production will use [Cloudflare Workers + managed PostgreSQL](docs/backend/WORKERS_POSTGRES_PLAN.md); the [Neon development database](docs/backend/NEON_DATABASE_SETUP.md) now contains the foundation tables, while the Node foundation remains the verified API runtime. [Direct Discord OAuth2](docs/backend/DISCORD_OAUTH_SETUP.md) is implemented with local tests and a private-credential local runner; Google comes later. Read [knowledge.md](knowledge.md) for stack and cybersecurity notes. No public backend or live host connection has been deployed.

Font licenses are included under `sune-preview/assets/fonts/`. No project-wide license is assigned by this repository.
