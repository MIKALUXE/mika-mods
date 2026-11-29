// Builds registry.json: for every mod, the version plus a sha256 for each file.
// The app compares this with what is installed and downloads only changed files.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const modsDir = path.join(root, 'mods');
const registry = { generated: new Date().toISOString(), mods: {} };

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
  registry.mods[manifest.id || id] = { version: manifest.version, name: manifest.name, status: manifest.status || 'ready', files };
}
fs.writeFileSync(path.join(root, 'registry.json'), JSON.stringify(registry, null, 2) + '\n');
console.log('registry.json written for', Object.keys(registry.mods).length, 'mods');
