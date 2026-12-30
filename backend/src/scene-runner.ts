import { appendFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { RollbackSceneArguments, SceneBeat, SceneBlueprint } from './operation-contract.js';
import type { OperationOutcome } from './operations.js';

export type SceneLifecycleEvent = {
  at: string;
  event: 'scene.started' | 'scene.beat' | 'scene.completed' | 'scene.rolled_back';
  sceneId: string;
  title?: string;
  theme?: string;
  actor?: string;
  caption?: string;
  reason?: string;
};

type ActiveSceneHandle = {
  sceneId: string;
  title: string;
  sceneTag: string;
  bossbarIds: string[];
  guardMobGriefing: boolean;
  restoreWeather: boolean;
  timers: Set<ReturnType<typeof setTimeout>>;
};

export function sceneEntityTag(sceneId: string): string {
  return 'sune_scene_' + sceneId.replace(/-/g, '').slice(0, 10);
}

export function tagSummonCommand(command: string, sceneTag: string): string {
  const trimmed = command.trim();
  if (!/^summon\s+/i.test(trimmed)) return trimmed;
  const nbtIdx = trimmed.indexOf('{');
  if (nbtIdx >= 0 && trimmed.endsWith('}')) {
    const head = trimmed.slice(0, nbtIdx).trimEnd();
    const nbt = trimmed.slice(nbtIdx);
    const existingTags = /Tags\s*:\s*\[([^\]]*)\]/i.exec(nbt);
    if (existingTags) {
      const inner = existingTags[1]!.trim();
      const updatedTags = inner.length ? `Tags:["${sceneTag}",${inner}]` : `Tags:["${sceneTag}"]`;
      return `${head} ${nbt.replace(existingTags[0], updatedTags)}`;
    }
    const innerNbt = nbt.slice(1, -1).trim();
    return innerNbt.length
      ? `${head} {Tags:["${sceneTag}"],${innerNbt}}`
      : `${head} {Tags:["${sceneTag}"]}`;
  }
  const tokens = trimmed.split(/\s+/);
  if (tokens.length === 2) return `${trimmed} ~ ~ ~ {Tags:["${sceneTag}"]}`;
  return `${trimmed} {Tags:["${sceneTag}"]}`;
}

function extractBossbarIds(beats: SceneBeat[]): string[] {
  const ids = new Set<string>();
  for (const beat of beats) {
    const match = /^bossbar\s+(?:add|set)\s+(sune:[a-z0-9_.-]{1,48})\b/i.exec(beat.command.trim());
    if (match) ids.add(match[1]!);
  }
  return [...ids];
}

export class SceneRunner {
  private readonly active = new Map<string, ActiveSceneHandle>();
  private readonly sendCommand: (command: string) => Promise<void>;
  private readonly eventsLogPath: string | undefined;
  private readonly timeScaleMs: number;

  constructor(options: { sendCommand: (command: string) => Promise<void>; eventsLogPath?: string; timeScaleMs?: number }) {
    this.sendCommand = options.sendCommand;
    this.eventsLogPath = options.eventsLogPath;
    this.timeScaleMs = options.timeScaleMs ?? 1000;
  }

  activeSceneIds(): string[] {
    return [...this.active.keys()];
  }

  private async emit(event: SceneLifecycleEvent): Promise<void> {
    if (!this.eventsLogPath) return;
    try {
      await mkdir(dirname(this.eventsLogPath), { recursive: true });
      await appendFile(this.eventsLogPath, JSON.stringify(event) + '\n', 'utf8');
    } catch {
      // Event log is best-effort for optional local puppets.
    }
  }

  private clearHandle(sceneId: string): ActiveSceneHandle | undefined {
    const handle = this.active.get(sceneId);
    if (!handle) return undefined;
    for (const timer of handle.timers) clearTimeout(timer);
    handle.timers.clear();
    this.active.delete(sceneId);
    return handle;
  }

  private async runCleanup(handle: { sceneTag: string; bossbarIds: string[]; guardMobGriefing: boolean; restoreWeather: boolean }, removeEntities: boolean): Promise<void> {
    for (const id of handle.bossbarIds) {
      await this.sendCommand(`bossbar remove ${id}`).catch(() => {});
    }
    if (removeEntities) {
      await this.sendCommand(`kill @e[tag=${handle.sceneTag}]`).catch(() => {});
    }
    if (handle.guardMobGriefing) {
      await this.sendCommand('gamerule mobGriefing true').catch(() => {});
    }
    if (handle.restoreWeather) {
      await this.sendCommand('weather clear').catch(() => {});
    }
  }

  async startScene(blueprint: SceneBlueprint, actorLabel?: string): Promise<OperationOutcome> {
    const sceneId = blueprint.sceneId.toLowerCase();
    this.clearHandle(sceneId);

    const sceneTag = sceneEntityTag(sceneId);
    const bossbarIds = extractBossbarIds(blueprint.beats);
    const handle: ActiveSceneHandle = {
      sceneId,
      title: blueprint.title,
      sceneTag,
      bossbarIds,
      guardMobGriefing: blueprint.guardMobGriefing,
      restoreWeather: blueprint.restoreWeather,
      timers: new Set()
    };

    try {
      if (blueprint.guardMobGriefing) {
        await this.sendCommand('gamerule mobGriefing false');
      }
      const immediateBeats = blueprint.beats.filter(b => b.atSec === 0);
      for (const beat of immediateBeats) {
        await this.sendCommand(tagSummonCommand(beat.command, sceneTag));
      }
    } catch {
      await this.runCleanup(handle, true);
      return { state: 'failed', code: 'RCON_NOT_SENT' };
    }

    this.active.set(sceneId, handle);
    await this.emit({
      at: new Date().toISOString(),
      event: 'scene.started',
      sceneId,
      title: blueprint.title,
      theme: blueprint.theme,
      ...(actorLabel ? { actor: actorLabel } : {})
    });

    const delayedBeats = blueprint.beats.filter(b => b.atSec > 0);
    for (const beat of delayedBeats) {
      const delayMs = Math.max(1, beat.atSec * this.timeScaleMs);
      const timer = setTimeout(() => {
        handle.timers.delete(timer);
        if (this.active.get(sceneId) !== handle) return;
        void this.sendCommand(tagSummonCommand(beat.command, sceneTag)).catch(() => {});
        void this.emit({
          at: new Date().toISOString(),
          event: 'scene.beat',
          sceneId,
          ...(actorLabel ? { actor: actorLabel } : {}),
          ...(beat.caption ? { caption: beat.caption } : {})
        });
      }, delayMs);
      timer.unref?.();
      handle.timers.add(timer);
    }

    const endMs = Math.max(1, blueprint.durationSec * this.timeScaleMs);
    const endTimer = setTimeout(() => {
      if (this.active.get(sceneId) !== handle) return;
      this.clearHandle(sceneId);
      void this.runCleanup(handle, false).then(() =>
        this.emit({
          at: new Date().toISOString(),
          event: 'scene.completed',
          sceneId,
          title: blueprint.title,
          ...(actorLabel ? { actor: actorLabel } : {})
        })
      );
    }, endMs);
    endTimer.unref?.();
    handle.timers.add(endTimer);

    return { state: 'succeeded', code: 'RCON_CONFIRMED' };
  }

  async rollbackScene(args: RollbackSceneArguments, actorLabel?: string): Promise<OperationOutcome> {
    const sceneId = args.sceneId.toLowerCase();
    const existing = this.clearHandle(sceneId);
    const cleanupTarget = existing ?? {
      sceneTag: sceneEntityTag(sceneId),
      bossbarIds: [`sune:scene_${sceneId.replace(/-/g, '').slice(0, 10)}`],
      guardMobGriefing: true,
      restoreWeather: true
    };
    await this.runCleanup(cleanupTarget, true);
    await this.emit({
      at: new Date().toISOString(),
      event: 'scene.rolled_back',
      sceneId,
      ...(existing?.title ? { title: existing.title } : {}),
      ...(actorLabel ? { actor: actorLabel } : {}),
      ...(args.reason ? { reason: args.reason } : {})
    });
    return { state: 'succeeded', code: 'RCON_CONFIRMED' };
  }

  dispose(): void {
    for (const id of [...this.active.keys()]) {
      this.clearHandle(id);
    }
  }
}
