import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { join } from 'node:path';
import { rootCertificates } from 'node:tls';
import { X509Certificate } from 'node:crypto';

const account = '320f3c2e55679a048ddf74d8b2b95bd3';
async function main() {
  // Read the already-authorized Wrangler OAuth store; never print its contents.
  const store = await readFile(join(process.env.APPDATA,'xdg.config','.wrangler','config','default.toml'),'utf8');
  const token = store.match(/^oauth_token\s*=\s*"([^"]+)"/m)?.[1];
  if (!token) throw new Error('CLOUDFLARE_LOGIN_REQUIRED');
  async function api(path, init = {}) {
    const response = await fetch('https://api.cloudflare.com/client/v4/accounts/'+account+path,
      { ...init, headers: { authorization: 'Bearer '+token, 'content-type':'application/json' }, signal: AbortSignal.timeout(45000) });
    const value = await response.json();
    if (!response.ok || !value.success) {
      await writeFile(new URL('../.local/cloudflare-error.json',import.meta.url),JSON.stringify({step:path,status:response.status,errors:value.errors}),{mode:0o600});
      throw new Error('CLOUDFLARE_API_FAILED_'+response.status+'_'+(value.errors?.[0]?.code ?? 'UNKNOWN'));
    }
    return value.result;
  }
  const project = await api('/pages/projects/sune-web');
  if (project.subdomain !== 'sune-web.pages.dev') throw new Error('UNEXPECTED_PAGES_PROJECT');
  const values = parseEnv(await readFile(new URL('../.env.production', import.meta.url),'utf8'));
  const url = new URL(values.NEON_RUNTIME_URL);
  if (url.pathname !== '/sune_production' || url.username !== 'sune_runtime' || !url.hostname.endsWith('.neon.tech')) throw new Error('UNEXPECTED_DATABASE_TARGET');
  const configs = await api('/hyperdrive/configs');
  let hyperdrive = configs.find(item => item.name === 'sune-production');
  const fingerprint = '96:BC:EC:06:26:49:76:F3:74:60:77:9A:CF:28:C5:A7:CF:E8:A3:C0:AA:E1:1A:8F:FC:EE:05:C0:BD:DF:08:C6';
  const pem = rootCertificates.find(value=>new X509Certificate(value).fingerprint256===fingerprint);
  if (!pem) throw new Error('TRUSTED_NEON_CA_MISSING');
  const certs = await api('/mtls_certificates');
  let ca = certs.find(value=>value.name==='sune-neon-isrg-root-x1');
  if (ca && new X509Certificate(ca.certificates).fingerprint256!==fingerprint) throw new Error('EXISTING_CA_MISMATCH');
  if (!ca) ca = await api('/mtls_certificates',{method:'POST',body:JSON.stringify({ca:true,name:'sune-neon-isrg-root-x1',certificates:pem})});
  if (!hyperdrive) hyperdrive = await api('/hyperdrive/configs',{ method:'POST', body:JSON.stringify({
    name:'sune-production', origin:{scheme:'postgres',host:url.hostname,port:5432,database:'sune_production',user:'sune_runtime',password:decodeURIComponent(url.password)},
    caching:{disabled:true}, mtls:{sslmode:'verify-full',ca_certificate_id:ca.id}, origin_connection_limit:5
  }) });
  else if (hyperdrive.origin?.database !== 'sune_production' || hyperdrive.origin?.user !== 'sune_runtime' || hyperdrive.origin?.host !== url.hostname ||
    hyperdrive.caching?.disabled !== true || hyperdrive.mtls?.sslmode !== 'verify-full') throw new Error('EXISTING_HYPERDRIVE_MISMATCH');
  const path = new URL('../wrangler.jsonc',import.meta.url), config = JSON.parse(await readFile(path,'utf8'));
  config.account_id = account; config.hyperdrive = [{ binding:'HYPERDRIVE', id:hyperdrive.id }];
  await writeFile(path,JSON.stringify(config,null,2)+'\n');
  await mkdir(new URL('../.local/',import.meta.url),{recursive:true});
  const secrets = Object.fromEntries(['DISCORD_CLIENT_SECRET','CURSOR_SIGNING_KEY','OIDC_FLOW_KEY'].map(key=>{
    if (!values[key]) throw new Error('MISSING_PRIVATE_SECRET'); return [key,values[key]];
  }));
  await writeFile(new URL('../.local/worker-secrets.json',import.meta.url),JSON.stringify(secrets),{mode:0o600});
  console.log(JSON.stringify({action:'cloudflare-resources-ready',project:'sune-web',worker:'sune-api',hyperdriveId:hyperdrive.id,
    database:'sune_production',role:'sune_runtime',queryCaching:false,tlsMode:'verify-full',secretNames:Object.keys(secrets)}));
}
main().catch(error=>{console.error(JSON.stringify({error:/^[A-Z0-9_]+$/.test(error.message)?error.message:'CLOUDFLARE_PREPARATION_FAILED',secretDetailsOmitted:true}));process.exitCode=1;});
