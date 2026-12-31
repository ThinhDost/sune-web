import { acquireCapacity,CapacityError,type CapacityLease } from './capacity.js';
import { releaseCapacity } from './capacity-hooks.js';
import type pg from 'pg';
import { McpServer, createMcpHandler } from '@modelcontextprotocol/server';
import { CfWorkerJsonSchemaValidator } from '@modelcontextprotocol/server/validators/cf-worker';
import { z } from 'zod';
import type { Config } from './config.js';
import { agentAccess, type AgentProps } from './agent-access.js';
import { snapshot, consoleEntriesFromObservation } from './reads.js';
import { extractAllowedModsFromRules, normalizeStoredCapabilities } from './server-capabilities.js';
import { ApiError } from './security.js';
import { tools } from './registry.js';
import { proposeOperation,getOperation } from './operations.js';
import { writeTools,operationGroup,type WriteTool } from './operation-contract.js';
import { SUNE_MCP_INSTRUCTIONS,buildArchitectPrompt,buildShowrunnerPrompt } from './mcp-prompts.js';

export async function mcpGateway(request:Request,pool:pg.Pool,config:Config,instanceId:string,props:AgentProps,clientId:string,tokenScopes:string[]=['mcp:read']) {
  if(request.headers.has('origin') && request.headers.get('origin')!==config.origin) return Response.json({error:'Origin rejected'},{status:403});
  const current=await agentAccess(pool,config,instanceId,props,clientId);
  if(request.method==='POST' && !tokenScopes.includes('mcp:write')) {
    let input;try{input=await request.clone().json() as {method?:string;params?:{name?:string;arguments?:unknown}};}catch{/* SDK validates malformed JSON. */}
    if(input?.method==='tools/call' && writeTools.includes(input.params?.name as WriteTool) && current.capabilities.includes(input.params!.name!) && current.rules[operationGroup(input.params!.name as WriteTool,input.params?.arguments)]==='approval')return Response.json({error:'insufficient_scope'},
      {status:403,headers:{'cache-control':'no-store','WWW-Authenticate':`Bearer error="insufficient_scope", scope="mcp:read mcp:write", resource_metadata="${config.origin}/.well-known/oauth-protected-resource/mcp/${instanceId}"`}});
  }
  const handler=createMcpHandler(()=>{
    const server=new McpServer({name:'Sune',version:'0.4.0'},{jsonSchemaValidator:new CfWorkerJsonSchemaValidator(),instructions:SUNE_MCP_INSTRUCTIONS});
    server.registerPrompt('sune_architect',{
      title:'Sune Minecraft Architect',
      description:'Full parametric building guide, strict layering order, and verified few-shot JSON for stage_schematic.',
      argsSchema:z.object({
        request:z.string().max(300).optional(),
        mode:z.enum(['survival','showoff']).optional(),
        theme:z.enum(['sakura','nordic','blood_moon','classic']).optional()
      })
    },(args)=>({messages:[{role:'user' as const,content:{type:'text' as const,text:buildArchitectPrompt(args)}}]}));
    server.registerPrompt('sune_showrunner',{
      title:'Sune AI Live Showrunner',
      description:'Full time-coded event directing guide, safety guards, and verified few-shot JSON for stage_event_scene.',
      argsSchema:z.object({
        request:z.string().max(300).optional(),
        durationSec:z.string().max(8).optional()
      })
    },(args)=>({messages:[{role:'user' as const,content:{type:'text' as const,text:buildShowrunnerPrompt(args)}}]}));
    for(const tool of tools.filter(tool=>tool.readOnly || writeTools.includes(tool.name as WriteTool))) {
      const write=writeTools.includes(tool.name as WriteTool),operationRead=tool.name==='get_operation',capsRead=tool.name==='get_server_capabilities';
      const policyAllowed=tool.name==='run_command'?(current.rules.commands==='approval' || current.rules.moderate==='approval'):current.rules[tool.group]===(write?'approval':'allow');
      const roleAllowed=!write || (
        tool.name==='run_command'?current.grant_allowed_tiers.length>0:
        (tool.name==='stage_event_scene' || tool.name==='stage_schematic')?current.grant_allowed_tiers.includes('operator'):
        current.grant_allowed_tiers.includes('world')
      );
      const capabilityAvailable=(operationRead || capsRead)
        ? (current.capabilities.includes('get_server_status') || current.capabilities.includes(tool.name))
        : current.capabilities.includes(tool.name);
      if(!capabilityAvailable || !policyAllowed || !roleAllowed) continue;
      const description=tool.name==='run_command'
        ?'Propose a typed Minecraft command within the 3-tier safety allowlist (world: time/weather/difficulty/gamerule/save-all; moderation: kick/ban/pardon/whitelist; operator: gamemode/tp/give/summon/effect/enchant/xp/title/playsound/particle/setblock/fill<=4096/bossbar sune:*/safe tellraw). Dangerous commands (stop/op/deop/reload/execute) are always blocked. Requires mcp:write and human Hanko approval on Sune; supply a UUID requestId.'
        :tool.name==='stage_event_scene'
        ?'Propose a declarative time-coded Minecraft event SceneBlueprint (1..24 beats, 10..300s, max 12 summons) executed locally by the Host Connector with zero AI tokens after one human Hanko approval. Call get_server_capabilities first to discover installed mods and allowed mod namespaces.'
        :tool.name==='rollback_scene'
        ?'Propose an emergency stop and world restoration for an active or recent event sceneId (clears sune:* bossbars, removes tagged scene entities, restores mobGriefing and weather). Available to both Steward and Builder roles.'
        :tool.name==='stage_schematic'
        ?'Propose a compact parametric Minecraft SchematicBlueprint (size up to 96x64x96, max 250k volume, 1..96 architectural ops such as box, hollow_box, cylinder, dome, arch, pitched_roof, pagoda_roof, torii_gate, staircase, spiral_stairs, battlements, pillar_ring, lantern_line, carve with mirrorX/mirrorZ/repeatY). After one Hanko approval, Host Connector compiles real .litematic, .schem, and .nbt files directly into the server schematic folders.'
        :write?'Propose '+tool.name+' for this server. Requires mcp:write. Returns an operation awaiting human approval on Sune; does not execute immediately. Supply a UUID requestId and reuse it only when retrying this exact proposal.'
        :operationRead?'Read the state of your own operation. Unknown means it may have run; do not automatically propose it again.'
        :capsRead?'Read server loader (vanilla/paper/fabric/forge/neoforge), Minecraft version, installed mods/plugins, curated event props, and owner-approved mod namespaces.'
        :tool.name==='get_server_status'?'Read the latest Minecraft observation, including TPS, MSPT, software, plugins, freshness and unsupported metrics.'
        :tool.name==='get_online_players'?'Read the latest available player observation.'
        :'Read recent scrubbed server console logs (read-only diagnostics; not a console command interface).';
      server.registerTool(tool.name,{description,
        inputSchema:tool.name==='read_console_logs'?z.strictObject({limit:z.number().int().min(1).max(100)}):operationRead?z.strictObject({operationId:z.uuid()}):
          tool.name==='save_world'?z.strictObject({requestId:z.uuid()}):
          tool.name==='run_command'?z.strictObject({requestId:z.uuid(),command:z.string().min(1).max(250)}):
          tool.name==='stage_event_scene'?z.strictObject({
            requestId:z.uuid(),
            sceneId:z.uuid(),
            title:z.string().min(1).max(64),
            theme:z.enum(['festival','boss','mystery','rescue','custom']),
            durationSec:z.number().int().min(10).max(300),
            guardMobGriefing:z.boolean().optional(),
            restoreWeather:z.boolean().optional(),
            modNamespaces:z.array(z.string().min(1).max(32)).max(12).optional(),
            beats:z.array(z.strictObject({atSec:z.number().int().min(0).max(300),command:z.string().min(1).max(250),caption:z.string().min(1).max(80).optional()})).min(1).max(24)
          }):
          tool.name==='rollback_scene'?z.strictObject({requestId:z.uuid(),sceneId:z.uuid(),reason:z.string().min(1).max(120).optional()}):
          tool.name==='stage_schematic'?z.strictObject({
            requestId:z.uuid(),
            slug:z.string().min(2).max(48),
            title:z.string().min(1).max(64),
            description:z.string().max(160).optional(),
            theme:z.enum(['sakura','nordic','blood_moon','classic','custom']).optional(),
            size:z.tuple([z.number().int().min(3).max(96),z.number().int().min(3).max(64),z.number().int().min(3).max(96)]),
            palette:z.record(z.string(),z.string()),
            ops:z.array(z.record(z.string(),z.unknown())).min(1).max(96)
          }):
          tool.name==='send_message'?z.strictObject({requestId:z.uuid(),message:z.string().min(1).max(300),target:z.strictObject({kind:z.literal('broadcast')})}):z.strictObject({}),
        annotations:{readOnlyHint:tool.readOnly,destructiveHint:false,openWorldHint:false}},async(args)=>{
        let lease:CapacityLease|undefined;
        try {
          // Recheck grant/membership/binding/policy even after tools/list was cached by a client.
          const live=await agentAccess(pool,config,instanceId,props,clientId);
          const requiredGroup=write?operationGroup(tool.name as WriteTool,args):tool.group;
          const liveCapOk=(operationRead || capsRead)?(live.capabilities.includes('get_server_status') || live.capabilities.includes(tool.name)):live.capabilities.includes(tool.name);
          if(!operationRead && (!liveCapOk || live.rules[requiredGroup]!==(write?'approval':'allow'))) throw new ApiError(403,'POLICY_BLOCKED','This tool is no longer permitted');
          // Hold admission through the tool callback, including legacy SSE transport.
          lease=await acquireCapacity(pool,{kind:'mcp',workspaceId:live.workspace_id,instanceId});
          let value:unknown;
          if(write) {
            const input=args as unknown as Record<string,unknown>;
            const {requestId,...rest}=input;
            const payload=tool.name==='save_world'?{}:tool.name==='run_command'?{command:input.command}:tool.name==='send_message'?{message:input.message,target:input.target}:rest;
            value=await proposeOperation(pool,config,instanceId,props,clientId,tokenScopes,tool.name as WriteTool,payload,String(requestId));
          }else if(operationRead)value=await getOperation(pool,config,live.workspace_id,live.id,props.userId,(args as unknown as {operationId:string}).operationId,props.grantId);
          else if(capsRead) {
            const state=await snapshot(pool,config,live);
            const stored=state.serverCapabilities ?? normalizeStoredCapabilities(null,state.software,state.plugins);
            value={serverId:live.id,observedAt:state.observedAt,freshness:state.freshness.state,...stored,allowedModNamespaces:['minecraft',...extractAllowedModsFromRules(live.rules)]};
          }
          else if(tool.name==='get_server_status') value=await snapshot(pool,config,live);
          else if(tool.name==='get_online_players') {
            const state=await snapshot(pool,config,live),observation=(await pool.query('SELECT players FROM observations WHERE workspace_id=$1 AND server_id=$2',[live.workspace_id,live.id])).rows[0];
            value={serverId:live.id,items:state.freshness.state==='unavailable'?[]:observation?.players ?? [],observedAt:state.observedAt,freshness:state.freshness.state,availability:state.freshness.state==='unavailable'?'unavailable':'available'};
          } else {
            const limit=(args as unknown as {limit:number}).limit;
            const rows=(await pool.query('SELECT id,sequence,occurred_at,type,text FROM console_entries WHERE workspace_id=$1 AND server_id=$2 ORDER BY sequence DESC LIMIT $3',[live.workspace_id,live.id,limit])).rows.reverse();
            if(rows.length) {
              value={serverId:live.id,items:rows.map(row=>({id:row.id,sequence:row.sequence,occurredAt:row.occurred_at.toISOString(),type:row.type,text:row.text}))};
            } else {
              const observation=(await pool.query('SELECT payload,binding_version FROM observations WHERE workspace_id=$1 AND server_id=$2',[live.workspace_id,live.id])).rows[0];
              const liveLogs=observation?.binding_version===live.binding_version?consoleEntriesFromObservation(live.id,observation,limit):[];
              value={serverId:live.id,items:liveLogs.map(({id,sequence,occurredAt,type,text})=>({id,sequence,occurredAt,type,text}))};
            }
          }
          return {content:[{type:'text' as const,text:JSON.stringify(value)}]};
        }catch(error){return {isError:true,content:[{type:'text' as const,text:JSON.stringify({error:{code:error instanceof ApiError?error.code:'READ_FAILED',message:error instanceof ApiError?error.message:'The read could not be completed',...(error instanceof CapacityError?{retryable:true,retryAfterSeconds:error.retryAfter}:{})}})}]};}finally{await releaseCapacity(lease);}
      });
    }
    return server;
  },{legacy:'stateless',responseMode:'json',onerror:()=>{}});
  return handler.fetch(request);
}
