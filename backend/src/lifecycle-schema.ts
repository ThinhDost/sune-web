import { object, uuid, text } from './schema.js';
const date={type:'string',format:'date-time'}, nullableDate={type:['string','null'],format:'date-time'};
export const connectionParams=object({workspaceId:uuid,connectionId:uuid});
export const checkParams=object({workspaceId:uuid,connectionId:uuid,checkId:uuid});
export const connectionBody={oneOf:[
  object({hostType:{enum:['panel','vps','rcon']},mode:{const:'connector'}}),
  object({hostType:{enum:['panel','vps','rcon']},mode:{const:'existing_mcp'},endpoint:{type:'string',maxLength:2048},credentialRef:uuid})
]};
export const bindingBody=object({endpoint:{type:'string',maxLength:2048},credentialRef:uuid});
export const connectionSchema=object({id:uuid,workspaceId:uuid,hostType:{enum:['panel','vps','rcon']},mode:{enum:['connector','existing_mcp']},
  endpoint:{type:['string','null']},state:{enum:['draft','checking','ready','unreachable','revoked']},revision:{type:'integer'},bindingVersion:{type:'integer'},
  capabilities:{type:'array',items:text},source:{enum:['adapter','fixture']},createdAt:date,updatedAt:date});
export const checkSchema=object({id:uuid,workspaceId:uuid,connectionId:uuid,bindingVersion:{type:'integer'},revision:{type:'integer'},
  state:{enum:['checking','succeeded','failed','cancelled']},externalServerId:{type:['string','null']},capabilities:{type:'array',items:text},
  source:{enum:['adapter','fixture']},errorCode:{type:['string','null']},startedAt:date,finishedAt:nullableDate,validUntil:nullableDate});
export const serverCreateBody=object({name:{type:'string',minLength:1,maxLength:48},connectionId:uuid,checkId:uuid});
export const serverRenameBody=object({name:{type:'string',minLength:1,maxLength:48}});
export const instanceCreateBody=object({serverId:uuid});
export const instanceStateBody=object({state:{enum:['ready','suspended','revoked']}});
