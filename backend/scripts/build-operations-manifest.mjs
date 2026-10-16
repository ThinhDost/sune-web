import { mkdir,writeFile } from 'node:fs/promises';
import { migrationManifest } from '../dist/src/migrate.js';
// Package metadata only. The scheduler validates recognized checksums and never applies DDL.
const manifest=(await migrationManifest()).map(({name,checksum,tables})=>({name,checksum,tables,source:''}));
if(!manifest.length)throw new Error('Operations migration manifest is empty');
const directory=new URL('../.local/operations/',import.meta.url);await mkdir(directory,{recursive:true});
await writeFile(new URL('manifest.cjs',directory),'module.exports = '+JSON.stringify(manifest)+';\n');
console.log('Operations schema manifest: '+manifest.length+' migrations');
