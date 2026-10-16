import pg from 'pg';
import { OperationsError } from '../scripts/ops-schema.js';
import { readScheduleConfig,runScheduledOperations,operatorClientConfig,scheduleFailure,healthEvent,type OperationsScheduleEnv,type OperationsManifest } from './operations-schedule.js';
import packagedManifest from '../.local/operations/manifest.cjs';

type Env=OperationsScheduleEnv & {OPERATIONS_DATABASE_URL?:string};
type Controller={scheduledTime:number;cron:string};
const emit=(event:Record<string,unknown>)=>console.log(JSON.stringify(event));
export default {
  async scheduled(_controller:Controller,env:Env) {
    const observedAt=new Date().toISOString();let client:pg.Client|undefined,timer:ReturnType<typeof setTimeout>|undefined,runnerStarted=false,expired=false;
    try {
      const config=readScheduleConfig(env);
      if(!config.enabled){emit({event:'sune.operations.scheduled',observedAt,mode:'disabled'});return;}
      client=new pg.Client(operatorClientConfig(env.OPERATIONS_DATABASE_URL,config,'cloudflare'));client.on('error',()=>{});
      const deadline=Date.now()+config.deadlineMs;
      timer=setTimeout(()=>{expired=true;void client!.end().catch(()=>{});},config.deadlineMs);
      await client.connect();
      const remaining=deadline-Date.now();
      if(remaining<1)throw new OperationsError('OPERATIONS_DEADLINE_EXCEEDED');
      runnerStarted=true;
      await runScheduledOperations(client,{...config,deadlineMs:remaining},packagedManifest as unknown as OperationsManifest,emit);
    }catch(error) {
      const code=expired?'OPERATIONS_DEADLINE_EXCEEDED':scheduleFailure(error);
      if(!runnerStarted){emit({event:'sune.operations.scheduled',observedAt,mode:'error',code});emit(healthEvent(observedAt,'error',code));}
      // The invocation fails with a fixed error code; original driver errors may contain credentials/SQL.
      throw new Error(code);
    }finally {
      if(timer)clearTimeout(timer);
      if(client)await client.end().catch(()=>{});
    }
  }
};
