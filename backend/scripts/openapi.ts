import { writeFile } from 'node:fs/promises';
import { readConfig } from '../src/config.js';
import { createPool } from '../src/db.js';
import { buildApp } from '../src/app.js';
// Export without connecting to a database or an identity provider. No environment secrets read.
const config=readConfig({NODE_ENV:'test',DATABASE_URL:'postgresql://unused@127.0.0.1/unused'}),pool=createPool(config);
const app=await buildApp(pool,config,{rateLimits:false});
try { await writeFile(new URL('../../openapi.json',import.meta.url),JSON.stringify(app.swagger(),null,2)+'\n'); console.log('OpenAPI contract exported'); }
finally { await app.close(); await pool.end(); }
