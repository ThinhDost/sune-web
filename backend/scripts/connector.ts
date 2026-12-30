import { resolve } from 'node:path';
import { runLockedConnector } from '../src/connector-client.js';

const controller=new AbortController();
process.once('SIGINT',()=>controller.abort());process.once('SIGTERM',()=>controller.abort());
async function main() {
  const args=process.argv.slice(3);
  let once=false,rotate=false,recoverLock=false;
  let serverDir:string|undefined,eventsLogPath:string|undefined;
  for(let i=0;i<args.length;i++) {
    const flag=args[i]!;
    if(flag==='--once' && !once)once=true;
    else if(flag==='--rotate' && !rotate)rotate=true;
    else if(flag==='--recover-lock' && !recoverLock)recoverLock=true;
    else if(flag==='--server-dir' && !serverDir && args[i+1])serverDir=resolve(args[++i]!);
    else if(flag==='--events-log' && !eventsLogPath && args[i+1])eventsLogPath=resolve(args[++i]!);
    else throw new Error('CONNECTOR_ARGUMENT_INVALID');
  }
  await runLockedConnector(resolve(process.argv[2] ?? '.local/connector/settings.json'),{once,rotate,recoverLock,...(serverDir?{serverDir}:{}),...(eventsLogPath?{eventsLogPath}:{}),signal:controller.signal});
}
main().catch(error=>{
  // Only constant codes; never a URL, settings, response or stack.
  const code=error instanceof Error && /^(CONNECTOR_[A-Z_]+|CREDENTIAL_REJECTED|ENROLLMENT_CODE_REQUIRED|SUNE_[A-Z_]+|SEQUENCE_EXHAUSTED|RCON_CONFIGURATION_INVALID)$/.test(error.message)?error.message:'CONNECTOR_START_FAILED';
  console.error(code+'; check private settings, connection authorization and process lock');process.exitCode=1;
});
