import { createHash } from 'node:crypto';

// Shared, dependency-free contract: Worker, Node API and host connector use it.
export type WriteTool='send_message'|'save_world';
export type WriteArguments={message:string;target:{kind:'broadcast'}}|Record<string,never>;
export type OperationJob={operationId:string;connectorId:string;connectionId:string;deploymentId:string;serverId:string;
  bindingVersion:number;policyRevision:number;tool:WriteTool;arguments:WriteArguments;payloadHash:string;expiresAt:string};
export const writeTools:WriteTool[]=['send_message','save_world'];
export const operationGroup=(tool:WriteTool)=>tool==='send_message'?'messages':'commands';
export const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function canonicalArguments(tool:WriteTool,input:unknown):WriteArguments {
  if(!input || typeof input!=='object' || Array.isArray(input))throw new Error('OPERATION_ARGUMENTS_INVALID');
  const args=input as Record<string,unknown>;
  if(tool==='save_world' && Object.keys(args).length===0)return {};
  if(tool!=='send_message' || Object.keys(args).sort().join(',')!=='message,target' || typeof args.message!=='string' ||
    [...args.message].length<1 || [...args.message].length>300 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(args.message) ||
    !args.target || typeof args.target!=='object' || Array.isArray(args.target) || Object.keys(args.target).join(',')!=='kind' ||
    (args.target as {kind:unknown}).kind!=='broadcast')throw new Error('OPERATION_ARGUMENTS_INVALID');
  return {message:args.message,target:{kind:'broadcast'}};
}
export function jobHash(job:Omit<OperationJob,'payloadHash'|'expiresAt'>) {
  return createHash('sha256').update(JSON.stringify([job.operationId,job.connectorId,job.connectionId,job.deploymentId,job.serverId,
    job.bindingVersion,job.policyRevision,job.tool,canonicalArguments(job.tool,job.arguments)])).digest('hex');
}
export function validateJob(value:unknown,identity:{connectorId:string;connectionId:string;deploymentId:string;bindingVersion:number}):OperationJob {
  if(!value || typeof value!=='object')throw new Error('OPERATION_JOB_INVALID');
  const job=value as OperationJob;
  if(![job.operationId,job.serverId,job.connectorId,job.connectionId,job.deploymentId].every(id=>typeof id==='string' && uuidPattern.test(id)) ||
    job.connectorId!==identity.connectorId || job.connectionId!==identity.connectionId || job.deploymentId!==identity.deploymentId || job.bindingVersion!==identity.bindingVersion ||
    !Number.isSafeInteger(job.policyRevision) || job.policyRevision<1 || !writeTools.includes(job.tool) ||
    typeof job.expiresAt!=='string' || !Number.isFinite(Date.parse(job.expiresAt)) || job.payloadHash!==jobHash(job))throw new Error('OPERATION_JOB_INVALID');
  canonicalArguments(job.tool,job.arguments);return job;
}
