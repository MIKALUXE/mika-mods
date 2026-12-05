const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { HistoryStore, classify } = require('../mods/clipboard/store');

function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mika-clip-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function clock() { let n = 1_700_000_000_000; const f = () => n; f.add = (ms) => { n += ms; }; return f; }
const img = (hash, size = 100) => ({ png: Buffer.alloc(size, 1), thumb: Buffer.alloc(10, 2), hash, width: 800, height: 600 });

test('text is deduplicated and bumped to the top', (t) => {
  const s = new HistoryStore({ dir: tmp(t), now: clock() });
  s.load();
  s.addText('one'); s.addText('two'); s.addText('one');
  assert.deepEqual(s.items.map((x) => x.text), ['one', 'two']);
});

test('pins survive limits and clear, unpinned do not', (t) => {
  const s = new HistoryStore({ dir: tmp(t), now: clock() });
  s.load();
  const keep = s.addText('keep me');
  s.togglePin(keep.id);
  for (let i = 0; i < 10; i++) s.addText('item ' + i);
  s.prune({ maxItems: 3 });
  assert.equal(s.items.filter((x) => !x.pinned).length, 3);
  assert.ok(s.get(keep.id));
  s.clear();
  assert.deepEqual(s.items.map((x) => x.text), ['keep me']);
  s.clear({ keepPinned: false });
  assert.equal(s.items.length, 0);
});

test('age limit removes old unpinned items only', (t) => {
  const now = clock();
  const s = new HistoryStore({ dir: tmp(t), now });
  s.load();
  const old = s.addText('old pinned'); s.togglePin(old.id);
  s.addText('old plain');
  now.add(40 * 86400000);
  s.addText('fresh');
  s.prune({ maxItems: 100, keepDays: 30 });
  assert.deepEqual(s.items.map((x) => x.text).sort(), ['fresh', 'old pinned']);
});

test('images are stored as files, removed with the item, and size limit evicts oldest', (t) => {
  const dir = tmp(t);
  const s = new HistoryStore({ dir, now: clock() });
  s.load();
  const a = s.addImage(img('a', 1000));
  const b = s.addImage(img('b', 1000));
  assert.ok(fs.existsSync(s.imgPath(a.id)) && fs.existsSync(s.thumbPath(a.id)));
  assert.equal(s.addImage(img('b')).id, b.id, 'same hash is the same item');
  s.prune({ maxItems: 100, maxBytes: 1500 });
  assert.equal(s.items.length, 1);
  assert.equal(s.items[0].id, b.id);
  assert.ok(!fs.existsSync(s.imgPath(a.id)) && !fs.existsSync(s.thumbPath(a.id)));
});

test('history survives a restart, and v1 string history is migrated', (t) => {
  const dir = tmp(t);
  const s = new HistoryStore({ dir, now: clock() });
  s.load();
  s.addText('persisted'); s.addImage(img('x'));
  s.save();
  const s2 = new HistoryStore({ dir });
  s2.load();
  assert.equal(s2.items.length, 2);

  const old = tmp(t);
  fs.writeFileSync(path.join(old, 'history.json'), JSON.stringify(['newest', 'older']));
  const s3 = new HistoryStore({ dir: old });
  s3.load();
  assert.deepEqual(s3.items.map((x) => x.text), ['newest', 'older']);
});

test('persist off writes nothing and wipes leftovers', (t) => {
  const dir = tmp(t);
  const s = new HistoryStore({ dir, now: clock() });
  s.load(); s.addText('secret'); s.addImage(img('i')); s.save();
  const s2 = new HistoryStore({ dir, persist: false });
  s2.load();
  assert.equal(s2.items.length, 0);
  s2.addText('memory only'); s2.save();
  assert.ok(!fs.existsSync(path.join(dir, 'history.json')));
});

test('query matches every word, filters by kind, lists pins first', (t) => {
  const s = new HistoryStore({ dir: tmp(t), now: clock() });
  s.load();
  s.addText('https://example.com/docs');
  const p = s.addText('meeting notes about invoices'); s.togglePin(p.id);
  s.addText('invoice #42 for the meeting');
  s.addImage(img('z'));
  assert.equal(s.query('meeting invoice').total, 2);
  assert.equal(s.query('meeting').items[0].id, p.id);
  assert.equal(s.query('', 'link').total, 1);
  assert.equal(s.query('', 'image').total, 1);
  assert.equal(s.query('', 'pinned').total, 1);
  assert.deepEqual(s.counts(), { all: 4, text: 3, image: 1, link: 1, pinned: 1 });
});

test('classify tags only short single-line values', () => {
  assert.equal(classify('https://a.co/x'), 'link');
  assert.equal(classify('#00aaff'), 'color');
  assert.equal(classify('me@site.com'), 'email');
  assert.equal(classify('C:\\Users\\me\\file.txt'), 'path');
  assert.equal(classify('hello world'), '');
  assert.equal(classify('https://a.co\nmore'), '');
});

// ---- Mod wiring with a fake Electron ----
test('mod captures text and images, skips excluded copies, pastes on pick', async (t) => {
  const dir = tmp(t);
  const handlers = {}; const invokes = {}; const shortcuts = {};
  const clip = { text: '', image: null, formats: [], buffers: {}, written: [] };
  const fakeImage = (key, w = 4, h = 4) => ({ key, isEmpty: () => false, getSize: () => ({ width: w, height: h }), toBitmap: () => Buffer.from(key), toPNG: () => Buffer.from('png-' + key), resize() { return this; } });
  const electron = {
    clipboard: {
      readText: () => clip.text, availableFormats: () => clip.formats, readImage: () => clip.image || { isEmpty: () => true },
      readBuffer: (f) => clip.buffers[f] || Buffer.alloc(0),
      writeText: (x) => { clip.text = x; clip.written.push(['text', x]); },
      writeImage: (i) => { clip.image = i; clip.written.push(['image', i]); }
    },
    ipcMain: { on: (c, f) => { handlers[c] = f; }, removeListener: (c) => { delete handlers[c]; }, handle: (c, f) => { invokes[c] = f; }, removeHandler: (c) => { delete invokes[c]; } },
    globalShortcut: { register: (k, f) => { shortcuts[k] = f; return true; }, unregister: (k) => { delete shortcuts[k]; } },
    screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) },
    nativeImage: { createFromPath: () => fakeImage('restored') },
    BrowserWindow: class { constructor() { this.shown = false; this.webContents = { send() {} }; } setAlwaysOnTop() {} loadFile() {} on() {} isVisible() { return this.shown; } isDestroyed() { return false; } hide() { this.shown = false; } show() { this.shown = true; } focus() {} setPosition() {} destroy() {} }
  };
  let pasted = 0;
  const api = { electron, dataDir: dir, log() {}, paste: () => { pasted++; } };
  const mod = require('../mods/clipboard/index.js');
  const settings = { hotkey: 'Ctrl+Shift+V', maxItems: 500, persist: true, keepDays: 30, saveImages: true, maxImageMB: 25, maxTextKB: 1, maxStorageMB: 500, skipSensitive: true };
  const timers = [];
  const realSet = global.setTimeout;
  global.setTimeout = (fn, ms) => { const h = { fn, ms }; timers.push(h); return h; };
  global.clearTimeout = () => {};
  t.after(() => { global.setTimeout = realSet; global.clearTimeout = clearTimeout; });
  const st = await mod.start(api, settings);
  const tick = () => { const i = timers.findIndex((x) => x.ms === 600); const [h] = timers.splice(i, 1); h.fn(); };
  assert.ok(shortcuts['Ctrl+Shift+V']);

  clip.text = 'hello'; tick();
  clip.text = 'x'.repeat(2000); tick();                 // over the 1 KB text limit
  clip.text = 'from password manager'; clip.buffers.ExcludeClipboardContentFromMonitorProcessing = Buffer.from([1]); tick();
  delete clip.buffers.ExcludeClipboardContentFromMonitorProcessing;
  clip.text = ''; clip.image = fakeImage('shot1'); clip.formats = ['image/png']; tick();
  tick(); // same image again: no duplicate
  assert.deepEqual(st.store.items.map((x) => x.type), ['image', 'text']);

  const list = await invokes['clip:query']({}, '', 'all');
  assert.equal(list.total, 2);
  assert.ok(list.items[0].thumb.startsWith('file://'));

  handlers['clip:pick']({}, st.store.items[1].id, 'line'); // text
  assert.equal(clip.written.at(-1)[1], 'hello');
  for (const x of timers.filter((y) => y.ms === 80)) { timers.splice(timers.indexOf(x), 1); x.fn(); }
  assert.equal(pasted, 1);

  handlers['clip:pick']({}, st.store.items.find((x) => x.type === 'image').id, 'copy'); // image, copy only
  assert.equal(clip.written.at(-1)[0], 'image');
  clip.image = fakeImage('restored'); clip.text = ''; tick(); // our own write must not be re-captured
  assert.equal(st.store.items.filter((x) => x.type === 'image').length, 1);
  assert.equal(timers.filter((x) => x.ms === 80).length, 0);
  assert.equal(pasted, 1, 'copy mode does not paste');

  await mod.onSettings(st, { ...settings, hotkey: 'Ctrl+Alt+V' });
  assert.ok(shortcuts['Ctrl+Alt+V'] && !shortcuts['Ctrl+Shift+V']);
  await mod.stop();
  assert.equal(Object.keys(shortcuts).length, 0);
  assert.equal(Object.keys(invokes).length, 0);
});
