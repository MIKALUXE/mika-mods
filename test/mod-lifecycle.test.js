const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const electronModule = require.resolve('electron');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mika-mods-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  require('electron');
  const originalElectron = require.cache[electronModule].exports;
  require.cache[electronModule].exports = { app: { getPath: () => root } };
  delete require.cache[require.resolve('../src/modmanager')];
  t.after(() => { require.cache[electronModule].exports = originalElectron; });
  return root;
}

function updateFixture(t) {
  const root = fixture(t);
  const { ModUpdater, sha256 } = require('../src/updater');
  const updater = new ModUpdater(() => ({ repo: 'not-used' }), root);
  const dir = path.join(root, 'demo');
  const previous = {
    'mod.json': JSON.stringify({ id: 'demo', version: '1.0.0' }),
    'index.js': 'old code',
    'same.txt': 'same bytes',
    'obsolete.txt': 'old extra file'
  };
  const next = {
    'mod.json': JSON.stringify({ id: 'demo', version: '1.0.1' }),
    'index.js': 'new code',
    'same.txt': 'same bytes'
  };
  fs.mkdirSync(dir);
  for (const [file, data] of Object.entries(previous)) fs.writeFileSync(path.join(dir, file), data);
  updater.registry = { mods: { demo: {
    version: '1.0.1', files: Object.fromEntries(Object.entries(next).map(([file, data]) => [file, sha256(data)]))
  } } };
  const readActive = () => Object.fromEntries(fs.readdirSync(dir).map((file) => [file, fs.readFileSync(path.join(dir, file), 'utf8')]));
  return { updater, dir, previous, next, readActive };
}

test('failed downloads preserve the complete active mod, then a retry reuses unchanged bytes', async (t) => {
  const { updater, dir, previous, next, readActive } = updateFixture(t);
  updater.get = async (url) => {
    assert.deepEqual(readActive(), previous);
    if (url.endsWith('/index.js')) throw new Error('Connection lost');
    return Buffer.from(next['mod.json']);
  };
  await assert.rejects(updater.apply('demo', { dir }), /Connection lost/);
  assert.deepEqual(readActive(), previous);
  updater.get = async () => Buffer.from('wrong hash');
  await assert.rejects(updater.apply('demo', { dir }), /Hash mismatch/);
  assert.deepEqual(readActive(), previous);
  updater.get = async (url) => Buffer.from(next[url.split('/').at(-1)]);
  const result = await updater.apply('demo', { dir });
  assert.deepEqual(result.downloaded, ['mod.json', 'index.js']);
  assert.deepEqual(readActive(), next);
});

test('a failed promotion rolls back and startup recovers an interrupted directory swap', async (t) => {
  const { updater, dir, previous, next, readActive } = updateFixture(t);
  updater.get = async (url) => Buffer.from(next[url.split('/').at(-1)]);
  const rename = fs.renameSync;
  const mock = t.mock.method(fs, 'renameSync', (src, dst) => {
    if (dst === dir && path.dirname(src) === updater.stagingDir) throw new Error('Activation blocked');
    rename(src, dst);
  });
  await assert.rejects(updater.apply('demo', { dir }), /Activation blocked/);
  assert.deepEqual(readActive(), previous);
  mock.mock.restore();
  const backup = path.join(updater.backupDir, 'demo');
  fs.renameSync(dir, backup);
  updater.recover();
  assert.deepEqual(readActive(), previous);
  assert.equal(fs.existsSync(backup), false);

  await updater.apply('demo', { dir });
  fs.mkdirSync(backup);
  updater.recover();
  assert.deepEqual(readActive(), next);
  assert.equal(fs.existsSync(backup), false);
});

test('overlapping requests for the same mod share one update', async (t) => {
  fixture(t);
  const { ModManager } = require('../src/modmanager');
  const manager = new ModManager({ get: (_key, fallback) => fallback });
  const result = { id: 'demo', version: '1.0.1' };
  const apply = t.mock.method(manager.updater, 'apply', async () => result);
  manager.updates.demo = { kind: 'update', version: '1.0.1' };
  const first = manager.updateMod('demo');
  const all = manager.updateAll();
  assert.deepEqual(await Promise.all([first, all]), [result, [result]]);
  assert.equal(apply.mock.callCount(), 1);
});

test('script crash retries respect preferences, cancellation, and the three-retry limit', async (t) => {
  const root = fixture(t);
  const children = [];
  t.mock.method(require('child_process'), 'spawn', () => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter() });
    children.push(child);
    return child;
  });
  t.mock.method(require('child_process'), 'spawnSync', () => ({}));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { ModManager } = require('../src/modmanager');
  const values = new Map();
  const store = { get: (key, fallback) => values.get(key) ?? fallback, set: (key, value) => values.set(key, value) };
  const manager = new ModManager(store);
  manager.manifests.demo = { id: 'demo', type: 'script', dir: root, entry: 'example.ps1', windowsOnly: false };
  const tick = async () => { t.mock.timers.tick(1500); await Promise.resolve(); };
  const crash = () => children.at(-1).emit('exit', 1);
  const disable = async () => {
    store.set('general.restartOnCrash', false);
    manager.cancelRestarts();
  };

  await disable();
  await manager.install('demo');
  crash();
  await tick();
  assert.equal(children.length, 1);
  assert.equal(manager.status.demo, 'failed');
  store.set('general.restartOnCrash', true);

  for (const cancel of [
    () => manager.disable('demo'),
    () => manager.remove('demo'),
    () => manager.pauseAll(),
    disable,
    () => store.set('general.restartOnCrash', false)
  ]) {
    store.set('general.restartOnCrash', true);
    await manager.install('demo');
    crash();
    const count = children.length;
    assert.equal(manager.restartTimers.has('demo'), true);
    await cancel();
    await tick();
    assert.equal(children.length, count);
    assert.equal(manager.restartTimers.has('demo'), false);
    manager.paused = false;
  }

  store.set('general.restartOnCrash', true);
  await manager.install('demo');
  const count = children.length;
  for (let attempt = 0; attempt < 4; attempt++) {
    crash();
    await tick();
  }
  assert.equal(children.length, count + 3);
  assert.equal(manager.status.demo, 'failed');
  assert.equal(manager.restartTimers.has('demo'), false);
});
