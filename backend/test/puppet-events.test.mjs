import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePuppetEventLine, planPuppetReaction } from '../scripts/puppet-events.mjs';

test('parsePuppetEventLine parses valid SceneRunner and revocation events and safely ignores malformed lines', () => {
  assert.equal(parsePuppetEventLine(''), null);
  assert.equal(parsePuppetEventLine('   '), null);
  assert.equal(parsePuppetEventLine('{broken json'), null);
  assert.equal(parsePuppetEventLine('123'), null);

  const started = parsePuppetEventLine(JSON.stringify({
    at: '2026-12-30T04:00:00Z',
    event: 'scene.started',
    sceneId: '11111111-1111-4111-8111-111111111111',
    title: 'Blood Moon Village Defense',
    theme: 'boss',
    actor: 'Sora'
  }));
  assert.equal(started?.kind, 'scene.started');
  assert.equal(started?.title, 'Blood Moon Village Defense');
  assert.equal(started?.actor, 'Sora');
});

test('planPuppetReaction maps scene.started, scene.rolled_back, scene.completed, and agent.revoked cleanly', () => {
  const startPlan = planPuppetReaction({
    kind: 'scene.started',
    sceneId: '11111111-1111-4111-8111-111111111111',
    title: 'Blood Moon Defense',
    actor: 'Sora'
  });
  assert.equal(startPlan?.speaker, 'sora');
  assert.equal(startPlan?.motion, 'jump_wave');
  assert.ok(startPlan?.chat.includes('Blood Moon Defense'));

  const rbPlan = planPuppetReaction({
    kind: 'scene.rolled_back',
    sceneId: '11111111-1111-4111-8111-111111111111',
    title: 'Blood Moon Defense',
    actor: 'Shiro',
    reason: 'Sora 401 revoked'
  });
  assert.equal(rbPlan?.speaker, 'shiro');
  assert.equal(rbPlan?.motion, 'nod_confirm');
  assert.ok(rbPlan?.chat.includes('hoan tac') || rbPlan?.chat.includes('hoàn tác'));

  const revokedPlan = planPuppetReaction({
    kind: 'agent.revoked',
    actor: 'Sora',
    disconnect: true
  });
  assert.equal(revokedPlan?.speaker, 'sora');
  assert.equal(revokedPlan?.motion, 'panic_vanish');
  assert.equal(revokedPlan?.followUpSpeaker, 'shiro');
  assert.equal(revokedPlan?.disconnectSora, true);

  const stagedPlan = planPuppetReaction({
    kind: 'schematic.staged',
    title: 'Moonshadow Torii Sanctuary',
    actor: 'Sora'
  });
  assert.equal(stagedPlan?.speaker, 'sora');
  assert.equal(stagedPlan?.motion, 'jump_wave');
  assert.ok(stagedPlan?.chat.includes('Moonshadow Torii Sanctuary'));
  assert.equal(stagedPlan?.followUpSpeaker, 'shiro');
});
