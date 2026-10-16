import { test } from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { Miniflare,convertV4MiniflareOptions } from 'miniflare';
import { resolve } from 'node:path';
import { oauthDiagnostic,emitOAuthDiagnostic,oauthDiagnosticSink,type OAuthDiagnostic } from '../src/oauth-diagnostics.js';

const marker='PRIVATE_OAUTH_DIAGNOSTIC_MARKER';
test('SDK failures project only fixed code/status and category-specific reason enums',()=>{
  const value=oauthDiagnostic({code:'invalid_grant',status:400,internal:{category:'authorization-code-grant',reason:'code_verifier_mismatch',
    detail:{code:marker,clientId:marker,userId:marker,grantId:marker}},description:marker,request:{url:marker},headers:{authorization:marker}});
  assert.deepEqual(value,{event:'sune.oauth.failure',code:'invalid_grant',status:400,category:'authorization-code-grant',reason:'code_verifier_mismatch'});
  assert.equal(JSON.stringify(value).includes(marker),false);assert.equal(Object.isFrozen(value),true);
  assert.equal(oauthDiagnostic({code:'invalid_grant',status:400,internal:{category:'token-exchange-callback',reason:'callback_error'}}).reason,'callback_error');
  assert.equal(oauthDiagnostic({code:'invalid_grant',status:400,internal:{category:'token-exchange-callback',reason:'code_verifier_mismatch'}}).reason,'other');
});
test('Untrusted or inherited fields, arbitrary strings and hostile getters cannot leak data or throw',()=>{
  for(const input of [null,undefined,marker,{code:marker,status:marker,internal:{category:marker,reason:marker}},Object.create({code:'invalid_grant',
    status:400,internal:{category:'authorization-code-grant',reason:'grant_not_found'}}),new Proxy({},{getOwnPropertyDescriptor(){throw new Error(marker);}})]){
    const value=oauthDiagnostic(input);
    assert.deepEqual(value,{event:'sune.oauth.failure',code:'other',status:500,category:'other',reason:'other'});
    assert.equal(JSON.stringify(value).includes(marker),false);
  }
  const input={code:'invalid_grant',status:400,internal:{category:'authorization-code-grant',reason:'grant_not_found',
    get detail(){throw new Error(marker);}},get description(){throw new Error(marker);},get request(){throw new Error(marker);}};
  assert.equal(oauthDiagnostic(input).reason,'grant_not_found');
  assert.equal(oauthDiagnostic({get code(){throw new Error(marker);},status:400,internal:{}}).code,'other');
});
test('Diagnostics default to disabled, require literal true and logger failure never changes control flow',()=>{
  const events:OAuthDiagnostic[]=[];
  for(const flag of [undefined,null,false,true,'false','TRUE','1',1]){
    const sink=oauthDiagnosticSink(flag,'https://sune-web-staging.pages.dev',event=>events.push(event));assert.equal(sink,undefined);
    emitOAuthDiagnostic({code:'invalid_grant'},sink);
  }
  assert.equal(events.length,0);
  for(const origin of [undefined,null,'https://sune-web.pages.dev','https://preview.sune-web-staging.pages.dev','https://sune-web-staging.pages.dev/','http://sune-web-staging.pages.dev']){
    assert.equal(oauthDiagnosticSink('true',origin,event=>events.push(event)),undefined);
  }
  emitOAuthDiagnostic({code:'invalid_grant',status:400,internal:{category:'authorization-code-grant',reason:'code_malformed'}},
    oauthDiagnosticSink('true','https://sune-web-staging.pages.dev',event=>events.push(event)));
  assert.equal(events.length,1);assert.equal(events[0]!.reason,'code_malformed');
  assert.doesNotThrow(()=>emitOAuthDiagnostic({code:'invalid_grant'},()=>{throw new Error(marker);}));
});
test('Actual SDK token errors expose safe internal reasons through the optional hook without echoing the submitted code',{timeout:30000},async()=>{
  const source=String.raw`
    import {OAuthAuthorizationServer} from '@cloudflare/workers-oauth-provider';
    import {emitOAuthDiagnostic,oauthDiagnosticSink} from './src/oauth-diagnostics.js';
    export default {async fetch(request,env,ctx){
      const diagnostics=[];
      const server=new OAuthAuthorizationServer({issuer:'https://oauth-test.invalid/oauth',resources:['https://oauth-test.invalid/mcp'],
        authorizeEndpoint:'https://oauth-test.invalid/oauth/authorize',tokenEndpoint:'https://oauth-test.invalid/oauth/token',
        clientRegistrationEndpoint:'https://oauth-test.invalid/oauth/register',
        onError(error){emitOAuthDiagnostic(error,oauthDiagnosticSink(env.OAUTH_DIAGNOSTICS,env.PUBLIC_ORIGIN,event=>diagnostics.push(event)));
          return Response.json({error:error.code,error_description:'The authorization request could not be completed',diagnostics},{status:error.status});}});
      return server.fetch(request,env,ctx);
    }};
  `;
  const result=await build({stdin:{contents:source,resolveDir:resolve('.'),sourcefile:'oauth-diagnostic-sdk-test.mjs'},
    bundle:true,write:false,format:'esm',platform:'neutral',mainFields:['module','main'],conditions:['workerd','worker','browser'],external:['cloudflare:workers','node:*'],target:'es2022',logLevel:'silent'});
  const runtime=new Miniflare(convertV4MiniflareOptions({modules:true,script:result.outputFiles![0]!.text,compatibilityDate:'2026-10-01',compatibilityFlags:['nodejs_compat'],
    bindings:{OAUTH_DIAGNOSTICS:'true',PUBLIC_ORIGIN:'https://sune-web-staging.pages.dev'},kvNamespaces:['OAUTH_KV']}));
  try{
    await runtime.ready;
    const registration=await runtime.dispatchFetch('https://oauth-test.invalid/oauth/register',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({client_name:'Synthetic diagnostic client',redirect_uris:['http://127.0.0.1:54321/callback'],token_endpoint_auth_method:'none',
        grant_types:['authorization_code'],response_types:['code']})});
    assert.equal(registration.status,201);const client=await registration.json() as {client_id:string};
    const rejected=await runtime.dispatchFetch('https://oauth-test.invalid/oauth/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({grant_type:'authorization_code',client_id:client.client_id,code:marker,resource:'https://oauth-test.invalid/mcp'})});
    assert.equal(rejected.status,400);const body=await rejected.json() as {error:string;diagnostics:OAuthDiagnostic[]};
    assert.equal(body.error,'invalid_grant');assert.deepEqual(body.diagnostics,[{event:'sune.oauth.failure',code:'invalid_grant',status:400,
      category:'authorization-code-grant',reason:'code_malformed'}]);
    assert.equal(JSON.stringify(body).includes(marker),false);assert.equal(JSON.stringify(body).includes(client.client_id),false);
  }finally{await runtime.dispose();}
});
