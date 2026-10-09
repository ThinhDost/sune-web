import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { ApiError, hash } from './security.js';
import { transaction } from './db.js';
import { workspaceDTO } from './reads.js';
export function normalizeName(name: string) {
  const value = name.trim().normalize('NFC');
  if (!value || [...value].length>80 || /[\u0000-\u001f\u007f]/.test(value)) throw new ApiError(400,'INVALID_NAME','Use a workspace name with 1 to 80 characters'); return value;
}
export async function createWorkspace(pool: pg.Pool, userId: string, name: string, key: string, requestId: string) {
  if (!/^[\x21-\x7e]{16,128}$/.test(key)) throw new ApiError(400,'INVALID_IDEMPOTENCY_KEY','Use an opaque key with 16 to 128 ASCII characters');
  const path = '/api/v1/workspaces', normalized = normalizeName(name), bodyHash = hash(JSON.stringify({name:normalized}));
  return transaction(pool,async client => {
    // Serialize creation for this principal using a row lock supported by pooled PostgreSQL.
    // NO KEY UPDATE does not block foreign-key KEY SHARE locks on the user.
    const principal = await client.query('SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE',[userId]);
    if (!principal.rows[0]) throw new ApiError(401,'AUTH_REQUIRED','Sign in to continue');
    const prior = await client.query("SELECT * FROM idempotency_records WHERE principal_id=$1 AND method='POST' AND path=$2 AND key=$3 AND expires_at>now()",[userId,path,key]);
    if (prior.rows[0]) {
      if (prior.rows[0].body_hash!==bodyHash) throw new ApiError(409,'IDEMPOTENCY_CONFLICT','This key was used for a different request');
      const current = await client.query('SELECT w.* FROM workspaces w JOIN memberships m ON m.workspace_id=w.id WHERE w.id=$1 AND m.user_id=$2',[prior.rows[0].resource_id,userId]);
      if (!current.rows[0]) throw new ApiError(404,'NOT_FOUND','Resource not found'); return workspaceDTO(current.rows[0]);
    }
    await client.query("DELETE FROM idempotency_records WHERE principal_id=$1 AND method='POST' AND path=$2 AND key=$3 AND expires_at<=now()",[userId,path,key]);
    const id = randomUUID(); const created = await client.query('INSERT INTO workspaces(id,name) VALUES($1,$2) RETURNING *',[id,normalized]);
    await client.query("INSERT INTO memberships(workspace_id,user_id,role) VALUES($1,$2,'owner')",[id,userId]);
    await client.query("INSERT INTO workspace_entitlements(workspace_id,instance_limit,plan_version,status) VALUES($1,1,'private-beta-v1','active')",[id]);
    await client.query("INSERT INTO idempotency_records(principal_id,method,path,key,body_hash,resource_id) VALUES($1,'POST',$2,$3,$4,$5)",[userId,path,key,bodyHash,id]);
    await client.query('INSERT INTO audit_events(workspace_id,id,actor_id,action,request_id) VALUES($1,$2,$3,$4,$5)',[id,randomUUID(),userId,'workspace.created',requestId]);
    return workspaceDTO(created.rows[0]!);
  });
}
export async function renameWorkspace(pool: pg.Pool, workspaceId: string, userId: string, name: string, revision: number, requestId: string) {
  const normalized = normalizeName(name);
  return transaction(pool,async client => {
    const member = await client.query("SELECT role FROM memberships WHERE workspace_id=$1 AND user_id=$2 FOR SHARE",[workspaceId,userId]);
    if (!member.rows[0]) throw new ApiError(404,'NOT_FOUND','Resource not found');
    if (!['owner','admin'].includes(member.rows[0].role)) throw new ApiError(403,'ROLE_REQUIRED','An administrator must make this change');
    const updated = await client.query('UPDATE workspaces SET name=$1,revision=revision+1 WHERE id=$2 AND revision=$3 RETURNING *',[normalized,workspaceId,revision]);
    if (!updated.rows[0]) throw new ApiError(412,'REVISION_CONFLICT','The workspace changed; refresh before saving');
    await client.query('INSERT INTO audit_events(workspace_id,id,actor_id,action,request_id) VALUES($1,$2,$3,$4,$5)',[workspaceId,randomUUID(),userId,'workspace.renamed',requestId]);
    return workspaceDTO(updated.rows[0]);
  });
}
