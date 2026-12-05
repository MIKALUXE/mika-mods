// Builds registry.json: for every mod, the version plus a sha256 for each file.
// The app compares this with what is installed and downloads only changed files.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const modsDir = path.join(root, 'mods');
const { execSync } = require('child_process');

// The commit the mod files come from. The app downloads files from this exact commit,
// so a half-finished push or a cached copy can never be mixed into an update.
let commit = process.env.GITHUB_SHA || '';
if (!commit) { try { commit = execSync('git rev-parse HEAD', { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { /* not a git checkout */ } }

const registry = { generated: new Date().toISOString(), commit, mods: {} };

function walk(dir, base = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const rel = base ? `${base}/${e.name}` : e.name;
    return e.isDirectory() ? walk(path.join(dir, e.name), rel) : [rel];
  });
}

for (const id of fs.readdirSync(modsDir)) {
  const dir = path.join(modsDir, id);
  if (!fs.statSync(dir).isDirectory()) continue;
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'mod.json'), 'utf8'));
  const files = {};
  for (const rel of walk(dir).sort()) {
    files[rel] = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, rel))).digest('hex');
  }
  const entry = { version: manifest.version, name: manifest.name, status: manifest.status || 'ready', files };
  if (manifest.tag) entry.tag = manifest.tag;
  if (manifest.tagline) entry.tagline = manifest.tagline;
  if (manifest.minApp) entry.minApp = manifest.minApp;
  if (manifest.added) entry.added = manifest.added;
  if (manifest.changes) entry.changes = String(manifest.changes).slice(0, 400);
  registry.mods[manifest.id || id] = entry;
}
fs.writeFileSync(path.join(root, 'registry.json'), JSON.stringify(registry, null, 2) + '\n');
console.log('registry.json written for', Object.keys(registry.mods).length, 'mods');
