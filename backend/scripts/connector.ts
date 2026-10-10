import { resolve } from 'node:path';
import { runLockedConnector } from '../src/connector-client.js';

const controller=new AbortController();
process.once('SIGINT',()=>controller.abort());process.once('SIGTERM',()=>controller.abort());
async function main() {
  const flags=process.argv.slice(3);
  if(flags.some(flag=>!['--once','--rotate','--recover-lock'].includes(flag)) || new Set(flags).size!==flags.length)throw new Error('CONNECTOR_ARGUMENT_INVALID');
  await runLockedConnector(resolve(process.argv[2] ?? '.local/connector/settings.json'),{once:flags.includes('--once'),rotate:flags.includes('--rotate'),recoverLock:flags.includes('--recover-lock'),signal:controller.signal});
}
main().catch(error=>{
  // Only constant codes; never a URL, settings, response or stack.
  const code=error instanceof Error && /^(CONNECTOR_[A-Z_]+|CREDENTIAL_REJECTED|ENROLLMENT_CODE_REQUIRED|SUNE_[A-Z_]+|SEQUENCE_EXHAUSTED|RCON_CONFIGURATION_INVALID)$/.test(error.message)?error.message:'CONNECTOR_START_FAILED';
  console.error(code+'; check private settings, connection authorization and process lock');process.exitCode=1;
});
