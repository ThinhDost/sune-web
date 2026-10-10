import { object, errorSchema } from './schema.js';

// Identical schemas with or without credentials keep the exported contract stable.
export const loginSchema = {
  summary: 'Start the configured web sign-in flow',
  description: 'Redirects to direct Discord OAuth2 or the configured managed OIDC provider. Returns 503 when neither is configured. This does not authorize MCP clients.',
  querystring: object({ returnTo: { type: 'string', maxLength: 4096 } }, []),
  response: { 302: { type: 'null', description: 'Redirect to the configured provider', headers: { Location: { type: 'string', format: 'uri' } } }, '4xx': errorSchema, '5xx': errorSchema }
};
export const callbackSchema = {
  summary: 'Complete browser-bound, single-use web sign-in',
  description: 'Requires the flow cookie and state; consumes the flow once. Success sets a Sune session cookie and redirects with 303 to an allowed application destination.',
  querystring: object({ state: { type: 'string', maxLength: 256 }, code: { type: 'string', maxLength: 2048 },
    error: { type: 'string', maxLength: 128 }, error_description: { type: 'string', maxLength: 2048 },
    error_uri: { type: 'string', maxLength: 2048 }, iss: { type: 'string', maxLength: 2048 } }, []),
  response: { 303: { type: 'null', description: 'Session established; redirect to an allowed application destination', headers: { Location: { type: 'string', format: 'uri' } } }, '4xx': errorSchema, '5xx': errorSchema }
};
export const authRateLimit = { rateLimit: { max: 10, timeWindow: '1 minute' } };
