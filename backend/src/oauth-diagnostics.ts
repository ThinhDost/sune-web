// Diagnostics are a projection of fixed SDK enum members only. Request objects,
// descriptions, exception details and identifiers never enter a diagnostic event.
const reasons={
  'authorization-code-grant':['code_missing','code_malformed','grant_not_found','code_mismatch','client_mismatch','code_replayed','pkce_method_invalid',
    'redirect_uri_missing','redirect_uri_invalid','redirect_uri_mismatch','unexpected_code_verifier','code_verifier_missing','code_verifier_mismatch',
    'scope_not_granted','refresh_token_ttl_invalid','requested_ttl_too_short'],
  'refresh-token-grant':['refresh_token_missing','refresh_token_malformed','grant_not_found','refresh_token_mismatch','client_mismatch','refresh_token_expired',
    'refresh_token_idle_ttl_invalid','requested_ttl_too_short','scope_not_granted'],
  'client-authentication':['client_id_missing','client_not_found','client_secret_missing','client_secret_mismatch','client_secret_not_registered',
    'malformed_basic_credentials','multiple_authentication_methods','token_endpoint_auth_method_mismatch','client_assertion_incomplete','client_assertion_invalid',
    'client_assertion_type_unsupported'],
  'token-endpoint-request':['grant_type_not_supported','grant_type_not_registered','malformed_request_body','method_not_allowed','repeated_parameter','unsupported_content_type'],
  'resource-indicator':['grant_audience_unbound','legacy_grant_resource_mismatch','legacy_grant_unbound','resource_grant_mismatch','resource_invalid',
    'resource_not_configured','resource_subject_token_mismatch','subject_token_audience_unbound'],
  'token-issuance':['kv_rate_limited','requested_ttl_too_short'],
  'token-exchange-callback':['callback_error']
} as const;
const codes=['invalid_request','invalid_client','invalid_grant','unauthorized_client','unsupported_grant_type','invalid_scope','invalid_target',
  'invalid_token','insufficient_scope','temporarily_unavailable','server_error','access_denied'] as const;
const statuses=[400,401,403,404,405,415,429,500,503] as const;
type Category=keyof typeof reasons;
type Reason=(typeof reasons)[Category][number];
export type OAuthDiagnostic=Readonly<{event:'sune.oauth.failure';code:(typeof codes)[number]|'other';status:(typeof statuses)[number];
  category:Category|'other';reason:Reason|'other'}>;
export type OAuthDiagnosticSink=(event:OAuthDiagnostic)=>void;
function own(input:unknown,name:string):unknown {
  if(!input || typeof input!=='object')return undefined;
  // Avoid invoking getters (including unused diagnostic detail/request getters).
  try{return Object.getOwnPropertyDescriptor(input,name)?.value;}catch{return undefined;}
}
export function oauthDiagnostic(input:unknown):OAuthDiagnostic {
  const internal=own(input,'internal'),rawCategory=own(internal,'category'),rawReason=own(internal,'reason');
  const category=typeof rawCategory==='string'&&Object.hasOwn(reasons,rawCategory)?rawCategory as Category:'other';
  const allowed:readonly string[]=category==='other'?[]:reasons[category],rawCode=own(input,'code'),rawStatus=own(input,'status');
  return Object.freeze({event:'sune.oauth.failure',
    code:typeof rawCode==='string'&&(codes as readonly string[]).includes(rawCode)?rawCode as (typeof codes)[number]:'other',
    status:typeof rawStatus==='number'&&(statuses as readonly number[]).includes(rawStatus)?rawStatus as (typeof statuses)[number]:500,
    category,reason:typeof rawReason==='string'&&allowed.includes(rawReason)?rawReason as Reason:'other'});
}
export function emitOAuthDiagnostic(input:unknown,sink?:OAuthDiagnosticSink):void {
  if(!sink)return;
  // An unavailable logger must never change an OAuth response or transaction.
  try{sink(oauthDiagnostic(input));}catch{}
}
export function oauthDiagnosticSink(flag:unknown,origin:unknown,writer:OAuthDiagnosticSink):OAuthDiagnosticSink|undefined {
  return flag==='true'&&origin==='https://sune-web-staging.pages.dev'?writer:undefined;
}
