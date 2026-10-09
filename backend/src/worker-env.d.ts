declare module 'cloudflare:workers' {
  export const env: Record<string, unknown>;
}
declare module '*.cjs' { const value: Record<string, (...args: unknown[]) => unknown>; export default value; }
