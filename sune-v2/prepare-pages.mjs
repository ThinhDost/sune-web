import { createHash, randomUUID } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TARGETS = {
  production: { canonicalOrigin: 'https://sune-web.pages.dev', apiService: 'sune-api' },
  staging: { canonicalOrigin: 'https://sune-web-staging.pages.dev', apiService: 'sune-api-staging' }
};

const ROOT_EXTS = new Set(['.html', '.css', '.js']);
const ASSET_EXTS = new Set([
  '.js', '.mjs', '.css', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.cur',
  '.woff', '.woff2', '.ttf', '.otf', '.txt', '.json', '.mp3', '.m4a', '.ogg', '.wav', '.flac'
]);
const AUDIO_EXTS = new Set(['.mp3', '.m4a', '.ogg', '.wav', '.flac']);

function parseArgs(argv) {
  let environment = 'production';
  let destination = '';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if ((a === '--env' || a === '-Environment') && argv[i + 1]) environment = argv[++i].toLowerCase();
    else if ((a === '--dest' || a === '-Destination') && argv[i + 1]) destination = argv[++i];
  }
  return { environment, destination };
}

async function walkFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const out = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await walkFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

async function exists(p) {
  try { await stat(p); return true; } catch { return false; }
}

const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)));
const { environment, destination: rawDest } = parseArgs(process.argv.slice(2));
const targetEnv = TARGETS[environment];
if (!targetEnv) throw new Error('A recognized Pages release environment is required (production or staging).');

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const releaseName = `${environment}-${stamp}-${randomUUID().replace(/-/g, '').slice(0, 8)}`;
const outputRoot = resolve(rawDest || join(sourceRoot, '.pages-build', releaseName));

const assetsRoot = join(sourceRoot, 'assets');
if (outputRoot === sourceRoot) throw new Error('The deployment destination must differ from the source directory.');
if (outputRoot === assetsRoot || outputRoot.startsWith(assetsRoot + '/')) {
  throw new Error('The deployment destination cannot be inside source assets.');
}
const metadataPath = `${outputRoot}.release.json`;
if (await exists(metadataPath)) throw new Error('Use a new destination to avoid replacing existing release metadata.');
if (await exists(outputRoot)) {
  const existing = await readdir(outputRoot);
  if (existing.length > 0) throw new Error('Use an empty destination directory to avoid deploying stale files.');
}

const workerTemplatePath = join(sourceRoot, 'Cloudflare-Audio-Worker.mjs');
const workerTemplate = await readFile(workerTemplatePath, 'utf8');
for (const placeholder of ['__TRACK_SIZES__', '__SUNE_RELEASE_TARGET__']) {
  const matches = workerTemplate.split(placeholder).length - 1;
  if (matches !== 1) throw new Error(`Gateway template must contain exactly one ${placeholder}.`);
}

const rootEntries = await readdir(sourceRoot, { withFileTypes: true });
const rootFiles = rootEntries
  .filter(e => e.isFile() && ROOT_EXTS.has(extname(e.name).toLowerCase()))
  .map(e => join(sourceRoot, e.name));
if (!rootFiles.some(f => basename(f) === 'index.html')) throw new Error('index.html is missing.');

const assetFiles = (await walkFiles(assetsRoot)).filter(f => {
  const ext = extname(f).toLowerCase();
  return ASSET_EXTS.has(ext) || basename(f).toLowerCase() === 'skill.md';
});

const allFiles = [...rootFiles, ...assetFiles];
if (allFiles.length + 3 > 20000) throw new Error('Cloudflare Pages file count limit exceeded.');

let totalBytes = 0;
const trackSizes = {};
for (const file of allFiles) {
  const info = await stat(file);
  if (info.size > 25 * 1024 * 1024) throw new Error(`Cloudflare Pages 25 MiB limit exceeded: ${basename(file)}`);
  totalBytes += info.size;
  if (AUDIO_EXTS.has(extname(file).toLowerCase())) {
    const webPath = '/' + relative(sourceRoot, file).replace(/\\/g, '/');
    trackSizes[webPath] = info.size;
  }
}

const gatewayTarget = {
  environment,
  canonicalOrigin: targetEnv.canonicalOrigin,
  apiService: targetEnv.apiService
};
const workerSource = workerTemplate
  .replace('__TRACK_SIZES__', JSON.stringify(trackSizes))
  .replace('__SUNE_RELEASE_TARGET__', JSON.stringify(gatewayTarget));

await mkdir(outputRoot, { recursive: true });
for (const file of allFiles) {
  const rel = relative(sourceRoot, file);
  const dest = join(outputRoot, rel);
  await mkdir(dirname(dest), { recursive: true });
  await copyFile(file, dest);
}

const headersContent = '/*\n  Cache-Control: public, max-age=0, must-revalidate\n';
const routesContent = JSON.stringify({
  version: 1,
  include: [
    '/assets/music/*', '/auth/*', '/api/*', '/mcp/*', '/oauth/*',
    '/.well-known/oauth-protected-resource/*',
    '/.well-known/oauth-authorization-server/*',
    '/healthz', '/readyz'
  ],
  exclude: []
});

await writeFile(join(outputRoot, '_headers'), headersContent, 'utf8');
await writeFile(join(outputRoot, '_worker.js'), workerSource, 'utf8');
await writeFile(join(outputRoot, '_routes.json'), routesContent, 'utf8');

const gatewaySha256 = createHash('sha256').update(workerSource).digest('hex');
const releaseMetadata = {
  format: 'sune.pages-release/1',
  environment,
  canonicalOrigin: targetEnv.canonicalOrigin,
  apiService: targetEnv.apiService,
  gatewaySha256,
  fileCount: allFiles.length + 3
};
await writeFile(metadataPath, JSON.stringify(releaseMetadata, null, 2) + '\n', 'utf8');

console.log(`Pages environment: ${environment}`);
console.log(`Release metadata: ${metadataPath}`);
console.log(`Pages bundle: ${outputRoot}`);
console.log(`Files: ${allFiles.length + 3}`);
console.log(`Total MiB: ${(totalBytes / (1024 * 1024)).toFixed(2)}`);
