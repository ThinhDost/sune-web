import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNeonInput, SetupError, assertMigrationTarget, type Inventory } from '../scripts/neon-setup.js';
import type pg from 'pg';

const base='postgresql://test_role:do-not-log-this@ep-example.ap-southeast-1.aws.neon.tech/users';
test('Neon setup removes only validated options and requires verified TLS separately',()=>{
  const parsed=parseNeonInput(base+'?sslmode=require&channel_binding=require');
  assert.equal(parsed.connectionString,base);
  assert.equal(parsed.requireChannelBinding,true);
  assert.equal(parseNeonInput(base+'?sslmode=verify-full&channel_binding=prefer').requireChannelBinding,false);
});
test('Neon setup rejects raw commands, unsafe endpoints, duplicate/unknown options and TLS downgrades without echoing input',()=>{
  const invalid=[undefined,'psql '+base,base.replace('postgresql:','https:'),base.replace('.neon.tech','.neon.tech.evil.example'),
    base.replace('ep-example.','ep-example-pooler.'),base+'#fragment',base+'?sslmode=disable',base+'?sslmode=no-verify',
    base+'?sslmode=require&sslmode=require',base+'?sslrootcert=do-not-log-this',base+'?options=do-not-log-this',
    base+'?channel_binding=disable',base.replace('.tech/users','.tech:1234/users'),base.replace('test_role:do-not-log-this@','')];
  for(const value of invalid)assert.throws(()=>parseNeonInput(value),error=>error instanceof SetupError && !String(error).includes('do-not-log-this'));
});
test('Migration target requires matching database and rejects public objects before issuing schema queries',async()=>{
  let queried=false;
  const client={query:()=>{queried=true;throw new Error('unexpected query');}} as unknown as pg.Client;
  const empty:Inventory={database:'sune_dev',postgresVersion:'18',canCreatePublic:true,relations:[],publicRoutines:0,publicTypes:0};
  await assert.rejects(assertMigrationTarget(client,empty,'another_database',new Set()),(error:unknown)=>error instanceof SetupError && error.code==='DATABASE_TARGET_MISMATCH');
  await assert.rejects(assertMigrationTarget(client,{...empty,relations:[{schema:'public',name:'unrelated',kind:'r'}]},'sune_dev',new Set(['schema_migrations'])),(error:unknown)=>error instanceof SetupError && error.code==='UNEXPECTED_PUBLIC_OBJECTS');
  await assert.rejects(assertMigrationTarget(client,{...empty,publicRoutines:1},'sune_dev',new Set()),(error:unknown)=>error instanceof SetupError && error.code==='UNEXPECTED_PUBLIC_OBJECTS');
  assert.equal(queried,false);
});
