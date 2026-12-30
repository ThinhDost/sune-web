import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { SceneBlueprint } from '../src/operation-contract.js';
import { SceneRunner, tagSummonCommand } from '../src/scene-runner.js';

test('tagSummonCommand injects scene cleanup tag into plain and NBT summon commands', () => {
  assert.equal(
    tagSummonCommand('summon minecraft:zombie ~ ~2 ~', 'sune_scene_abc1234567'),
    'summon minecraft:zombie ~ ~2 ~ {Tags:["sune_scene_abc1234567"]}'
  );
  assert.equal(
    tagSummonCommand('summon cataclysm:ignis ~ ~2 ~ {CustomName:\'"Ignis"\'}', 'sune_scene_abc1234567'),
    'summon cataclysm:ignis ~ ~2 ~ {Tags:["sune_scene_abc1234567"],CustomName:\'"Ignis"\'}'
  );
  assert.equal(
    tagSummonCommand('summon minecraft:skeleton ~ ~ ~ {Tags:["boss"]}', 'sune_scene_abc1234567'),
    'summon minecraft:skeleton ~ ~ ~ {Tags:["sune_scene_abc1234567","boss"]}'
  );
  assert.equal(tagSummonCommand('weather thunder', 'sune_scene_abc1234567'), 'weather thunder');
});

test('SceneRunner executes beats locally with zero AI tokens, guards mobGriefing, auto-restores, and logs JSONL events', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sune-runner-'));
  const eventsLogPath = join(dir, 'agent-events.jsonl');
  const sent: string[] = [];
  const runner = new SceneRunner({
    sendCommand: async (cmd) => { sent.push(cmd); },
    eventsLogPath,
    timeScaleMs: 15
  });

  try {
    const sceneId = randomUUID();
    const bp: SceneBlueprint = {
      sceneId,
      title: 'Sakura Blood Moon',
      theme: 'boss',
      durationSec: 10,
      guardMobGriefing: true,
      restoreWeather: true,
      modNamespaces: [],
      beats: [
        { atSec: 0, command: 'bossbar add sune:blood_moon {"text":"Blood Moon"}', caption: 'BossBar' },
        { atSec: 0, command: 'weather thunder', caption: 'Storm' },
        { atSec: 2, command: 'summon minecraft:zombie ~ ~2 ~', caption: 'Wave 1' }
      ]
    };

    const outcome = await runner.startScene(bp, 'Sora');
    assert.equal(outcome.state, 'succeeded');
    assert.equal(outcome.code, 'RCON_CONFIRMED');
    assert.ok(runner.activeSceneIds().includes(sceneId));
    assert.equal(sent[0], 'gamerule mobGriefing false');
    assert.equal(sent[1], 'bossbar add sune:blood_moon {"text":"Blood Moon"}');
    assert.equal(sent[2], 'weather thunder');

    // Wait for beat at 2s (30ms) + scene completion at 10s (150ms)
    await delay(240);
    assert.equal(runner.activeSceneIds().length, 0);
    assert.ok(sent.some(cmd => cmd.startsWith('summon minecraft:zombie ~ ~2 ~ {Tags:["sune_scene_')));
    assert.ok(sent.includes('bossbar remove sune:blood_moon'));
    assert.ok(sent.includes('gamerule mobGriefing true'));
    assert.ok(sent.includes('weather clear'));

    const lines = (await readFile(eventsLogPath, 'utf8')).trim().split('\n').map(l => JSON.parse(l));
    assert.ok(lines.some(e => e.event === 'scene.started' && e.sceneId === sceneId && e.actor === 'Sora'));
    assert.ok(lines.some(e => e.event === 'scene.completed' && e.sceneId === sceneId));
  } finally {
    runner.dispose();
    await rm(dir, { recursive: true, force: true });
  }
});

test('SceneRunner rollbackScene cancels remaining beats, cleans tagged entities/bossbars, and is idempotent on unknown sceneId', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sune-runner-rb-'));
  const eventsLogPath = join(dir, 'agent-events.jsonl');
  const sent: string[] = [];
  const runner = new SceneRunner({
    sendCommand: async (cmd) => { sent.push(cmd); },
    eventsLogPath,
    timeScaleMs: 40
  });

  try {
    const sceneId = randomUUID();
    const tag = 'sune_scene_' + sceneId.replace(/-/g, '').slice(0, 10);
    const bp: SceneBlueprint = {
      sceneId,
      title: 'Runaway Wave',
      theme: 'boss',
      durationSec: 20,
      guardMobGriefing: true,
      restoreWeather: true,
      modNamespaces: [],
      beats: [
        { atSec: 0, command: 'bossbar add sune:wave_bar {"text":"Wave"}', caption: 'Bar' },
        { atSec: 5, command: 'summon minecraft:creeper ~ ~2 ~', caption: 'Should never fire' }
      ]
    };

    await runner.startScene(bp, 'Sora');
    const rb = await runner.rollbackScene({ sceneId, reason: 'Sora 401 revoked' }, 'Shiro');
    assert.equal(rb.state, 'succeeded');
    assert.equal(runner.activeSceneIds().length, 0);

    // Wait past 5s (200ms) and verify canceled creeper beat never fired!
    await delay(280);
    assert.equal(sent.some(cmd => cmd.includes('creeper')), false);
    assert.ok(sent.includes('bossbar remove sune:wave_bar'));
    assert.ok(sent.includes(`kill @e[tag=${tag}]`));
    assert.ok(sent.includes('gamerule mobGriefing true'));
    assert.ok(sent.includes('weather clear'));

    // Idempotent rollback on unknown/already-finished sceneId does not throw
    const unknownId = randomUUID();
    const rbUnknown = await runner.rollbackScene({ sceneId: unknownId, reason: 'Post-restart cleanup' }, 'Shiro');
    assert.equal(rbUnknown.state, 'succeeded');
    assert.ok(sent.includes(`kill @e[tag=sune_scene_${unknownId.replace(/-/g, '').slice(0, 10)}]`));

    const lines = (await readFile(eventsLogPath, 'utf8')).trim().split('\n').map(l => JSON.parse(l));
    assert.ok(lines.some(e => e.event === 'scene.rolled_back' && e.sceneId === sceneId && e.actor === 'Shiro'));
  } finally {
    runner.dispose();
    await rm(dir, { recursive: true, force: true });
  }
});
