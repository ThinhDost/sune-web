import { createHash } from 'node:crypto';
import type { Inventory } from './neon-setup.js';
import { parseNeonInput } from './neon-setup.js';

export type ReleaseEnvironment = 'production' | 'staging';
export type ReleaseTarget = Readonly<{
  environment: ReleaseEnvironment; worker: string; pagesProject: string; origin: string;
  database: string; runtimeRole: string; operationsWorker: string; hyperdriveName: string;
}>;
export const RELEASE_TARGETS = {
  production: Object.freeze({ environment: 'production', worker: 'sune-api', pagesProject: 'sune-web', origin: 'https://sune-web.pages.dev',
    database: 'sune_production', runtimeRole: 'sune_runtime', operationsWorker: 'sune-operations', hyperdriveName: 'sune-production' }),
  staging: Object.freeze({ environment: 'staging', worker: 'sune-api-staging', pagesProject: 'sune-web-staging', origin: 'https://sune-web-staging.pages.dev',
    database: 'sune_staging', runtimeRole: 'sune_runtime_staging', operationsWorker: 'sune-operations-staging', hyperdriveName: 'sune-staging' })
} as const satisfies Record<ReleaseEnvironment, ReleaseTarget>;
export class ReleaseTargetError extends Error {
  constructor(readonly code: string) { super(code); }
}
const refuse = (code: string): never => { throw new ReleaseTargetError(code); };
const sha256 = /^[a-f0-9]{64}$/, cloudId = /^[a-f0-9]{32}$/i, commitId = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const targetFields = ['environment','worker','pagesProject','origin','database','runtimeRole','operationsWorker','hyperdriveName'] as const;
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return refuse('RELEASE_CONFIG_INVALID');
  return value as Record<string, unknown>;
}
function exactKeys(value: Record<string, unknown>, names: readonly string[]) {
  if (Object.keys(value).some(key => !names.includes(key))) refuse('RELEASE_CONFIG_INVALID');
}
function cloudResource(value: unknown) {
  if (typeof value !== 'string' || !cloudId.test(value) || /^0{32}$/.test(value)) return refuse('RELEASE_RESOURCE_INVALID');
  return value.toLowerCase();
}
export function releaseTarget(environment: unknown): ReleaseTarget {
  if (environment !== 'production' && environment !== 'staging') return refuse('RELEASE_ENVIRONMENT_REQUIRED');
  return RELEASE_TARGETS[environment];
}
export function validateTarget(value: unknown): ReleaseTarget {
  const input = record(value); exactKeys(input, targetFields);
  const expected = releaseTarget(input.environment);
  for (const name of targetFields) if (input[name] !== expected[name]) refuse('RELEASE_TARGET_MISMATCH');
  return expected;
}
export type ReleaseResources = Readonly<{ accountId: string; hyperdriveId: string; oauthKvId: string; serviceBindingWorker: string }>;
export type SigningKeyMetadata = Readonly<{ present: true; sha256: string }>;
export type SecretMetadata = Readonly<{
  CURSOR_SIGNING_KEY: SigningKeyMetadata; OIDC_FLOW_KEY: SigningKeyMetadata; DISCORD_CLIENT_SECRET: Readonly<{ present: true }>;
}>;
// This helper accepts private values only to derive metadata; neither returned
// metadata nor a thrown error contains the private values. Metadata stays private.
export function releaseSecretMetadata(values: Record<string, string | undefined>): SecretMetadata {
  exactKeys(record(values), ['CURSOR_SIGNING_KEY','OIDC_FLOW_KEY','DISCORD_CLIENT_SECRET']);
  const key = (name: string): SigningKeyMetadata => {
    const value = values[name];
    if (!value || value.length > 128) return refuse('RELEASE_SECRET_INVALID');
    const bytes = Buffer.from(value, 'base64');
    if (bytes.length !== 32 || bytes.toString('base64') !== value) return refuse('RELEASE_SECRET_INVALID');
    return { present: true, sha256: createHash('sha256').update(bytes).digest('hex') };
  };
  const secret = values.DISCORD_CLIENT_SECRET;
  if (!secret || !secret.trim() || secret.length > 8192) return refuse('RELEASE_SECRET_INVALID');
  return { CURSOR_SIGNING_KEY: key('CURSOR_SIGNING_KEY'), OIDC_FLOW_KEY: key('OIDC_FLOW_KEY'), DISCORD_CLIENT_SECRET: { present: true } };
}
export type ReleaseConfigInput = {
  target: ReleaseTarget; resources: ReleaseResources; runtimeDatabaseUrl: string; secretMetadata: SecretMetadata; discordClientId: string;
};
export type ValidatedReleaseConfig = Readonly<{
  target: ReleaseTarget; resources: ReleaseResources; secretMetadata: SecretMetadata; databaseHost: string; discordClientId: string;
}>;
export function validateReleaseConfig(value: unknown): ValidatedReleaseConfig {
  const input = record(value); exactKeys(input, ['target','resources','runtimeDatabaseUrl','secretMetadata','discordClientId']);
  const target = validateTarget(input.target), rawResources = record(input.resources);
  exactKeys(rawResources, ['accountId','hyperdriveId','oauthKvId','serviceBindingWorker']);
  if (rawResources.serviceBindingWorker !== target.worker) return refuse('RELEASE_BINDING_MISMATCH');
  const resources: ReleaseResources = { accountId: cloudResource(rawResources.accountId), hyperdriveId: cloudResource(rawResources.hyperdriveId),
    oauthKvId: cloudResource(rawResources.oauthKvId), serviceBindingWorker: target.worker };
  const rawSecrets = record(input.secretMetadata);
  exactKeys(rawSecrets, ['CURSOR_SIGNING_KEY','OIDC_FLOW_KEY','DISCORD_CLIENT_SECRET']);
  function keyMetadata(name: string): SigningKeyMetadata {
    const metadata = record(rawSecrets[name]); exactKeys(metadata, ['present','sha256']);
    if (metadata.present !== true || typeof metadata.sha256 !== 'string' || !sha256.test(metadata.sha256)) return refuse('RELEASE_SECRET_INVALID');
    return { present: true, sha256: metadata.sha256 };
  }
  const discord = record(rawSecrets.DISCORD_CLIENT_SECRET); exactKeys(discord, ['present']);
  if (discord.present !== true) return refuse('RELEASE_SECRET_INVALID');
  const secretMetadata: SecretMetadata = { CURSOR_SIGNING_KEY: keyMetadata('CURSOR_SIGNING_KEY'), OIDC_FLOW_KEY: keyMetadata('OIDC_FLOW_KEY'), DISCORD_CLIENT_SECRET: { present: true } };
  if (secretMetadata.CURSOR_SIGNING_KEY.sha256 === secretMetadata.OIDC_FLOW_KEY.sha256) return refuse('RELEASE_SIGNING_KEY_REUSED');
  let databaseUrl: URL;
  try {
    if (typeof input.runtimeDatabaseUrl !== 'string') return refuse('RELEASE_DATABASE_INVALID');
    databaseUrl = new URL(parseNeonInput(input.runtimeDatabaseUrl).connectionString);
    if (decodeURIComponent(databaseUrl.pathname.slice(1)) !== target.database || decodeURIComponent(databaseUrl.username) !== target.runtimeRole) return refuse('RELEASE_DATABASE_TARGET_MISMATCH');
  } catch (error) {
    if (error instanceof ReleaseTargetError) throw error;
    return refuse('RELEASE_DATABASE_INVALID');
  }
  const discordClientId = input.discordClientId;
  if (typeof discordClientId !== 'string' || !/^[1-9][0-9]{16,19}$/.test(discordClientId) || BigInt(discordClientId) > 18446744073709551615n) return refuse('RELEASE_DISCORD_CLIENT_INVALID');
  // Deliberately do not return the database URL or any raw secret.
  return { target, resources, secretMetadata, databaseHost: databaseUrl.hostname, discordClientId };
}
export function assertReleaseIsolation(left: ValidatedReleaseConfig, right: ValidatedReleaseConfig) {
  if (left.target.environment === right.target.environment) refuse('RELEASE_DISTINCT_ENVIRONMENTS_REQUIRED');
  for (const field of ['worker','pagesProject','origin','database','runtimeRole','operationsWorker','hyperdriveName'] as const) {
    if (left.target[field] === right.target[field]) refuse('RELEASE_ENVIRONMENTS_SHARED');
  }
  for (const field of ['hyperdriveId','oauthKvId','serviceBindingWorker'] as const) {
    if (left.resources[field] === right.resources[field]) refuse('RELEASE_ENVIRONMENTS_SHARED');
  }
  const keys = [left.secretMetadata.CURSOR_SIGNING_KEY.sha256, left.secretMetadata.OIDC_FLOW_KEY.sha256];
  if ([right.secretMetadata.CURSOR_SIGNING_KEY.sha256,right.secretMetadata.OIDC_FLOW_KEY.sha256].some(key => keys.includes(key))) refuse('RELEASE_SIGNING_KEY_REUSED');
}
export type ObservedReleaseResources = {
  accountId: string; worker: string; pagesProject: string; pagesSubdomain: string; serviceBindingWorker: string; oauthKvId: string;
  hyperdrive: { id: string; name: string; database: string; user: string; host: string; cachingDisabled: boolean; tlsMode: string };
};
// Evidence must come from read-only Cloudflare API queries. Passing configuration
// alone proves internal consistency, never resource existence/availability.
export function assertObservedResources(config: ValidatedReleaseConfig, observed: ObservedReleaseResources) {
  if (cloudResource(observed.accountId) !== config.resources.accountId || observed.worker !== config.target.worker ||
      observed.pagesProject !== config.target.pagesProject || observed.pagesSubdomain !== new URL(config.target.origin).hostname ||
      observed.serviceBindingWorker !== config.target.worker || cloudResource(observed.oauthKvId) !== config.resources.oauthKvId ||
      cloudResource(observed.hyperdrive.id) !== config.resources.hyperdriveId || observed.hyperdrive.name !== config.target.hyperdriveName ||
      observed.hyperdrive.database !== config.target.database || observed.hyperdrive.user !== config.target.runtimeRole ||
      observed.hyperdrive.host !== config.databaseHost || observed.hyperdrive.cachingDisabled !== true || observed.hyperdrive.tlsMode !== 'verify-full') {
    refuse('RELEASE_OBSERVED_RESOURCE_MISMATCH');
  }
}
export type MigrationEvidence = { name: string; checksum: string; tables: string[] };
export type AppliedMigration = { name: string; checksum: string };
export type SchemaPreflight = Readonly<{
  environment: ReleaseEnvironment; database: string; migrationCount: number; tableCount: number; postgresMajor: number; pending: string[];
}>;
function migrationEvidence(manifest: readonly MigrationEvidence[]) {
  if (!manifest.length) return refuse('RELEASE_MIGRATION_MANIFEST_INVALID');
  const names = new Set<string>(), tables = new Set<string>(['schema_migrations']);
  for (const item of manifest) {
    if (!/^\d{3}_[a-z_]+\.sql$/.test(item.name) || !sha256.test(item.checksum) || names.has(item.name) ||
        !Array.isArray(item.tables) || new Set(item.tables).size !== item.tables.length || item.tables.some(table => !/^[a-z][a-z_]*$/.test(table) || tables.has(table))) return refuse('RELEASE_MIGRATION_MANIFEST_INVALID');
    names.add(item.name); item.tables.forEach(table => tables.add(table));
  }
  if (manifest.some((item, index) => index > 0 && item.name <= manifest[index-1]!.name)) refuse('RELEASE_MIGRATION_MANIFEST_INVALID');
}
export function validateSchemaPreflight(target: ReleaseTarget, inventory: Inventory, applied: readonly AppliedMigration[], manifest: readonly MigrationEvidence[],
  options: { allowEmpty?: boolean; expectedMigrationCount?: number } = {}): SchemaPreflight {
  target = validateTarget(target); migrationEvidence(manifest);
  if (inventory.database !== target.database) return refuse('RELEASE_DATABASE_TARGET_MISMATCH');
  if (inventory.publicRoutines || inventory.publicTypes || inventory.relations.some(row => row.schema !== 'public')) return refuse('RELEASE_SCHEMA_UNSUPPORTED');
  if (applied.length > manifest.length || applied.some((item, index) => item.name !== manifest[index]?.name || item.checksum !== manifest[index]?.checksum)) return refuse('RELEASE_MIGRATION_HISTORY_MISMATCH');
  if (options.expectedMigrationCount !== undefined && (!Number.isSafeInteger(options.expectedMigrationCount) ||
      options.expectedMigrationCount < 0 || options.expectedMigrationCount > manifest.length || applied.length !== options.expectedMigrationCount)) return refuse('RELEASE_MIGRATION_COUNT_MISMATCH');
  if (!applied.length && (options.allowEmpty !== true || target.environment !== 'staging' || inventory.relations.length)) return refuse('RELEASE_EMPTY_SCHEMA_REFUSED');
  const tables = applied.length ? ['schema_migrations',...manifest.slice(0,applied.length).flatMap(item => item.tables)] : [];
  const relations = inventory.relations.filter(row => row.kind !== 'S'), sequences = inventory.relations.filter(row => row.kind === 'S');
  if (new Set(inventory.relations.map(row => row.schema + '.' + row.name)).size !== inventory.relations.length ||
      relations.length !== tables.length || relations.some(row => row.kind !== 'r' || !tables.includes(row.name)) ||
      (applied.length ? sequences.length !== 1 || sequences[0]?.name !== 'console_entries_sequence_seq' : sequences.length !== 0)) return refuse('RELEASE_SCHEMA_UNSUPPORTED');
  const postgresMajor = Number(/^([0-9]+)(?:\.|$)/.exec(inventory.postgresVersion)?.[1]);
  if (!Number.isSafeInteger(postgresMajor) || postgresMajor < 14) return refuse('RELEASE_POSTGRES_VERSION_INVALID');
  return { environment: target.environment, database: target.database, migrationCount: applied.length, tableCount: tables.length,
    postgresMajor, pending: manifest.slice(applied.length).map(item => item.name) };
}
export type ArtifactDigest = Readonly<{ sha256: string; files: number; bytes: number }>;
export function hashArtifactEntries(entries: readonly { path: string; bytes: Uint8Array | string }[]): ArtifactDigest {
  if (!entries.length) return refuse('RELEASE_ARTIFACT_INVALID');
  const hash = createHash('sha256'), seen = new Set<string>(); let bytes = 0;
  for (const entry of [...entries].sort((a,b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)) {
    if (typeof entry.path !== 'string' || entry.path.length > 512 || !entry.path.isWellFormed() || /[\u0000-\u001f\u007f\\:]/.test(entry.path) ||
        entry.path.split('/').some(part => !part || part === '.' || part === '..') || seen.has(entry.path)) return refuse('RELEASE_ARTIFACT_PATH_INVALID');
    if (typeof entry.bytes !== 'string' && !(entry.bytes instanceof Uint8Array)) return refuse('RELEASE_ARTIFACT_INVALID');
    seen.add(entry.path); const path = Buffer.from(entry.path), body = Buffer.from(entry.bytes);
    bytes += body.length; if (!Number.isSafeInteger(bytes)) return refuse('RELEASE_ARTIFACT_INVALID');
    hash.update(String(path.length)+':').update(path).update(String(body.length)+':').update(body);
  }
  return { sha256: hash.digest('hex'), files: entries.length, bytes };
}
export type ReleaseManifest = Readonly<{
  format: 'sune-release/1'; environment: ReleaseEnvironment; createdAt: string; commit: string;
  target: ReleaseTarget; bindings: ReleaseResources & { hyperdriveBinding: 'HYPERDRIVE'; oauthBinding: 'OAUTH_KV'; pagesServiceBinding: 'SUNE_API' };
  artifacts: { api: ArtifactDigest; pages: ArtifactDigest; connector: ArtifactDigest };
  schema: { existingMigrationCount: number; requiredMigrationCount: number; requiredTableCount: number; postgresMajor: number; migrations: AppliedMigration[] };
  scheduler: { worker: string; enabled: boolean; apply: boolean }; secretNames: string[]; compatibilityEvidence: 'pending';
}>;
export function createReleaseManifest(config: ValidatedReleaseConfig, input: {
  commit: string; artifacts: { api: ArtifactDigest; pages: ArtifactDigest; connector: ArtifactDigest }; schema: SchemaPreflight;
  manifest: readonly MigrationEvidence[]; scheduler?: { enabled: boolean; apply: boolean }; createdAt?: string;
}): ReleaseManifest {
  const target = validateTarget(config.target);
  const resources: ReleaseResources = { accountId: cloudResource(config.resources.accountId), hyperdriveId: cloudResource(config.resources.hyperdriveId),
    oauthKvId: cloudResource(config.resources.oauthKvId), serviceBindingWorker: config.resources.serviceBindingWorker };
  if (resources.serviceBindingWorker !== target.worker) return refuse('RELEASE_BINDING_MISMATCH');
  migrationEvidence(input.manifest);
  if (!commitId.test(input.commit)) return refuse('RELEASE_COMMIT_INVALID');
  if (input.schema.environment !== config.target.environment || input.schema.database !== config.target.database ||
      !Number.isSafeInteger(input.schema.migrationCount) || input.schema.migrationCount < 0 || input.schema.migrationCount > input.manifest.length) return refuse('RELEASE_SCHEMA_UNSUPPORTED');
  const artifacts = {} as ReleaseManifest['artifacts'];
  for (const name of ['api','pages','connector'] as const) {
    const item = record(input.artifacts[name]); exactKeys(item, ['sha256','files','bytes']);
    if (typeof item.sha256 !== 'string' || !sha256.test(item.sha256) || !Number.isSafeInteger(item.files) || (item.files as number) < 1 ||
        !Number.isSafeInteger(item.bytes) || (item.bytes as number) < 0) return refuse('RELEASE_ARTIFACT_INVALID');
    artifacts[name] = { sha256: item.sha256, files: item.files as number, bytes: item.bytes as number };
  }
  const scheduler = input.scheduler ?? { enabled: false, apply: false };
  if (typeof scheduler.enabled !== 'boolean' || typeof scheduler.apply !== 'boolean' || scheduler.apply && !scheduler.enabled) return refuse('RELEASE_SCHEDULER_INVALID');
  const createdAt = input.createdAt ?? new Date().toISOString();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(createdAt) || !Number.isFinite(Date.parse(createdAt)) || new Date(createdAt).toISOString() !== createdAt) return refuse('RELEASE_TIMESTAMP_INVALID');
  return { format: 'sune-release/1', environment: config.target.environment, createdAt, commit: input.commit,
    target: { ...target }, bindings: { ...resources, hyperdriveBinding: 'HYPERDRIVE', oauthBinding: 'OAUTH_KV', pagesServiceBinding: 'SUNE_API' },
    artifacts, schema: { existingMigrationCount: input.schema.migrationCount, requiredMigrationCount: input.manifest.length,
      requiredTableCount: 1+input.manifest.flatMap(item => item.tables).length, postgresMajor: input.schema.postgresMajor,
      migrations: input.manifest.map(({name,checksum}) => ({name,checksum})) },
    scheduler: { worker: config.target.operationsWorker, enabled: scheduler.enabled, apply: scheduler.apply },
    secretNames: ['CURSOR_SIGNING_KEY','OIDC_FLOW_KEY','DISCORD_CLIENT_SECRET'], compatibilityEvidence: 'pending' };
}
