import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

export type ServerLoader = 'vanilla' | 'paper' | 'fabric' | 'forge' | 'neoforge' | 'unknown';

export type CuratedModProp = {
  namespace: string;
  label: string;
  entityPrefix: string;
  itemPrefix: string;
  griefWarning: boolean;
};

export type ServerCapabilities = {
  loader: ServerLoader;
  mcVersion: string | null;
  installedMods: string[];
  curatedProps: CuratedModProp[];
};

const MOD_SLUG_RULES: Array<{ pattern: RegExp; prop: CuratedModProp }> = [
  {
    pattern: /cataclysm/i,
    prop: { namespace: 'cataclysm', label: "L_Ender's Cataclysm", entityPrefix: 'cataclysm:', itemPrefix: 'cataclysm:', griefWarning: true }
  },
  {
    pattern: /cobblemon/i,
    prop: { namespace: 'cobblemon', label: 'Cobblemon', entityPrefix: 'cobblemon:', itemPrefix: 'cobblemon:', griefWarning: false }
  },
  {
    pattern: /iceandfire|ice_and_fire/i,
    prop: { namespace: 'iceandfire', label: 'Ice and Fire', entityPrefix: 'iceandfire:', itemPrefix: 'iceandfire:', griefWarning: true }
  },
  {
    pattern: /mowziesmobs|mowzie/i,
    prop: { namespace: 'mowziesmobs', label: "Mowzie's Mobs", entityPrefix: 'mowziesmobs:', itemPrefix: 'mowziesmobs:', griefWarning: true }
  },
  {
    pattern: /twilightforest|twilight_forest/i,
    prop: { namespace: 'twilightforest', label: 'The Twilight Forest', entityPrefix: 'twilightforest:', itemPrefix: 'twilightforest:', griefWarning: true }
  },
  {
    pattern: /mythicmobs|mythic_mobs/i,
    prop: { namespace: 'mythicmobs', label: 'MythicMobs', entityPrefix: 'mythicmobs:', itemPrefix: 'mythicmobs:', griefWarning: true }
  }
];

export const CURATED_MOD_PROPS: readonly CuratedModProp[] = MOD_SLUG_RULES.map(rule => rule.prop);

const slugPattern = /^[a-z][a-z0-9_-]{1,31}$/;

export function normalizeModSlug(raw: string): string | null {
  const base = raw.replace(/\.jar$/i, '').trim();
  for (const rule of MOD_SLUG_RULES) {
    if (rule.pattern.test(base)) return rule.prop.namespace;
  }
  const token = base
    .toLowerCase()
    .replace(/-(?:fabric|forge|neoforge|quilt|paper|spigot|mc\d[\d.]*|v?\d[\d.+_-]*).*$/i, '')
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^[^a-z]+/, '')
    .replace(/_+$/, '')
    .slice(0, 32);
  return slugPattern.test(token) ? token : null;
}

function detectLoader(software: string | null | undefined, rootFiles: string[], hasModsDir: boolean, hasPluginsDir: boolean): ServerLoader {
  const joined = `${software ?? ''} ${rootFiles.join(' ')}`.toLowerCase();
  if (joined.includes('neoforge')) return 'neoforge';
  if (joined.includes('fabric')) return 'fabric';
  if (joined.includes('forge')) return 'forge';
  if (joined.includes('paper') || joined.includes('purpur') || joined.includes('spigot') || joined.includes('bukkit')) return 'paper';
  if (joined.includes('vanilla')) return 'vanilla';
  if (hasModsDir) return 'fabric';
  if (hasPluginsDir) return 'paper';
  return 'vanilla';
}

function extractMcVersion(software: string | null | undefined): string | null {
  if (!software) return null;
  const match = /\b(1\.\d{1,2}(?:\.\d{1,2})?|2\d\.\d{1,2}(?:\.\d{1,2})?)\b/.exec(software);
  return match ? match[1]! : null;
}

async function listJarNames(dirPath: string): Promise<string[] | null> {
  try {
    const entries = await readdir(dirPath, { withFileTypes: true });
    return entries.filter(e => e.isFile() && /\.jar$/i.test(e.name)).map(e => e.name);
  } catch {
    return null;
  }
}

export async function scanServerCapabilities(options: {
  serverDir?: string;
  pluginsDir?: string;
  software?: string | null;
  plugins?: string[] | null;
}): Promise<ServerCapabilities> {
  let rootFiles: string[] = [];
  let modsJars: string[] | null = null;
  let pluginsJars: string[] | null = null;

  if (options.serverDir) {
    try {
      const entries = await readdir(options.serverDir, { withFileTypes: true });
      rootFiles = entries.map(e => e.name);
    } catch {
      rootFiles = [];
    }
    modsJars = await listJarNames(join(options.serverDir, 'mods'));
    pluginsJars = await listJarNames(join(options.serverDir, 'plugins'));
  }
  if (!pluginsJars && options.pluginsDir) {
    pluginsJars = await listJarNames(options.pluginsDir);
  }

  const rawNames = [
    ...(modsJars ?? []),
    ...(pluginsJars ?? []),
    ...(options.plugins ?? [])
  ];

  const installedSet = new Set<string>();
  for (const raw of rawNames) {
    const slug = normalizeModSlug(raw);
    if (slug && slug !== 'minecraft' && slug !== 'sune') installedSet.add(slug);
  }
  const installedMods = [...installedSet].sort().slice(0, 80);
  const curatedProps = CURATED_MOD_PROPS.filter(prop => installedSet.has(prop.namespace));
  const loader = detectLoader(options.software, rootFiles, modsJars !== null, pluginsJars !== null || Boolean(options.plugins?.length));

  return {
    loader,
    mcVersion: extractMcVersion(options.software),
    installedMods,
    curatedProps
  };
}

export function extractAllowedModsFromRules(rules: Record<string, unknown> | null | undefined): string[] {
  if (!rules || typeof rules !== 'object') return [];
  const mods: string[] = [];
  for (const [key, val] of Object.entries(rules)) {
    if (key.startsWith('mod:') && val === 'allow') {
      const slug = key.slice(4);
      if (slugPattern.test(slug) && slug !== 'minecraft' && slug !== 'sune') mods.push(slug);
    }
  }
  return [...new Set(mods)].sort();
}

export function normalizeStoredCapabilities(raw: unknown, software?: string | null, plugins?: string[] | null): ServerCapabilities {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Partial<ServerCapabilities>;
    const loader: ServerLoader = obj.loader && ['vanilla', 'paper', 'fabric', 'forge', 'neoforge', 'unknown'].includes(obj.loader) ? obj.loader : 'vanilla';
    const installedMods = Array.isArray(obj.installedMods)
      ? [...new Set(obj.installedMods.filter((m): m is string => typeof m === 'string' && slugPattern.test(m)))].sort().slice(0, 80)
      : [];
    const curatedProps = CURATED_MOD_PROPS.filter(prop => installedMods.includes(prop.namespace));
    return {
      loader,
      mcVersion: typeof obj.mcVersion === 'string' ? obj.mcVersion.slice(0, 24) : extractMcVersion(software),
      installedMods,
      curatedProps
    };
  }
  const fallbackMods = Array.isArray(plugins)
    ? [...new Set(plugins.map(normalizeModSlug).filter((m): m is string => Boolean(m) && m !== 'minecraft' && m !== 'sune'))].sort().slice(0, 80)
    : [];
  return {
    loader: detectLoader(software, [], false, fallbackMods.length > 0),
    mcVersion: extractMcVersion(software),
    installedMods: fallbackMods,
    curatedProps: CURATED_MOD_PROPS.filter(prop => fallbackMods.includes(prop.namespace))
  };
}
