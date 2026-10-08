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

## Backend proposal

The [backend discovery and API contract](docs/backend/README.md) map the frontend to a proposed REST API, shared MCP services, persisted approvals and scoped Minecraft adapters. This is a design proposal; no backend or live connection is implemented yet. The frontend now previews the SaaS host-to-endpoint journey.

Font licenses are included under `sune-preview/assets/fonts/`. No project-wide license is assigned by this repository.
