import { createHash, createHmac, randomBytes, timingSafeEqual, createCipheriv, createDecipheriv } from 'node:crypto';
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export const token = () => randomBytes(32).toString('base64url');
export const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export function equal(a: string, b: string) { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); }
export function seal(value: unknown, key: Buffer) {
  const iv = randomBytes(12); const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}
export function unseal(value: string, key: Buffer): unknown {
  const bytes = Buffer.from(value, 'base64url');
  const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12)); cipher.setAuthTag(bytes.subarray(12, 28));
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8'));
}
export function cursor(lastId: string, scope: string, key: Buffer) {
  const body = Buffer.from(JSON.stringify({ v: 1, lastId, scope })).toString('base64url');
  return body + '.' + createHmac('sha256', key).update(body).digest('base64url');
}
export function readCursor(value: string | undefined, scope: string, key: Buffer): string | null {
  if (!value) return null;
  try {
    const parts = value.split('.'); const body = parts[0]!; const signature = parts[1]!;
    if (parts.length !== 2 || !equal(signature, createHmac('sha256', key).update(body).digest('base64url'))) throw new Error();
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (decoded.v !== 1 || decoded.scope !== scope || !/^[a-f0-9-]{36}$/.test(decoded.lastId)) throw new Error();
    return decoded.lastId as string;
  } catch { throw new ApiError(400, 'INVALID_CURSOR', 'Invalid cursor for this collection'); }
}
export const localReturnTo = (value: unknown) => {
  const allowed = ['/', '/#/dashboard/overview', '/#/dashboard/mcp', '/#/connect', '/api/v1/session'];
  if (value === undefined) return '/#/dashboard/overview';
  const authorizePath=/^\/oauth\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/authorize$/;
  if(typeof value==='string' && value.length<=4096 && value.includes('?') && authorizePath.test(value.split('?')[0]!) && !/[\\\u0000-\u001f\u007f]/.test(value)) {
    const target=new URL(value,'https://return.invalid');
    if(target.origin==='https://return.invalid' && !target.hash && authorizePath.test(target.pathname))return target.pathname+target.search;
  }
  if (typeof value !== 'string' || !allowed.includes(value)) throw new ApiError(400, 'INVALID_RETURN_TO', 'Choose a local application destination');
  return value;
};
