---
name: sune-minecraft-architect
description: Use when a player or server owner asks to design, generate, or stage a Minecraft schematic build (stage_schematic) or direct a timed live Minecraft event (stage_event_scene) through a Sune MCP server. Enforces mod allowlist checks, strict architectural layering, and valid parametric JSON payloads.
---

# Sune Minecraft Architect & Showrunner Skill

Use this skill whenever the user asks to design a Minecraft house, shrine, castle, tower, arena, or timed server event via Sune MCP tools.

## 1. Mandatory Pre-Flight Check

Before calling `stage_schematic` or `stage_event_scene`:
1. Call `get_server_capabilities` first to read the server loader (`vanilla`, `paper`, `fabric`, `forge`, `neoforge`), Minecraft version, installed mods, and `allowedModNamespaces`.
2. Never use non-`minecraft:` block or entity IDs unless that exact namespace is present in `allowedModNamespaces`.
3. Never output raw block coordinate arrays or blocked admin commands (`/stop`, `/op`, `/deop`, `/reload`, `/execute`). Every write action waits for one human Hanko approval on Sune Web.

## 2. Mode & Dimension Guide (`stage_schematic`)

Hard engine limits: `size: [width, height, length]` within `width 3..96`, `height 3..64`, `length 3..96`, volume `width * height * length <= 250000`, `ops.length <= 96`, `slug` lowercase `2..48` chars (`a-z0-9_-`).

| Mode | Target Footprint (W x L) | Target Height (H) | Material Style |
| :--- | :--- | :--- | :--- |
| `survival` | `13..23` x `13..23` | `11..20` | Farmable vanilla blocks (`cobblestone`, `oak_planks`, `cherry_planks`, `spruce_log`, `glass`, `lantern`) |
| `showoff` | `35..57` x `35..57` | `20..36` | Monumental landmarks (grand Torii shrines, watchtower keeps, colosseum arenas) |

## 3. Strict 6-Step Layering Order

Operations execute sequentially (later ops overwrite earlier ops). Follow this order to avoid blocked doors, floating pillars, or flat boxes:
1. **Foundation & Floor:** Solid `box` at `y = 0` (`foundation` outer pad + `floor` interior).
2. **Walls & Framing:** `hollow_box` or `hollow_cylinder` for outer shell, then `pillar_ring` on corners/edges for structural depth.
3. **Openings (AFTER walls):** Use `carve` for doorways (at least 2-3 blocks wide, 3 blocks tall) and `box` with `glass` role for windows.
4. **Vertical Traversal:** Add `staircase` or `spiral_stairs` connecting floors before placing upper ceilings.
5. **Overhanging Roof & Accents:** Extend `pitched_roof` or `pagoda_roof` 1-2 blocks wider than the wall footprint on every side for real eaves. Add `torii_gate`, `dome`, `arch`, or `battlements` where appropriate.
6. **Survival Lighting:** Finish with `lantern_line` along porches, eaves, and courtyards to keep mobs from spawning.

## 4. Parametric Ops & Modifiers Reference

Supported `ops[].type` values (15 ops):
- `box` (`from`, `to`, `role`)
- `hollow_box` (`from`, `to`, `role`, optional `floor`, `ceiling`)
- `cylinder` / `hollow_cylinder` (`center` or `from/to`, `radius`, `height`, optional `thickness`, `role`)
- `dome` (`center` or `from/to`, `radius`, optional `thickness`, `role`)
- `arch` (`from`, `to`, `axis: "x" | "z"`, optional `thickness`, `role`)
- `pitched_roof` (`from`, `to`, `axis: "x" | "z"`, `role`)
- `pagoda_roof` (`from`, `to`, `role`)
- `torii_gate` (`from`, `to`, `axis: "x" | "z"`, `role`)
- `staircase` (`from`, `to`, `axis: "x" | "z"`, `role`)
- `spiral_stairs` (`center` or `from/to`, `radius`, `height`, `role`)
- `battlements` (`from`, `to`, `step`, `role`)
- `pillar_ring` (`from`, `to`, `step` or `radius`, `role`)
- `lantern_line` (`from`, `to`, `step`, `role`)
- `carve` (`from`, `to`, clears blocks to air)

Modifiers supported on any op:
- `mirrorX: true` (mirror across the blueprint X midpoint)
- `mirrorZ: true` (mirror across the blueprint Z midpoint)
- `repeatY: { count: N, stepY: S }` (stack identical floor/eave modules upward)

## 5. Verified Few-Shot `stage_schematic` Payload

Always include a fresh UUID `requestId` when calling `stage_schematic`:

```json
{
  "requestId": "00000000-0000-4000-8000-000000000001",
  "slug": "sakura_tea_house",
  "title": "Sakura Survival Tea House",
  "description": "Compact 2-story survival house with stone base, curved eaves, stairs, and lantern porch.",
  "theme": "sakura",
  "size": [15, 13, 13],
  "palette": {
    "foundation": "minecraft:cobblestone",
    "floor": "minecraft:oak_planks",
    "wall": "minecraft:cherry_planks",
    "pillar": "minecraft:stripped_spruce_log",
    "trim": "minecraft:stone_bricks",
    "roof": "minecraft:deepslate_tile_stairs",
    "roof_accent": "minecraft:crimson_planks",
    "glass": "minecraft:white_stained_glass",
    "light": "minecraft:lantern"
  },
  "ops": [
    { "type": "box", "from": [1, 0, 1], "to": [13, 0, 11], "role": "foundation" },
    { "type": "box", "from": [2, 0, 2], "to": [12, 0, 10], "role": "floor" },
    { "type": "hollow_box", "from": [2, 1, 2], "to": [12, 4, 10], "role": "wall" },
    { "type": "pillar_ring", "from": [2, 1, 2], "to": [12, 5, 10], "step": 4, "role": "pillar" },
    { "type": "box", "from": [2, 5, 2], "to": [12, 5, 10], "role": "trim" },
    { "type": "carve", "from": [6, 1, 2], "to": [8, 3, 2] },
    { "type": "box", "from": [4, 2, 2], "to": [4, 3, 2], "role": "glass", "mirrorX": true },
    { "type": "staircase", "from": [10, 1, 6], "to": [10, 5, 10], "axis": "z", "role": "floor" },
    { "type": "hollow_box", "from": [3, 6, 3], "to": [11, 8, 9], "role": "wall" },
    { "type": "pagoda_roof", "from": [0, 5, 0], "to": [14, 6, 12], "role": "roof" },
    { "type": "pagoda_roof", "from": [1, 9, 1], "to": [13, 12, 11], "role": "roof" },
    { "type": "box", "from": [5, 12, 5], "to": [9, 12, 7], "role": "roof_accent" },
    { "type": "lantern_line", "from": [2, 4, 1], "to": [12, 4, 1], "step": 4, "role": "light" }
  ]
}
```

## 6. Verified Few-Shot `stage_event_scene` Payload

Rules: `1..24` beats, `durationSec` in `10..300`, max `12` summons, `guardMobGriefing: true`, `restoreWeather: true`, `sune:*` bossbars only, safe `tellraw` without `clickEvent`/`run_command`. Host Connector executes the entire timeline locally at zero AI tokens after one Hanko approval; keep `sceneId` to support `rollback_scene`.

```json
{
  "requestId": "00000000-0000-4000-8000-000000000002",
  "sceneId": "00000000-0000-4000-8000-000000000003",
  "title": "Blood Moon Village Defense",
  "theme": "boss",
  "durationSec": 60,
  "guardMobGriefing": true,
  "restoreWeather": true,
  "modNamespaces": [],
  "beats": [
    { "atSec": 0, "command": "time set midnight", "caption": "Midnight falls over the village" },
    { "atSec": 1, "command": "weather thunder", "caption": "Storm rolls in" },
    { "atSec": 2, "command": "bossbar add sune:blood_moon {\"text\":\"Blood Moon Defense\",\"color\":\"red\"}", "caption": "Open event BossBar" },
    { "atSec": 2, "command": "bossbar set sune:blood_moon players @a", "caption": "Show BossBar to players" },
    { "atSec": 4, "command": "title @a title {\"text\":\"BLOOD MOON\",\"color\":\"dark_red\",\"bold\":true}", "caption": "Announce event start" },
    { "atSec": 10, "command": "summon minecraft:zombie ~8 ~ ~", "caption": "Spawn vanguard wave" },
    { "atSec": 55, "command": "tellraw @a [{\"text\":\"[Sune] \",\"color\":\"gold\"},{\"text\":\"Dawn breaks. Defense complete!\",\"color\":\"green\"}]", "caption": "Victory banner" },
    { "atSec": 60, "command": "bossbar remove sune:blood_moon", "caption": "Clean up BossBar" }
  ]
}
```
