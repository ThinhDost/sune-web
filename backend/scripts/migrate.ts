import { readConfig } from '../src/config.js';
import { createPool } from '../src/db.js';
import { migrate } from '../src/migrate.js';
async function main() { const pool=createPool(readConfig()); try { await migrate(pool); console.log('Database migrations complete'); } finally { await pool.end(); } }
main().catch(() => { console.error('Migration failed. Check local database configuration and migration checksums; secret details omitted.'); process.exitCode=1; });
