import type { SchematicBlueprint } from './schematic-compiler.js';
import type { SceneBlueprint } from './operation-contract.js';

// Concise system guidance delivered automatically during MCP initialize handshake.
export const SUNE_MCP_INSTRUCTIONS = [
  'You are connected to Sune, a governed Minecraft MCP server with Hanko human approval.',
  '1. Always call get_server_capabilities first before proposing stage_schematic or stage_event_scene so you know the server loader, installed mods, and allowedModNamespaces.',
  '2. Never use non-minecraft: block or entity IDs unless that namespace is listed in allowedModNamespaces.',
  '3. For stage_schematic (parametric building): keep size within 96x64x96 (<=250000 volume, <=96 ops). Layer ops in strict order: (a) foundation & floor, (b) hollow_box/cylinder walls & pillar_ring, (c) carve doorways & windows AFTER walls, (d) staircase/spiral_stairs for upper floors, (e) pitched_roof or pagoda_roof extending 1-2 blocks beyond wall footprint for eaves, (f) lantern_line for survival mob-proofing. Always use mirrorX/mirrorZ/repeatY for symmetry.',
  '4. For stage_event_scene (live events): 1..24 beats, 10..300s, max 12 summons, keep guardMobGriefing=true and restoreWeather=true, use only sune:* bossbar IDs and safe tellraw JSON without clickEvent run_command.',
  '5. Never propose raw coordinate arrays or blocked admin commands (/stop, /op, /deop, /reload, /execute). Every write tool waits for human Hanko approval on Sune Web.',
  '6. For full op references and verified few-shot JSON templates, use MCP prompts sune_architect or sune_showrunner.'
].join('\n');

export const FEW_SHOT_SCHEMATIC_EXAMPLE: SchematicBlueprint = {
  slug: 'sakura_tea_house',
  title: 'Sakura Survival Tea House',
  description: 'Compact 2-story survival house with stone base, curved eaves, stairs, and lantern porch.',
  theme: 'sakura',
  size: [15, 13, 13],
  palette: {
    foundation: 'minecraft:cobblestone',
    floor: 'minecraft:oak_planks',
    wall: 'minecraft:cherry_planks',
    pillar: 'minecraft:stripped_spruce_log',
    trim: 'minecraft:stone_bricks',
    roof: 'minecraft:deepslate_tile_stairs',
    roof_accent: 'minecraft:crimson_planks',
    glass: 'minecraft:white_stained_glass',
    light: 'minecraft:lantern'
  },
  ops: [
    { type: 'box', from: [1, 0, 1], to: [13, 0, 11], role: 'foundation' },
    { type: 'box', from: [2, 0, 2], to: [12, 0, 10], role: 'floor' },
    { type: 'hollow_box', from: [2, 1, 2], to: [12, 4, 10], role: 'wall' },
    { type: 'pillar_ring', from: [2, 1, 2], to: [12, 5, 10], step: 4, role: 'pillar' },
    { type: 'box', from: [2, 5, 2], to: [12, 5, 10], role: 'trim' },
    { type: 'carve', from: [6, 1, 2], to: [8, 3, 2] },
    { type: 'box', from: [4, 2, 2], to: [4, 3, 2], role: 'glass', mirrorX: true },
    { type: 'staircase', from: [10, 1, 6], to: [10, 5, 10], axis: 'z', role: 'floor' },
    { type: 'hollow_box', from: [3, 6, 3], to: [11, 8, 9], role: 'wall' },
    { type: 'pagoda_roof', from: [0, 5, 0], to: [14, 6, 12], role: 'roof' },
    { type: 'pagoda_roof', from: [1, 9, 1], to: [13, 12, 11], role: 'roof' },
    { type: 'box', from: [5, 12, 5], to: [9, 12, 7], role: 'roof_accent' },
    { type: 'lantern_line', from: [2, 4, 1], to: [12, 4, 1], step: 4, role: 'light' }
  ]
};

export const FEW_SHOT_SHOWRUNNER_EXAMPLE: Omit<SceneBlueprint, 'sceneId'> = {
  title: 'Blood Moon Village Defense',
  theme: 'boss',
  durationSec: 60,
  guardMobGriefing: true,
  restoreWeather: true,
  modNamespaces: [],
  beats: [
    { atSec: 0, command: 'time set midnight', caption: 'Midnight falls over the village' },
    { atSec: 1, command: 'weather thunder', caption: 'Storm rolls in' },
    { atSec: 2, command: 'bossbar add sune:blood_moon {"text":"Blood Moon Defense","color":"red"}', caption: 'Open event BossBar' },
    { atSec: 2, command: 'bossbar set sune:blood_moon players @a', caption: 'Show BossBar to players' },
    { atSec: 4, command: 'title @a title {"text":"BLOOD MOON","color":"dark_red","bold":true}', caption: 'Announce event start' },
    { atSec: 10, command: 'summon minecraft:zombie ~8 ~ ~', caption: 'Spawn vanguard wave' },
    { atSec: 55, command: 'tellraw @a [{"text":"[Sune] ","color":"gold"},{"text":"Dawn breaks. Defense complete!","color":"green"}]', caption: 'Victory banner' },
    { atSec: 60, command: 'bossbar remove sune:blood_moon', caption: 'Clean up BossBar' }
  ]
};

export function buildArchitectPrompt(args: { request?: string | undefined; mode?: string | undefined; theme?: string | undefined }): string {
  const mode = args.mode === 'showoff' ? 'showoff' : 'survival';
  const theme = args.theme || 'sakura';
  const reqLine = args.request ? `Player build request: "${args.request}"` : 'Player build request: design a balanced Minecraft build matching the player conversation.';
  const sizeGuide = mode === 'showoff'
    ? 'Showoff / Server landmark target: 35..57 width/length, 20..36 height (grand Torii shrine, watchtower keep, colosseum arena).'
    : 'Survival target: 13..23 width/length, 11..20 height using easily farmable blocks (cobblestone, planks, logs, glass, lanterns).';

  return [
    '# Sune Minecraft Parametric Architect Guide',
    reqLine,
    `Target mode: ${mode} (${sizeGuide})`,
    `Preferred palette theme: ${theme}`,
    '',
    '## Required Workflow',
    '1. Call `get_server_capabilities` first. Only use non-`minecraft:` blocks if their namespace is in `allowedModNamespaces`.',
    '2. Design a compact `SchematicBlueprint` and call `stage_schematic` with a fresh UUID `requestId`.',
    '3. Keep dimensions inside `width 3..96`, `height 3..64`, `length 3..96`, total volume `<= 250000`, `ops <= 96`.',
    '',
    '## Strict Layering Order (Prevents Broken Doors & Flat Roofs)',
    '1. Foundation & floor (`box` at `y=0`).',
    '2. Outer shell (`hollow_box` or `hollow_cylinder`) + structural corners (`pillar_ring`).',
    '3. Openings (`carve` for 2-3 block wide doorways and windows, placed AFTER walls).',
    '4. Interior traversal (`staircase` or `spiral_stairs`) for multi-story builds.',
    '5. Overhanging roof (`pitched_roof` or `pagoda_roof`, 1-2 blocks wider than walls on every side) + `torii_gate` / `battlements` / `dome` accents.',
    '6. Survival lighting (`lantern_line` along porches and courtyards).',
    '',
    '## Available Parametric Ops',
    '`box`, `hollow_box` (`floor`, `ceiling`), `cylinder`, `hollow_cylinder` (`radius`, `height`, `thickness`), `dome` (`radius`, `thickness`), `arch` (`axis`, `thickness`), `pitched_roof` (`axis`), `pagoda_roof`, `torii_gate` (`axis`), `staircase` (`axis`), `spiral_stairs` (`radius`, `height`), `battlements` (`step`), `pillar_ring` (`step` or `radius`), `lantern_line` (`step`), `carve`.',
    'Modifiers allowed on any op: `mirrorX: true`, `mirrorZ: true`, `repeatY: { count, stepY }`.',
    '',
    '## Verified Few-Shot Example (`stage_schematic` payload, add UUID `requestId`)',
    '```json',
    JSON.stringify(FEW_SHOT_SCHEMATIC_EXAMPLE, null, 2),
    '```'
  ].join('\n');
}

export function buildShowrunnerPrompt(args: { request?: string | undefined; durationSec?: string | undefined }): string {
  const dur = args.durationSec || '60';
  const reqLine = args.request ? `Event request: "${args.request}"` : 'Event request: direct an exciting timed Minecraft event.';
  return [
    '# Sune AI Live Showrunner Guide',
    reqLine,
    `Target duration: ${dur}s (allowed range: 10..300s, 1..24 beats, max 12 summons).`,
    '',
    '## Required Workflow',
    '1. Call `get_server_capabilities` to inspect installed mods and `allowedModNamespaces`.',
    '2. Call `stage_event_scene` with fresh UUID `requestId` and `sceneId`. Host Connector plays all beats locally at 0 AI tokens after one Hanko approval.',
    '3. Keep `guardMobGriefing: true` and `restoreWeather: true` unless the owner explicitly asks otherwise.',
    '4. Use only `sune:*` bossbar IDs and safe `tellraw` JSON (never `clickEvent` / `run_command`).',
    '5. Keep `sceneId` ready so `rollback_scene` can clean up entities and bossbars in one click if needed.',
    '',
    '## Verified Few-Shot Example (`stage_event_scene` payload, add UUID `requestId` and `sceneId`)',
    '```json',
    JSON.stringify(FEW_SHOT_SHOWRUNNER_EXAMPLE, null, 2),
    '```'
  ].join('\n');
}
