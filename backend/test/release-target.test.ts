import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { Inventory } from '../scripts/neon-setup.js';
import { migrationManifest } from '../src/migrate.js';
import {
  RELEASE_TARGETS, releaseTarget, validateTarget, validateReleaseConfig, releaseSecretMetadata, assertReleaseIsolation,
  assertObservedResources, validateSchemaPreflight, hashArtifactEntries, createReleaseManifest, ReleaseTargetError,
  type ReleaseEnvironment, type ReleaseConfigInput, type MigrationEvidence, type ValidatedReleaseConfig, type ObservedReleaseResources
} from '../scripts/release-target.js';

const marker = 'PRIVATE_RELEASE_TEST_SECRET_MARKER', digest = (value: string) => createHash('sha256').update(value).digest('hex');
const productionUrl = 'postgresql://sune_runtime:' + marker + '@ep-release-production.neon.tech/sune_production?sslmode=verify-full';
let manifest: MigrationEvidence[];
before(async () => { manifest = await migrationManifest(); });
function input(environment: ReleaseEnvironment = 'production'): ReleaseConfigInput {
  const target = releaseTarget(environment);
  return { target, resources: { accountId: digest('account').slice(0,32), hyperdriveId: digest(environment + '-hyperdrive').slice(0,32),
      oauthKvId: digest(environment + '-oauth').slice(0,32), serviceBindingWorker: target.worker },
    runtimeDatabaseUrl: environment === 'production' ? productionUrl : 'postgresql://sune_runtime_staging:' + marker + '@ep-release-staging.neon.tech/sune_staging?sslmode=require',
    secretMetadata: releaseSecretMetadata({ CURSOR_SIGNING_KEY: Buffer.alloc(32, environment === 'production' ? 1 : 3).toString('base64'),
      OIDC_FLOW_KEY: Buffer.alloc(32, environment === 'production' ? 2 : 4).toString('base64'), DISCORD_CLIENT_SECRET: marker }),
    discordClientId: '1558007339959848970' };
}
function refused(run: () => unknown, code?: string) {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof ReleaseTargetError); if (code) assert.equal(error.code, code);
    assert.match(error.message, /^RELEASE_[A-Z_]+$/); assert.ok(!String(error).includes(marker)); assert.ok(!JSON.stringify(error).includes(marker));
    assert.ok(!String(error).includes('postgresql://')); return true;
  });
}
function inventory(environment: ReleaseEnvironment, count: number): Inventory {
  return { database: releaseTarget(environment).database, postgresVersion: '18.4', canCreatePublic: false, publicRoutines: 0, publicTypes: 0,
    relations: count ? [...['schema_migrations', ...manifest.slice(0,count).flatMap(item => item.tables)].map(name => ({ schema: 'public', name, kind: 'r' })),
      { schema: 'public', name: 'console_entries_sequence_seq', kind: 'S' }] : [] };
}
const applied = (count: number) => manifest.slice(0,count).map(({name,checksum}) => ({name,checksum}));
function observed(config: ValidatedReleaseConfig): ObservedReleaseResources {
  return { accountId: config.resources.accountId, worker: config.target.worker, pagesProject: config.target.pagesProject,
    pagesSubdomain: new URL(config.target.origin).hostname, serviceBindingWorker: config.target.worker, oauthKvId: config.resources.oauthKvId,
    hyperdrive: { id: config.resources.hyperdriveId, name: config.target.hyperdriveName, database: config.target.database,
      user: config.target.runtimeRole, host: config.databaseHost, cachingDisabled: true, tlsMode: 'verify-full' } };
}
test('Environment is explicit, fixed targets are distinct, and no missing/preview/default fallback is accepted', () => {
  assert.equal(releaseTarget('production').worker, 'sune-api'); assert.equal(releaseTarget('staging').worker, 'sune-api-staging');
  assert.equal(releaseTarget('staging').operationsWorker, 'sune-operations-staging');
  for (const value of [undefined, null, '', 'preview', 'dev', 'Production', {}]) refused(() => releaseTarget(value), 'RELEASE_ENVIRONMENT_REQUIRED');
  assert.equal(Object.isFrozen(RELEASE_TARGETS.production), true); assert.equal(Object.isFrozen(RELEASE_TARGETS.staging), true);
  refused(() => validateTarget({ ...releaseTarget('staging'), worker: 'sune-api' }), 'RELEASE_TARGET_MISMATCH');
});
test('Every supplied target field must exactly match the selected environment, including official HTTPS origin', () => {
  for (const [field,value] of [['origin','http://sune-web-staging.pages.dev'], ['origin','https://preview.sune-web-staging.pages.dev'],
    ['origin','https://sune-web-staging.pages.dev/'], ['origin','https://sune-web.pages.dev'], ['database','sune_production'],
    ['runtimeRole','sune_runtime'], ['pagesProject','sune-web'], ['operationsWorker','sune-operations'], ['hyperdriveName','sune-production']]) {
    refused(() => validateTarget({ ...releaseTarget('staging'), [field!]: value }), 'RELEASE_TARGET_MISMATCH');
  }
  refused(() => validateTarget({ ...releaseTarget('staging'), privateSecret: marker }), 'RELEASE_CONFIG_INVALID');
});
test('Config requires actual explicit resource IDs, correct private service binding and exact known secret metadata fields', () => {
  const value = validateReleaseConfig(input());
  assert.equal(value.target.environment, 'production'); assert.equal(value.databaseHost, 'ep-release-production.neon.tech');
  assert.equal(Object.hasOwn(value, 'runtimeDatabaseUrl'), false); assert.ok(!JSON.stringify(value).includes(marker));
  refused(() => validateReleaseConfig({ ...input(), resources: { ...input().resources, hyperdriveId: undefined } }), 'RELEASE_RESOURCE_INVALID');
  refused(() => validateReleaseConfig({ ...input(), resources: { ...input().resources, oauthKvId: '0'.repeat(32) } }), 'RELEASE_RESOURCE_INVALID');
  refused(() => validateReleaseConfig({ ...input('staging'), resources: input().resources }), 'RELEASE_BINDING_MISMATCH');
  refused(() => validateReleaseConfig({ ...input(), DISCORD_CLIENT_SECRET: marker }), 'RELEASE_CONFIG_INVALID');
  refused(() => validateReleaseConfig({ ...input(), secretMetadata: { ...input().secretMetadata, OTHER_SECRET: { value: marker } } }), 'RELEASE_CONFIG_INVALID');
});
test('Private Neon URL parsing rejects wrong DB/role, poolers, downgrade, foreign hosts and malformed encoding without leaking URL', () => {
  for (const url of [productionUrl.replace('/sune_production','/sune_staging'), productionUrl.replace('sune_runtime:','sune_runtime_staging:')]) {
    refused(() => validateReleaseConfig({ ...input(), runtimeDatabaseUrl: url }), 'RELEASE_DATABASE_TARGET_MISMATCH');
  }
  for (const url of [productionUrl.replace('ep-release-production.', 'ep-release-production-pooler.'), productionUrl.replace('verify-full','disable'),
    productionUrl.replace('.neon.tech','.example.com'), productionUrl + '&sslmode=require', productionUrl.replace('sune_runtime:', '%zz:'),
    'not-a-url-' + marker, productionUrl + '#' + marker]) {
    refused(() => validateReleaseConfig({ ...input(), runtimeDatabaseUrl: url }), 'RELEASE_DATABASE_INVALID');
  }
});
test('Signing metadata derives canonical random-size keys, rejects reused purposes and never returns raw private values', () => {
  const value = input().secretMetadata; assert.notEqual(value.CURSOR_SIGNING_KEY.sha256, value.OIDC_FLOW_KEY.sha256);
  refused(() => releaseSecretMetadata({ CURSOR_SIGNING_KEY: marker, OIDC_FLOW_KEY: marker, DISCORD_CLIENT_SECRET: marker }), 'RELEASE_SECRET_INVALID');
  refused(() => releaseSecretMetadata({ CURSOR_SIGNING_KEY: Buffer.alloc(32).toString('base64'), OIDC_FLOW_KEY: Buffer.alloc(32).toString('base64'), DISCORD_CLIENT_SECRET: ' ' }), 'RELEASE_SECRET_INVALID');
  refused(() => validateReleaseConfig({ ...input(), secretMetadata: { ...value, OIDC_FLOW_KEY: value.CURSOR_SIGNING_KEY } }), 'RELEASE_SIGNING_KEY_REUSED');
  refused(() => validateReleaseConfig({ ...input(), secretMetadata: { ...value, CURSOR_SIGNING_KEY: { present: true, sha256: marker } } }), 'RELEASE_SECRET_INVALID');
});
test('Isolation allows one Cloudflare account but refuses shared DB role/resource/target binding or any cross-purpose signing key', () => {
  const prod = validateReleaseConfig(input()), stage = validateReleaseConfig(input('staging'));
  assert.equal(prod.resources.accountId, stage.resources.accountId); assertReleaseIsolation(prod, stage);
  refused(() => assertReleaseIsolation(prod, prod), 'RELEASE_DISTINCT_ENVIRONMENTS_REQUIRED');
  for (const field of ['hyperdriveId','oauthKvId','serviceBindingWorker'] as const) {
    refused(() => assertReleaseIsolation(prod, { ...stage, resources: { ...stage.resources, [field]: prod.resources[field] } }), 'RELEASE_ENVIRONMENTS_SHARED');
  }
  for (const field of ['database','runtimeRole','origin','worker','pagesProject','operationsWorker','hyperdriveName'] as const) {
    refused(() => assertReleaseIsolation(prod, { ...stage, target: { ...stage.target, [field]: prod.target[field] } }), 'RELEASE_ENVIRONMENTS_SHARED');
  }
  refused(() => assertReleaseIsolation(prod, { ...stage, secretMetadata: { ...stage.secretMetadata, OIDC_FLOW_KEY: prod.secretMetadata.CURSOR_SIGNING_KEY } }), 'RELEASE_SIGNING_KEY_REUSED');
});
test('Read-only observed resources must match actual IDs, Hyperdrive DB/role/host and TLS/query-caching requirements', () => {
  const config = validateReleaseConfig(input('staging')), current = observed(config);
  assertObservedResources(config, current);
  for (const change of [{ serviceBindingWorker: 'sune-api' }, { pagesSubdomain: 'hash.sune-web-staging.pages.dev' }, { accountId: digest('other').slice(0,32) },
    { oauthKvId: input().resources.oauthKvId }, { hyperdrive: { ...current.hyperdrive, database: 'sune_production' } },
    { hyperdrive: { ...current.hyperdrive, user: 'sune_runtime' } }, { hyperdrive: { ...current.hyperdrive, host: 'ep-other.neon.tech' } },
    { hyperdrive: { ...current.hyperdrive, cachingDisabled: false } }, { hyperdrive: { ...current.hyperdrive, tlsMode: 'require' } }]) {
    refused(() => assertObservedResources(config, { ...current, ...change }), 'RELEASE_OBSERVED_RESOURCE_MISMATCH');
  }
});
test('Schema preflight recognizes the actual four-migration deployed prefix and full candidate with repository checksums', () => {
  const prod = validateSchemaPreflight(releaseTarget('production'), inventory('production',4), applied(4), manifest, { expectedMigrationCount: 4 });
  assert.equal(prod.migrationCount,4); assert.equal(prod.tableCount,23); assert.deepEqual(prod.pending, manifest.slice(4).map(item => item.name));
  const stage = validateSchemaPreflight(releaseTarget('staging'), inventory('staging',manifest.length), applied(manifest.length), manifest, { expectedMigrationCount: manifest.length });
  assert.equal(stage.tableCount,1+manifest.flatMap(item => item.tables).length); assert.equal(stage.migrationCount,manifest.length); assert.equal(stage.pending.length,0);
});
test('Schema preflight refuses unknown checksums/order/count, wrong DB, unrelated relation/schema and unsupported PG metadata', () => {
  const target = releaseTarget('production'), current = inventory('production',4);
  refused(() => validateSchemaPreflight(target, { ...current, database: 'sune_staging' }, applied(4), manifest), 'RELEASE_DATABASE_TARGET_MISMATCH');
  refused(() => validateSchemaPreflight(target, current, applied(4).map((item,index) => index ? item : { ...item, checksum: '0'.repeat(64) }), manifest), 'RELEASE_MIGRATION_HISTORY_MISMATCH');
  refused(() => validateSchemaPreflight(target, current, [...applied(4)].reverse(), manifest), 'RELEASE_MIGRATION_HISTORY_MISMATCH');
  refused(() => validateSchemaPreflight(target, current, applied(4), manifest, { expectedMigrationCount: manifest.length }), 'RELEASE_MIGRATION_COUNT_MISMATCH');
  refused(() => validateSchemaPreflight(target, { ...current, publicRoutines: 1 }, applied(4), manifest), 'RELEASE_SCHEMA_UNSUPPORTED');
  refused(() => validateSchemaPreflight(target, { ...current, relations: [...current.relations, { schema: 'neon_auth', name: 'users', kind: 'r' }] }, applied(4), manifest), 'RELEASE_SCHEMA_UNSUPPORTED');
  refused(() => validateSchemaPreflight(target, { ...current, relations: current.relations.slice(1) }, applied(4), manifest), 'RELEASE_SCHEMA_UNSUPPORTED');
  refused(() => validateSchemaPreflight(target, { ...current, postgresVersion: marker }, applied(4), manifest), 'RELEASE_POSTGRES_VERSION_INVALID');
});
test('An empty schema is permitted only explicitly for fresh staging and cannot mask missing history on a populated DB', () => {
  const stage = releaseTarget('staging');
  refused(() => validateSchemaPreflight(stage, inventory('staging',0), [], manifest), 'RELEASE_EMPTY_SCHEMA_REFUSED');
  assert.equal(validateSchemaPreflight(stage, inventory('staging',0), [], manifest, { allowEmpty: true }).migrationCount,0);
  refused(() => validateSchemaPreflight(releaseTarget('production'), inventory('production',0), [], manifest, { allowEmpty: true }), 'RELEASE_EMPTY_SCHEMA_REFUSED');
  refused(() => validateSchemaPreflight(stage, inventory('staging',4), [], manifest, { allowEmpty: true }), 'RELEASE_EMPTY_SCHEMA_REFUSED');
});
test('Artifact digest is deterministic under entry ordering, framed by path/length, and rejects path traversal/duplicates', () => {
  const a = [{ path: 'worker.js', bytes: 'candidate-api' }, { path: 'assets/client.js', bytes: Buffer.from([0,1,2]) }];
  assert.deepEqual(hashArtifactEntries(a), hashArtifactEntries([...a].reverse()));
  assert.equal(hashArtifactEntries([{ path: 'assets/music/Snow Globe.mp3', bytes: 'audio' }, { path: 'assets/tiếng-việt.txt', bytes: 'text' }]).files,2);
  assert.notEqual(hashArtifactEntries(a).sha256, hashArtifactEntries([{ path: 'worker.js', bytes: 'candidate-api-modified' }, a[1]!]).sha256);
  assert.notEqual(hashArtifactEntries([{ path: 'a', bytes: 'bc' }]).sha256, hashArtifactEntries([{ path: 'ab', bytes: 'c' }]).sha256);
  for (const path of ['/outside', '../outside', 'assets/../secret', 'D:/secret', 'assets\\secret', './secret', 'assets//secret']) {
    refused(() => hashArtifactEntries([{ path, bytes: marker }]), 'RELEASE_ARTIFACT_PATH_INVALID');
  }
  refused(() => hashArtifactEntries([a[0]!,a[0]!]), 'RELEASE_ARTIFACT_PATH_INVALID'); refused(() => hashArtifactEntries([]), 'RELEASE_ARTIFACT_INVALID');
});
test('Public release manifest whitelists target/artifact/schema/bindings and omits private URL, signing fingerprints and raw secret', () => {
  const config = validateReleaseConfig(input('staging')), schema = validateSchemaPreflight(config.target, inventory('staging',4), applied(4), manifest);
  const artifact = hashArtifactEntries([{ path: 'artifact.js', bytes: 'safe-release-bytes' }]), commit = digest('commit').slice(0,40);
  const value = createReleaseManifest({ ...config, resources: { ...config.resources, privateIgnored: marker } } as ValidatedReleaseConfig,
    { commit, artifacts: { api: artifact, pages: artifact, connector: artifact }, schema, manifest, createdAt: '2026-10-16T00:00:00.000Z' });
  assert.equal(value.format,'sune-release/1'); assert.equal(value.schema.requiredMigrationCount,manifest.length); assert.equal(value.schema.existingMigrationCount,4);
  assert.equal(value.scheduler.enabled,false); assert.equal(value.scheduler.apply,false); assert.equal(value.compatibilityEvidence,'pending');
  const text = JSON.stringify(value);
  for (const forbidden of [marker,'postgresql://', config.databaseHost, config.secretMetadata.CURSOR_SIGNING_KEY.sha256, config.secretMetadata.OIDC_FLOW_KEY.sha256]) assert.equal(text.includes(forbidden),false);
});
test('Manifest rejects wrong commit/schema, extra artifact secret fields and unsafe scheduler without echoing input', () => {
  const config = validateReleaseConfig(input()), schema = validateSchemaPreflight(config.target, inventory('production',4), applied(4), manifest);
  const artifact = hashArtifactEntries([{ path: 'worker.js', bytes: 'candidate' }]);
  const valid = { commit: digest('commit').slice(0,40), artifacts: { api: artifact, pages: artifact, connector: artifact }, schema, manifest };
  refused(() => createReleaseManifest(config,{ ...valid,commit: marker }), 'RELEASE_COMMIT_INVALID');
  refused(() => createReleaseManifest(config,{ ...valid,schema: { ...schema,database: 'sune_staging' } }), 'RELEASE_SCHEMA_UNSUPPORTED');
  refused(() => createReleaseManifest(config,{ ...valid,artifacts: { ...valid.artifacts, api: { ...artifact, privateSecret: marker } as typeof artifact } }), 'RELEASE_CONFIG_INVALID');
  refused(() => createReleaseManifest(config,{ ...valid,scheduler: { enabled: false, apply: true } }), 'RELEASE_SCHEDULER_INVALID');
  refused(() => createReleaseManifest(config,{ ...valid,createdAt: '2026-02-31T00:00:00.000Z' }), 'RELEASE_TIMESTAMP_INVALID');
});
