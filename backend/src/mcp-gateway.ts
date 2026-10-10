import type pg from 'pg';
import { McpServer, createMcpHandler } from '@modelcontextprotocol/server';
import { CfWorkerJsonSchemaValidator } from '@modelcontextprotocol/server/validators/cf-worker';
import { z } from 'zod';
import type { Config } from './config.js';
import { agentAccess, type AgentProps } from './agent-access.js';
import { snapshot } from './reads.js';
import { ApiError } from './security.js';
import { tools } from './registry.js';

export async function mcpGateway(request:Request,pool:pg.Pool,config:Config,instanceId:string,props:AgentProps,clientId:string) {
  if(request.headers.has('origin') && request.headers.get('origin')!==config.origin) return Response.json({error:'Origin rejected'},{status:403});
  const current=await agentAccess(pool,config,instanceId,props,clientId);
  const handler=createMcpHandler(()=>{
    const server=new McpServer({name:'Sune',version:'0.3.0'},{jsonSchemaValidator:new CfWorkerJsonSchemaValidator()});
    for(const tool of tools.filter(tool=>tool.readOnly && tool.name!=='get_operation')) {
      if(!current.capabilities.includes(tool.name) || current.rules[tool.group]!=='allow') continue;
      server.registerTool(tool.name,{description:tool.name==='get_server_status'?'Read the latest Minecraft observation, including freshness and unsupported metrics.':tool.name==='get_online_players'?'Read the latest available player observation.':'Read stored console history; this is not a console command interface.',
        inputSchema:tool.name==='read_console_logs'?z.strictObject({limit:z.number().int().min(1).max(100)}):z.strictObject({}),
        annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false}},async(args)=>{
        try {
          // Recheck grant/membership/binding/policy even after tools/list was cached by a client.
          const live=await agentAccess(pool,config,instanceId,props,clientId);
          if(!live.capabilities.includes(tool.name) || live.rules[tool.group]!=='allow') throw new ApiError(403,'POLICY_BLOCKED','This tool is no longer permitted');
          let value:unknown;
          if(tool.name==='get_server_status') value=await snapshot(pool,config,live);
          else if(tool.name==='get_online_players') {
            const state=await snapshot(pool,config,live),observation=(await pool.query('SELECT players FROM observations WHERE workspace_id=$1 AND server_id=$2',[live.workspace_id,live.id])).rows[0];
            value={serverId:live.id,items:state.freshness.state==='unavailable'?[]:observation?.players ?? [],observedAt:state.observedAt,freshness:state.freshness.state,availability:state.freshness.state==='unavailable'?'unavailable':'available'};
          } else {
            const rows=(await pool.query('SELECT id,sequence,occurred_at,type,text FROM console_entries WHERE workspace_id=$1 AND server_id=$2 ORDER BY sequence DESC LIMIT $3',[live.workspace_id,live.id,(args as unknown as {limit:number}).limit])).rows.reverse();
            value={serverId:live.id,items:rows.map(row=>({id:row.id,sequence:row.sequence,occurredAt:row.occurred_at.toISOString(),type:row.type,text:row.text}))};
          }
          return {content:[{type:'text' as const,text:JSON.stringify(value)}]};
        }catch(error){return {isError:true,content:[{type:'text' as const,text:JSON.stringify({error:{code:error instanceof ApiError?error.code:'READ_FAILED',message:error instanceof ApiError?error.message:'The read could not be completed'}})}]};}
      });
    }
    return server;
  },{legacy:'stateless',responseMode:'json',onerror:()=>{}});
  return handler.fetch(request);
}
