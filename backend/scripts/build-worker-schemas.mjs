import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { buildApp } from '../dist/src/app.js';
import { readConfig } from '../dist/src/config.js';
import { hash } from '../dist/src/security.js';
const require = createRequire(import.meta.url);
const Standalone = require('@fastify/ajv-compiler/standalone');
const stringify = require('fast-json-stringify');
const directory = new URL('../.local/compiled/', import.meta.url);
await mkdir(directory, { recursive: true });
const validation = new Map(), serialization = new Map();
const pending = [];
function save(map, prefix, schema, source) {
  const key = hash(JSON.stringify(schema));
  if (!map.has(key)) { map.set(key, `${prefix}-${key}.cjs`); pending.push(writeFile(new URL(map.get(key), directory), source)); }
}
const validator = Standalone({ readMode: false, storeFunction({ schema }, source) { save(validation, 'v', schema, source); } })({}, {
  customOptions: { removeAdditional: false, coerceTypes: false, allErrors: false }
});
const config = readConfig({ NODE_ENV: 'production', PUBLIC_ORIGIN: 'https://sune-web.pages.dev',
  DATABASE_URL: 'postgresql://unused:unused@127.0.0.1/sune', DISCORD_CLIENT_ID: '1558007339959848970',
  DISCORD_CLIENT_SECRET: 'compile-only', CURSOR_SIGNING_KEY: Buffer.alloc(32,1).toString('base64'), OIDC_FLOW_KEY: Buffer.alloc(32,2).toString('base64') });
const app = await buildApp({}, config, { rateLimits: false, compilers: {
  validator,
  serializer({ schema }) {
    // fast-json-stringify sorts nullable type arrays in place. Compile copies so
    // the schema hash remains identical in the build process and Fetch runtime.
    save(serialization, 's', schema, stringify(structuredClone(schema), { mode: 'standalone' }));
    return stringify(structuredClone(schema));
  }
} });
await app.close(); await Promise.all(pending);
for (const [name, map] of [['validators',validation],['serializers',serialization]]) {
  await writeFile(new URL(name+'.cjs', directory), `module.exports = {\n${[...map].map(([key,file])=>`${JSON.stringify(key)}: require(${JSON.stringify('./'+file)})`).join(',\n')}\n};\n`);
}
console.log(`Worker schemas: ${validation.size} validators, ${serialization.size} serializers`);
