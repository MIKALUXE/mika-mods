const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const electronModule = require.resolve('electron');

function fixture(t, version = '0.2.0') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mika-core-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  require('electron');
  const original = require.cache[electronModule].exports;
  require.cache[electronModule].exports = { app: { getPath: () => root, getVersion: () => version } };
  for (const f of ['../src/modmanager', '../src/store', '../src/updater']) delete require.cache[require.resolve(f)];
  t.after(() => { require.cache[electronModule].exports = original; });
  return root;
}

function memoryStore() {
  const { Store } = require('../src/store');
  return new Store('config.json');
}

// ---- PowerShell helper ----
// A stand-in for powershell.exe that speaks the same line protocol as the real host script.
function fakeShell({ answer = (code) => 'ran:' + code, silent = false } = {}) {
  const started = [];
  const spawnFn = (_cmd, args) => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), killed: false });
    child.args = args;
    child.kill = () => { child.killed = true; setImmediate(() => child.emit('exit', 1)); };
    child.stdin = { on() {}, end() {}, write: (line) => {
      const code = Buffer.from(String(line).trim(), 'base64').toString('utf8');
      child.received = (child.received || []).concat(code);
      if (silent) return;
      setImmediate(() => child.stdout.emit('data', 'noise\nMM:' + Buffer.from(String(answer(code))).toString('base64') + '\n'));
    } };
    if (args.includes('-Command')) {   // one-shot fallback
      setImmediate(() => { child.stdout.emit('data', 'oneshot:' + args[args.indexOf('-Command') + 1]); child.emit('close', 0); });
    }
    started.push(child);
    return child;
  };
  return { spawnFn, started };
}

test('the PowerShell helper starts once, runs setup once, and answers calls in order', async () => {
  const { PsHost } = require('../src/pshost');
  const { spawnFn, started } = fakeShell();
  const host = new PsHost({ spawnFn, enabled: true });
  const sh = host.session('SETUP');
  const out = await Promise.all([sh.run('a'), sh.run('b'), sh.run('c')]);
  assert.deepEqual(out, ['ran:a', 'ran:b', 'ran:c']);
  assert.equal(started.length, 1);
  assert.deepEqual(started[0].received, ['SETUP', 'a', 'b', 'c']);
  assert.ok(started[0].args.includes('-EncodedCommand'));
  host.dispose();
});

test('a helper that never answers is switched off and callers get the result another way', async () => {
  const { PsHost } = require('../src/pshost');
  const { spawnFn, started } = fakeShell({ silent: true });
  const host = new PsHost({ spawnFn, enabled: true, timeout: 30 });
  const direct = await host.exec('x', 30).then(() => 'answered', (e) => e.message);
  assert.match(direct, /timed out/);
  assert.equal(host.broken, true);
  assert.equal(started[0].killed, true);
  await assert.rejects(host.exec('y'), /off/);
  assert.equal(started.length, 1, 'no new helper is started after it was switched off');
  host.dispose();
});

test('a helper that dies is restarted and the session runs its setup again', async () => {
  const { PsHost } = require('../src/pshost');
  const { spawnFn, started } = fakeShell();
  const host = new PsHost({ spawnFn, enabled: true });
  const sh = host.session('SETUP');
  assert.equal(await sh.run('one'), 'ran:one');
  started[0].emit('exit', 1);
  assert.equal(await sh.run('two'), 'ran:two');
  assert.equal(started.length, 2);
  assert.deepEqual(started[1].received, ['SETUP', 'two']);
  host.dispose();
});

// ---- settings store ----
test('a damaged settings file falls back to the last good copy', (t) => {
  const root = fixture(t);
  const { Store } = require('../src/store');
  const a = new Store('config.json');
  a.set('general.theme', 'Light');
  a.set('mods.notes', { installed: true, enabled: true, settings: {} });   // second save: the first is now the .bak
  fs.writeFileSync(path.join(root, 'config.json'), '{"general": {"the');   // power cut in the middle of a write
  const b = new Store('config.json');
  assert.equal(b.recovered, true);
  assert.equal(b.get('general.theme'), 'Light');
  const c = new Store('other.json');
  assert.equal(c.recovered, false);
  assert.deepEqual(c.all(), {});
});

// ---- updater ----
test('update check: never downgrades, leaves local edits alone, holds back mods that need a newer app', async (t) => {
  const root = fixture(t);
  const { ModUpdater } = require('../src/updater');
  const updater = new ModUpdater(() => ({ repo: 'o/r' }), root);
  const reg = { commit: 'a'.repeat(40), mods: {
    newer: { version: '2.0.0', files: {}, changes: 'Faster.' },
    older: { version: '1.0.0', files: { 'x.js': 'different' } },
    mine: { version: '1.0.0', files: { 'x.js': 'different' } },
    same: { version: '1.0.0', files: { 'x.js': 'different' } },
    future: { version: '3.0.0', minApp: '9.0.0', files: {} },
    futureNew: { version: '1.0.0', minApp: '9.0.0', files: {} },
    brandNew: { version: '1.0.0', files: {} }
  } };
  updater.get = async () => Buffer.from(JSON.stringify(reg));
  const local = { newer: { version: '1.0.0', dir: root }, older: { version: '1.5.0', dir: root }, mine: { version: '1.0.0', dir: root, local: true },
    same: { version: '1.0.0', dir: root }, future: { version: '1.0.0', dir: root } };
  const r = await updater.check(local, '0.2.0');
  assert.deepEqual(r.newer, { kind: 'update', version: '2.0.0', changes: 'Faster.', from: '1.0.0' });
  assert.equal(r.older, undefined);
  assert.equal(r.mine, undefined);
  assert.equal(r.same.kind, 'update');
  assert.equal(r.future.kind, 'needs-app');
  assert.equal(r.futureNew, undefined);
  assert.equal(r.brandNew.kind, 'new');
  updater.get = async () => Buffer.from('[]');
  await assert.rejects(updater.check({}, '0.2.0'), /not valid/);
});

test('mod files are downloaded from the exact commit the update list was built from', async (t) => {
  const root = fixture(t);
  const { ModUpdater, sha256 } = require('../src/updater');
  const updater = new ModUpdater(() => ({ repo: 'o/r', branch: 'main' }), root);
  const manifest = JSON.stringify({ id: 'demo', version: '1.0.0' });
  const commit = 'b'.repeat(40);
  updater.registry = { commit, mods: { demo: { version: '1.0.0', files: { 'mod.json': sha256(manifest) } } } };
  const urls = [];
  updater.get = async (url) => { urls.push(url); return Buffer.from(manifest); };
  await updater.apply('demo', null);
  assert.equal(urls[0], `https://raw.githubusercontent.com/o/r/${commit}/mods/demo/mod.json`);
  updater.registry.commit = 'not-a-commit';
  fs.rmSync(path.join(root, 'demo'), { recursive: true });
  await updater.apply('demo', null);
  assert.equal(urls[1], 'https://raw.githubusercontent.com/o/r/main/mods/demo/mod.json');
});

// ---- mod manager ----
function writeMod(dir, id, files, manifest = {}) {
  const d = path.join(dir, id);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'mod.json'), JSON.stringify({ id, name: id, version: '1.0.0', type: 'module', entry: 'index.js', windowsOnly: false, ...manifest }));
  for (const [f, body] of Object.entries(files)) fs.writeFileSync(path.join(d, f), body);
  return d;
}

test('restarting a mod reloads every one of its files, not only the entry file', async (t) => {
  const root = fixture(t);
  const { ModManager } = require('../src/modmanager');
  const manager = new ModManager(memoryStore());
  t.after(() => manager.dispose());
  const dir = writeMod(manager.userDir, 'demo', {
    'helper.js': 'module.exports = "old";',
    'index.js': 'const h = require("./helper"); exports.start = async (api) => { api.log("helper=" + h); return {}; }; exports.stop = async () => {};'
  });
  manager.discover();
  await manager.install('demo');
  assert.match(manager.getLog('demo'), /helper=old/);
  fs.writeFileSync(path.join(dir, 'helper.js'), 'module.exports = "new";');
  await manager.restart('demo');
  assert.match(manager.getLog('demo'), /helper=new/);
  assert.ok(root);
});

test('a mod that fails while starting is asked to clean up, and warnings reach the list', async (t) => {
  fixture(t);
  const { ModManager } = require('../src/modmanager');
  const manager = new ModManager(memoryStore());
  t.after(() => manager.dispose());
  global.__cleaned = 0;
  writeMod(manager.userDir, 'broken', { 'index.js': 'exports.start = async () => { throw new Error("boom"); }; exports.stop = async () => { global.__cleaned++; };' });
  writeMod(manager.userDir, 'noisy', { 'index.js': 'exports.start = async (api) => { api.warn("Hotkey Alt+C is taken by another app"); return {}; }; exports.stop = async () => {};' });
  manager.discover();
  await manager.install('broken');
  assert.equal(manager.status.broken, 'failed');
  assert.equal(global.__cleaned, 1);
  await manager.install('noisy');
  const row = manager.list().find((m) => m.id === 'noisy');
  assert.equal(row.status, 'running');
  assert.equal(row.warning, 'Hotkey Alt+C is taken by another app');
  await manager.disable('noisy');
  assert.equal(manager.list().find((m) => m.id === 'noisy').warning, '');
  delete global.__cleaned;
});

test('number settings are kept inside their limits, and a mod that needs a newer app does not start', async (t) => {
  fixture(t, '0.2.0');
  const { ModManager } = require('../src/modmanager');
  const manager = new ModManager(memoryStore());
  t.after(() => manager.dispose());
  const body = 'exports.start = async () => ({}); exports.stop = async () => {};';
  writeMod(manager.userDir, 'sized', { 'index.js': body }, { settings: [{ id: 'n', type: 'number', min: 5, max: 50, default: 10 }] });
  writeMod(manager.userDir, 'future', { 'index.js': body }, { minApp: '9.0.0' });
  manager.discover();
  await manager.install('sized');
  await manager.setSetting('sized', 'n', 9999);
  assert.equal(manager.settingsFor('sized').n, 50);
  await manager.setSetting('sized', 'n', NaN);
  assert.equal(manager.settingsFor('sized').n, 10);
  await manager.setSetting('sized', 'n', -3);
  assert.equal(manager.settingsFor('sized').n, 5);
  await manager.resetSettings('sized');
  assert.equal(manager.settingsFor('sized').n, 10);
  await manager.install('future');
  assert.equal(manager.status.future, 'failed');
  assert.equal(manager.list().find((m) => m.id === 'future').needsApp, '9.0.0');
});

test('updates: the mod is stopped while its files change, one failure does not block the rest, new mods are not auto-installed', async (t) => {
  fixture(t);
  const { ModManager } = require('../src/modmanager');
  const store = memoryStore();
  const manager = new ModManager(store);
  t.after(() => manager.dispose());
  const body = 'exports.start = async () => ({}); exports.stop = async () => {};';
  for (const id of ['good', 'bad']) writeMod(manager.userDir, id, { 'index.js': body });
  manager.discover();
  await manager.install('good'); await manager.install('bad');
  const seen = [];
  manager.updater.check = async () => ({ good: { kind: 'update', version: '1.1.0' }, bad: { kind: 'update', version: '1.1.0' }, fresh: { kind: 'new', version: '1.0.0' } });
  manager.updater.apply = async (id) => {
    seen.push([id, manager.running.has(id)]);
    if (id === 'bad') throw new Error('Hash mismatch');
    return { id, version: '1.1.0', downloaded: [] };
  };
  await manager.checkUpdates({ auto: true });
  assert.deepEqual(seen, [['good', false], ['bad', false]], 'both were stopped during the swap; the new mod was left alone');
  assert.equal(manager.running.has('good'), true);
  assert.equal(manager.running.has('bad'), true, 'the old version keeps running after a failed update');
  assert.ok(manager.updates.bad && !manager.updates.good);
  assert.equal(manager.lastCheck.ok, true);

  store.set('general.autoUpdateMods', false);
  seen.length = 0;
  await manager.checkUpdates({ auto: true });
  assert.deepEqual(seen, [], 'nothing installs by itself when the setting is off');
  const done = await manager.updateAll();
  assert.deepEqual(done.map((d) => d.id), ['good']);
  assert.deepEqual(manager.updateFailures.map((f) => f.id), ['bad']);
});

test('mods can name data files to include in backups', async (t) => {
  const root = fixture(t);
  const { ModManager } = require('../src/modmanager');
  const manager = new ModManager(memoryStore());
  t.after(() => manager.dispose());
  writeMod(manager.userDir, 'notes', { 'index.js': 'exports.start = async () => ({}); exports.stop = async () => {};' }, { backup: ['notes.json', '../evil.json'] });
  manager.discover();
  await manager.install('notes');
  fs.mkdirSync(path.join(manager.dataDir, 'notes'), { recursive: true });
  fs.writeFileSync(path.join(manager.dataDir, 'notes', 'notes.json'), '[1]');
  assert.deepEqual(manager.backupFiles().map((f) => f.name), ['notes.json']);
  const backup = path.join(root, 'backup-data');
  fs.mkdirSync(path.join(backup, 'notes'), { recursive: true });
  fs.writeFileSync(path.join(backup, 'notes', 'notes.json'), '[2]');
  assert.equal(manager.restoreData(backup), 1);
  assert.equal(fs.readFileSync(path.join(manager.dataDir, 'notes', 'notes.json'), 'utf8'), '[2]');
});
