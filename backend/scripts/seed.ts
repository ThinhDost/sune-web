import { readConfig } from '../src/config.js';
import { createPool } from '../src/db.js';
import { seedFixtures, fixtureIds } from '../src/fixtures.js';
async function main() { const config=readConfig(),pool=createPool(config); try { await seedFixtures(pool,config); console.log('Local fixtures created',fixtureIds); } finally { await pool.end(); } }
main().catch(() => { console.error('Seed refused or failed. Use explicit fixture flags and an empty local database; secret details omitted.'); process.exitCode=1; });
