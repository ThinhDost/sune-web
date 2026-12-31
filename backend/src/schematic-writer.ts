import { appendFile, mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import {
  compileSchematic,
  validateSchematicBlueprint,
  type SchematicBlueprint
} from './schematic-compiler.js';
import {
  encodeLitematic,
  encodeSpongeSchem,
  encodeStructureNbt,
  encodeTiledStructureNbt
} from './schematic-nbt.js';

export type StagedSchematicResult = {
  slug: string;
  title: string;
  dimensions: [number, number, number];
  totalBlocks: number;
  writtenFiles: string[];
  loadHints: string[];
};

const SAFE_SLUG = /^[a-z0-9][a-z0-9_-]{1,47}$/;

async function dirExists(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

function assertContained(rootDir: string, targetPath: string): string {
  const root = resolve(rootDir);
  const resolved = resolve(root, targetPath);
  const rel = relative(root, resolved);
  if (!rel || rel.startsWith('..') || rel.includes('..')) {
    throw new Error('SCHEMATIC_PATH_TRAVERSAL_BLOCKED');
  }
  return resolved;
}

async function safeWrite(rootDir: string, relPath: string, data: Buffer, written: string[]) {
  const fullPath = assertContained(rootDir, relPath);
  await mkdir(dirname(fullPath), { recursive: true });
  await writeFile(fullPath, data);
  written.push(relPath.replace(/\\/g, '/'));
}

export async function writeStagedSchematicFiles(
  serverDir: string,
  rawBlueprint: SchematicBlueprint,
  options?: { eventsLogPath?: string; actorLabel?: string }
): Promise<StagedSchematicResult> {
  const blueprint = validateSchematicBlueprint(rawBlueprint);
  if (!SAFE_SLUG.test(blueprint.slug)) throw new Error('SCHEMATIC_SLUG_INVALID');

  const compiled = compileSchematic(blueprint);
  const schemBuf = encodeSpongeSchem(compiled);
  const litematicBuf = encodeLitematic(compiled);
  const nbtBuf = encodeStructureNbt(compiled);
  const tiledNbt = encodeTiledStructureNbt(compiled);

  const fileStem = `sune_${compiled.slug}`;
  const writtenFiles: string[] = [];
  const loadHints: string[] = [];

  await safeWrite(serverDir, `sune-schematics/${fileStem}.schem`, schemBuf, writtenFiles);
  await safeWrite(serverDir, `sune-schematics/${fileStem}.litematic`, litematicBuf, writtenFiles);
  await safeWrite(serverDir, `sune-schematics/${fileStem}.nbt`, nbtBuf, writtenFiles);

  // Drop directly into detected mod/plugin directories so admins do not copy files manually.
  if (await dirExists(resolve(serverDir, 'plugins/WorldEdit')) || await dirExists(resolve(serverDir, 'plugins/FastAsyncWorldEdit'))) {
    const weFolder = await dirExists(resolve(serverDir, 'plugins/FastAsyncWorldEdit'))
      ? 'plugins/FastAsyncWorldEdit/schematics'
      : 'plugins/WorldEdit/schematics';
    await safeWrite(serverDir, `${weFolder}/${fileStem}.schem`, schemBuf, writtenFiles);
    loadHints.push(`//schem load ${fileStem} && //paste`);
  } else if (await dirExists(resolve(serverDir, 'config/worldedit'))) {
    await safeWrite(serverDir, `config/worldedit/schematics/${fileStem}.schem`, schemBuf, writtenFiles);
    loadHints.push(`//schem load ${fileStem} && //paste`);
  }

  if (await dirExists(resolve(serverDir, 'schematics'))) {
    await safeWrite(serverDir, `schematics/${fileStem}.nbt`, nbtBuf, writtenFiles);
    await safeWrite(serverDir, `schematics/${fileStem}.litematic`, litematicBuf, writtenFiles);
    loadHints.push(`Litematica/Create: ${fileStem}`);
  }

  if (await dirExists(resolve(serverDir, 'world'))) {
    for (const tile of tiledNbt) {
      await safeWrite(serverDir, `world/generated/sune/structures/${compiled.slug}${tile.suffix}.nbt`, tile.buffer, writtenFiles);
    }
    loadHints.push(
      tiledNbt.length === 1
        ? `Structure Block: sune:${compiled.slug}`
        : `Structure Block (${tiledNbt.length} tiles): sune:${compiled.slug}_x0_y0_z0`
    );
  }

  if (!loadHints.length) {
    loadHints.push(`sune-schematics/${fileStem}.litematic`);
  }

  if (options?.eventsLogPath) {
    await mkdir(dirname(options.eventsLogPath), { recursive: true });
    await appendFile(
      options.eventsLogPath,
      JSON.stringify({
        ts: new Date().toISOString(),
        event: 'schematic.staged',
        slug: compiled.slug,
        title: compiled.title,
        totalBlocks: compiled.totalBlocks,
        dimensions: [compiled.width, compiled.height, compiled.length],
        actor: options.actorLabel ?? 'Sora',
        hint: loadHints[0]
      }) + '\n',
      'utf8'
    ).catch(() => {});
  }

  return {
    slug: compiled.slug,
    title: compiled.title,
    dimensions: [compiled.width, compiled.height, compiled.length],
    totalBlocks: compiled.totalBlocks,
    writtenFiles,
    loadHints
  };
}
