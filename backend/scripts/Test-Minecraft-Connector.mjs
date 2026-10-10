import { readFile,readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join,dirname } from 'node:path';

const backend=dirname(dirname(fileURLToPath(import.meta.url)));
const root=join(backend,'.local','minecraft-test');
if(!/^eula=true\s*$/m.test(await readFile(join(root,'eula.txt'),'utf8')))throw new Error('Personally accept the Minecraft EULA before running this test');
const properties=await readFile(join(root,'server.properties'),'utf8');
for(const line of ['server-ip=127.0.0.1','server-port=25570','enable-rcon=true','rcon.port=25576']){
  if(!properties.split(/\r?\n/).includes(line))throw new Error('Test server must use the fixed loopback configuration');
}
if(createHash('sha1').update(await readFile(join(root,'server.jar'))).digest('hex')!=='64bb6d763bed0a9f1d632ec347938594144943ed')throw new Error('Minecraft 1.21.11 artifact checksum mismatch');
for(const port of [25570,25576]){
  const probe=createServer();await new Promise((done,reject)=>{probe.once('error',reject);probe.listen(port,'127.0.0.1',done);});await new Promise(done=>probe.close(done));
}
const directories=await readdir(join(root,'java21'),{withFileTypes:true}),runtime=directories.find(item=>item.isDirectory() && /^jdk-21.*-jre$/.test(item.name));
if(!runtime)throw new Error('Run Initialize-Minecraft-Test.ps1 -Download to prepare private Java 21');
const java=join(root,'java21',runtime.name,'bin','java.exe');
const minecraft=spawn(java,['-Xms256M','-Xmx1024M','-jar','server.jar','nogui'],{cwd:root,stdio:['pipe','pipe','pipe'],windowsHide:true});
let ready=false,closed=false,logBuffer='';
const exited=new Promise(done=>minecraft.once('close',()=>{closed=true;done();}));
const started=new Promise((done,reject)=>{
  const timeout=setTimeout(()=>reject(new Error('Minecraft startup deadline exceeded')),120000);
  minecraft.once('error',error=>{clearTimeout(timeout);reject(error);});
  minecraft.once('close',()=>{clearTimeout(timeout);if(!ready)reject(new Error('Minecraft exited before readiness'));});
  minecraft.stdout.on('data',chunk=>{
    logBuffer=(logBuffer+chunk.toString()).slice(-16384);
    if(!ready && /Done \([^)]+\)!/.test(logBuffer)){ready=true;clearTimeout(timeout);console.log('Minecraft 1.21.11 is ready on loopback. Running real connector/MCP tests.');done();}
  });
  // Consume diagnostics without copying credentials or unbounded host logs to
  // the test output. Failure remains a safe startup/exit error.
  minecraft.stderr.on('data',()=>{});
});
try{
  await started;
  const test=spawn(process.execPath,['--test',...(process.env.SUNE_CONNECTOR_RELEASE_TEST==='true'?['--test-name-pattern=REAL local Minecraft']:[]),'test/worker.test.mjs'],{cwd:backend,env:{...process.env,SUNE_REAL_MINECRAFT:'true'},stdio:'inherit',windowsHide:true});
  const timeout=setTimeout(()=>test.kill(),180000);
  try{const code=await new Promise((done,reject)=>{test.once('error',reject);test.once('exit',done);});if(code!==0)process.exitCode=1;}finally{clearTimeout(timeout);if(test.exitCode===null)test.kill();}
}finally{
  if(!closed){minecraft.stdin.write('stop\n');const deadline=setTimeout(()=>{if(!closed)minecraft.kill();},30000);try{await exited;}finally{clearTimeout(deadline);}}
  console.log('Owned Minecraft test process stopped. Existing Java/PATH/firewall were untouched.');
}
