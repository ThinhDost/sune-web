import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare,convertV4MiniflareOptions,Log,LogLevel } from 'miniflare';

async function runtime(bindings,check) {
  const logs=[];let outbound=0;
  const mf=new Miniflare(convertV4MiniflareOptions({modules:true,scriptPath:'.local/operations-worker-bundle/operations-worker.js',
    compatibilityDate:'2026-10-01',compatibilityFlags:['nodejs_compat'],bindings,log:new Log(LogLevel.NONE),
    handleStructuredLogs:log=>logs.push(log.message),
    outboundService:async()=>{outbound++;throw new Error('Unexpected outbound request');}}));
  try{await mf.ready;await check(mf,logs);assert.equal(outbound,0);}finally{await mf.dispose();}
}
const scheduled=async mf=>(await mf.getWorker()).scheduled({cron:'*/5 * * * *'});

test('Compiled scheduled Worker executes disabled without database or secrets and exposes no HTTP application',{timeout:60000},async()=>{
  await runtime({OPERATIONS_ENABLED:'false'},async(mf,logs)=>{
    const response=await scheduled(mf);assert.equal(response.outcome,'ok');
    assert.ok(logs.some(line=>line.includes('sune.operations.scheduled') && line.includes('disabled')));
    const http=await mf.dispatchFetch('http://localhost/operations/restore');assert.ok(http.status>=400);
  });
});
test('Compiled workerd scheduled handler rejects unsafe direct URL with sanitized error and no attempted connection',{timeout:60000},async()=>{
  const secret='DO_NOT_LOG_WORKER_SECRET',database='sune_worker_ops';
  await runtime({OPERATIONS_ENABLED:'true',OPERATIONS_DATABASE:database,OPERATIONS_ROLE:'sune_backup_reader',
    OPERATIONS_DATABASE_URL:'postgresql://sune_backup_reader:'+secret+'@127.0.0.1/'+database},async(mf,logs)=>{
    const response=await scheduled(mf);assert.notEqual(response.outcome,'ok');
    const text=logs.join('\n');assert.match(text,/OPERATIONS_DATABASE_URL_INVALID/);assert.match(text,/sune.operations.health/);
    assert.equal(text.includes(secret),false);assert.equal(text.includes(database),false);assert.equal(text.includes('postgresql://'),false);
  });
});
test('Compiled scheduled Worker fails closed on implicit retention-role escalation',{timeout:60000},async()=>{
  await runtime({OPERATIONS_ENABLED:'true',OPERATIONS_DATABASE:'sune_worker_ops',OPERATIONS_RETENTION_APPLY:'true'},async(mf,logs)=>{
    const response=await scheduled(mf);assert.notEqual(response.outcome,'ok');
    assert.match(logs.join('\n'),/OPERATIONS_CONFIG_INVALID/);
  });
});
