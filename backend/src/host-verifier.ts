import type { Config } from './config.js';
import { ApiError } from './security.js';
import { tools } from './registry.js';

export type HostBinding = {
  workspaceId: string; connectionId: string; bindingVersion: number;
  mode: 'connector' | 'existing_mcp'; endpoint: string | null; credentialRef: string | null;
};
export type VerifiedHost = { externalServerId: string; capabilities: string[]; provenance: 'adapter' | 'fixture' };
// Implementations are installed by the backend, never selected or supplied by an HTTP caller.
export type HostVerifier = (binding: HostBinding, signal: AbortSignal) => Promise<VerifiedHost>;
export class VerificationError extends Error {
  constructor(readonly code: 'HOST_ADAPTER_NOT_CONFIGURED' | 'HOST_UNREACHABLE' | 'HOST_UNAUTHORIZED' | 'HOST_TIMEOUT' | 'INVALID_HOST_RESPONSE' | 'SERVER_BINDING_MISMATCH') { super(code); }
}

export function validateEndpoint(raw: string): string {
  let url: URL; try { url = new URL(raw); } catch { throw new ApiError(400,'INVALID_ENDPOINT','Provide an HTTPS endpoint'); }
  const hostname=url.hostname.toLowerCase();
  if (url.protocol!=='https:' || url.username || url.password || url.search || url.hash || raw.length>2048 ||
      (url.port && url.port!=='443') || !hostname.includes('.') || /^[\d.]+$/.test(hostname) || hostname.includes(':') ||
      /(?:^|\.)(?:localhost|local|internal|test|invalid)$/.test(hostname)) {
    throw new ApiError(400,'INVALID_ENDPOINT','Use a public HTTPS endpoint without credentials, query, fragment or a custom port');
  }
  // Metadata validation alone is not permission to fetch. A future adapter must also
  // enforce destination allowlisting, DNS/IP checks, redirect rejection and verified TLS.
  return url.href;
}

export async function verifyHost(config: Config, binding: HostBinding, verifier?: HostVerifier, timeoutMs=5000): Promise<VerifiedHost> {
  if (!verifier) throw new VerificationError('HOST_ADAPTER_NOT_CONFIGURED');
  const controller=new AbortController(); let timer: ReturnType<typeof setTimeout>;
  const deadline=new Promise<never>((_,reject)=>{ timer=setTimeout(()=>{ controller.abort(); reject(new VerificationError('HOST_TIMEOUT')); },timeoutMs); });
  try {
    const result=await Promise.race([verifier(binding,controller.signal),deadline]);
    const allowed=new Set(tools.filter(tool=>tool.readOnly && tool.name!=='get_operation').map(tool=>tool.name as string));
    if(binding.mode==='connector' && result?.provenance==='adapter' && /^connector:[0-9a-f-]{36}$/.test(result.externalServerId)) {
      allowed.add('send_message');allowed.add('save_world');allowed.add('run_command');allowed.add('stage_event_scene');allowed.add('rollback_scene');allowed.add('stage_schematic');
    }
    if (!result || typeof result.externalServerId!=='string' || !/^[\x21-\x7e]{1,200}$/.test(result.externalServerId) ||
        !Array.isArray(result.capabilities) || result.capabilities.length>allowed.size ||
        result.capabilities.some(item=>typeof item!=='string' || !allowed.has(item)) ||
        new Set(result.capabilities).size!==result.capabilities.length || !result.capabilities.includes('get_server_status') ||
        !['adapter','fixture'].includes(result.provenance) || (result.provenance==='fixture' && !config.fixtures)) {
      throw new VerificationError('INVALID_HOST_RESPONSE');
    }
    return {externalServerId:result.externalServerId,capabilities:[...result.capabilities].sort(),provenance:result.provenance};
  } catch (error) {
    throw error instanceof VerificationError ? error : new VerificationError('HOST_UNREACHABLE');
  } finally { clearTimeout(timer!); controller.abort(); }
}
