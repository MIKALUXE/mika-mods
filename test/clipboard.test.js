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
  assert.deepEqual(s.counts(), { all: 4, text: 3, image: 1, files: 0, link: 1, pinned: 1 });
});

test('classify tags only short single-line values', () => {
  assert.equal(classify('https://a.co/x'), 'link');
  assert.equal(classify('#00aaff'), 'color');
  assert.equal(classify('me@site.com'), 'email');
  assert.equal(classify('C:\\Users\\me\\file.txt'), 'path');
  assert.equal(classify('hello world'), '');
  assert.equal(classify('https://a.co\nmore'), '');
});

test('formatting is kept with the text, and copied files are remembered as a list', (t) => {
  const s = new HistoryStore({ dir: tmp(t), now: clock() });
  s.load();
  const a = s.addText('Total: 42', '<b>Total:</b> 42');
  assert.equal(a.html, '<b>Total:</b> 42');
  assert.equal(s.addText('Total: 42').id, a.id, 'same text is the same item');
  assert.equal(a.html, undefined, 'copied again as plain text: the old formatting is not kept');
  const f = s.addFiles(['C:\\Quotes\\rfq.xlsx', 'C:\\Quotes\\drawing.pdf', 'C:\\Quotes\\rfq.xlsx']);
  assert.deepEqual(f.paths, ['C:\\Quotes\\rfq.xlsx', 'C:\\Quotes\\drawing.pdf']);
  assert.equal(s.addFiles(['C:\\Quotes\\rfq.xlsx', 'C:\\Quotes\\drawing.pdf']).id, f.id);
  assert.equal(s.addFiles([]), null);
  assert.equal(s.query('drawing').total, 1);
  assert.equal(s.query('', 'files').total, 1);
  assert.equal(s.query('', 'text').total, 1);
  assert.equal(s.counts().files, 1);
});

test('saved history can be encrypted, and an older plain file is still read', (t) => {
  const dir = tmp(t);
  const codec = { encode: (text) => Buffer.from('ENC' + Buffer.from(text).toString('base64')), decode: (buf) => Buffer.from(buf.toString().slice(3), 'base64').toString() };
  const plain = new HistoryStore({ dir, now: clock() });
  plain.load(); plain.addText('written before encryption'); plain.save();
  const s = new HistoryStore({ dir, now: clock(), codec });
  s.load();
  assert.deepEqual(s.items.map((x) => x.text), ['written before encryption']);
  s.addText('secret note'); s.addFiles(['C:\\a.txt']); s.save();
  const raw = fs.readFileSync(path.join(dir, 'history.json'), 'utf8');
  assert.ok(raw.startsWith('ENC') && !raw.includes('secret note'));
  const again = new HistoryStore({ dir, codec });
  again.load();
  assert.equal(again.items.length, 3);
  again.setCodec(null);   // encryption turned off in settings: the file is rewritten as plain text
  assert.ok(fs.readFileSync(path.join(dir, 'history.json'), 'utf8').includes('secret note'));
});

// ---- Mod wiring with a fake Electron ----
test('mod captures text and images, skips excluded copies, pastes on pick', async (t) => {
  const dir = tmp(t);
  const handlers = {}; const invokes = {}; const shortcuts = {};
  const clip = { text: '', image: null, formats: [], buffers: {}, written: [] };
  const fakeImage = (key, w = 4, h = 4) => ({ key, isEmpty: () => false, getSize: () => ({ width: w, height: h }), toBitmap: () => Buffer.from(key), toPNG: () => Buffer.from('png-' + key), resize() { return this; } });
  const electron = {
    clipboard: {
      readText: () => clip.text, readHTML: () => clip.html || '', availableFormats: () => clip.formats, readImage: () => clip.image || { isEmpty: () => true },
      write: (d) => { clip.text = d.text; clip.written.push(['rich', d.text, d.html]); },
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
  let shellOut = ''; const shellRuns = [];
  const api = { electron, dataDir: dir, log() {}, paste: () => { pasted++; }, shell: () => ({ run: async (cmd) => { shellRuns.push(cmd); return cmd.includes('Get-Clipboard') ? shellOut : ''; } }) };
  const mod = require('../mods/clipboard/index.js');
  const settings = { hotkey: 'Ctrl+Shift+V', maxItems: 500, persist: true, keepDays: 30, saveImages: true, maxImageMB: 25, maxTextKB: 1, maxStorageMB: 500, skipSensitive: true };
  const timers = [];
  const realSet = global.setTimeout;
  const realClear = global.clearTimeout;
  global.setTimeout = (fn, ms) => { const h = { fn, ms }; timers.push(h); return h; };
  global.clearTimeout = () => {};
  t.after(() => { global.setTimeout = realSet; global.clearTimeout = realClear; });
  const st = await mod.start(api, settings);
  const tick = () => { const i = timers.findIndex((x) => x.ms === 600); const [h] = timers.splice(i, 1); h.fn(); };
  assert.ok(shortcuts['Ctrl+Shift+V']);

  clip.text = 'hello'; clip.formats = ['text/plain', 'text/html']; clip.html = '<i>hello</i>'; tick(); clip.formats = [];
  clip.text = 'x'.repeat(2000); tick();                 // over the 1 KB text limit
  clip.text = 'from password manager'; clip.buffers.ExcludeClipboardContentFromMonitorProcessing = Buffer.from([1]); tick();
  delete clip.buffers.ExcludeClipboardContentFromMonitorProcessing;
  clip.text = ''; clip.image = fakeImage('shot1'); clip.formats = ['image/png']; tick();
  tick(); // same image again: no duplicate
  assert.deepEqual(st.store.items.map((x) => x.type), ['image', 'text']);

  const list = await invokes['clip:query']({}, '', 'all');
  assert.equal(list.total, 2);
  assert.ok(list.items[0].thumb.startsWith('file://'));

  handlers['clip:pick']({}, st.store.items[1].id, 'paste'); // text with its formatting
  assert.deepEqual(clip.written.at(-1), ['rich', 'hello', '<i>hello</i>']);
  for (const x of timers.filter((y) => y.ms === 80)) { timers.splice(timers.indexOf(x), 1); x.fn(); }
  handlers['clip:pick']({}, st.store.items[0].id, 'plain'); // same text, formatting dropped
  assert.deepEqual(clip.written.at(-1), ['text', 'hello']);
  assert.equal(pasted, 1);
  for (const x of timers.filter((y) => y.ms === 80)) { timers.splice(timers.indexOf(x), 1); x.fn(); }
  assert.equal(pasted, 2);

  // files copied in Explorer are read through the PowerShell session and pasted back the same way
  clip.text = ''; clip.image = null; clip.formats = ['text/uri-list']; clip.buffers.FileNameW = Buffer.from('C:\\Quotes\\rfq.xlsx\0', 'utf16le');
  shellOut = 'C:\\Quotes\\rfq.xlsx\nC:\\Quotes\\it\'s final.pdf';
  tick(); await new Promise((r) => realSet(r, 5)); tick(); await new Promise((r) => realSet(r, 5));
  const files = st.store.items.filter((x) => x.type === 'files');
  assert.equal(files.length, 1);
  assert.equal(shellRuns.filter((c) => c.includes('Get-Clipboard')).length, 1, 'asked once, not on every tick');
  t.mock.method(fs, 'existsSync', (p) => String(p).startsWith('C:\\Quotes') || false);
  handlers['clip:pick']({}, files[0].id, 'copy');
  await new Promise((r) => realSet(r, 5));
  assert.match(shellRuns.at(-1), /^Set-Clipboard -LiteralPath @\('C:\\Quotes\\rfq\.xlsx','C:\\Quotes\\it''s final\.pdf'\)$/);
  clip.buffers.FileNameW = Buffer.alloc(0); clip.formats = ['image/png'];

  handlers['clip:pick']({}, st.store.items.find((x) => x.type === 'image').id, 'copy'); // image, copy only
  assert.equal(clip.written.at(-1)[0], 'image');
  clip.image = fakeImage('restored'); clip.text = ''; tick(); // our own write must not be re-captured
  assert.equal(st.store.items.filter((x) => x.type === 'image').length, 1);
  assert.equal(timers.filter((x) => x.ms === 80).length, 0);
  assert.equal(pasted, 2, 'copy mode does not paste');

  await mod.onSettings(st, { ...settings, hotkey: 'Ctrl+Alt+V' });
  assert.ok(shortcuts['Ctrl+Alt+V'] && !shortcuts['Ctrl+Shift+V']);
  await mod.stop();
  assert.equal(Object.keys(shortcuts).length, 0);
  assert.equal(Object.keys(invokes).length, 0);
});

// ---- Clipboard strip ----
test('strip boards: cards on a board are copies that never expire, and history ignores them', (t) => {
  const { HistoryStore: Strip } = require('../mods/clipstrip/store');
  const now = clock();
  const dir = tmp(t);
  const s = new Strip({ dir, now });
  s.load();
  const reply = s.addText('Please quote the attached list.');
  const shot = s.addImage(img('pic'));
  const b = s.addBoard('  Supplier replies  ');
  assert.equal(b.name, 'Supplier replies');
  const kept = s.saveTo(reply.id, b.id);
  const keptPic = s.saveTo(shot.id, b.id);
  assert.notEqual(kept.id, reply.id);
  assert.equal(s.saveTo(reply.id, b.id).id, kept.id, 'saving the same card twice keeps one');
  assert.ok(fs.existsSync(s.imgPath(keptPic.id)));
  assert.deepEqual(s.query('', 'all', 60, b.id).items.map((x) => x.id), [kept.id, keptPic.id]);
  assert.equal(s.query('', 'all', 60, '').total, 2, 'history shows only history');
  assert.equal(s.addText('Please quote the attached list.').id, reply.id, 'copying it again goes to history, not the board');
  now.add(90 * 86400000);
  s.prune({ maxItems: 1, keepDays: 30 });
  s.clear({ keepPinned: false });
  assert.equal(s.query('', 'all', 60, '').total, 0);
  assert.equal(s.query('', 'all', 60, b.id).total, 2, 'board cards survive age limits and Clear');
  assert.ok(fs.existsSync(s.imgPath(keptPic.id)) && !fs.existsSync(s.imgPath(shot.id)));
  s.save();
  const again = new Strip({ dir });
  again.load();
  assert.deepEqual(again.boards.map((x) => x.name), ['Supplier replies']);
  assert.equal(again.query('', 'all', 60, b.id).total, 2);
  for (let i = 0; i < 12; i++) again.addBoard('Board ' + i);
  assert.equal(again.boards.length, 9, 'at most nine boards (one per number key)');
  again.removeBoard(b.id);
  assert.equal(again.items.length, 0);
  assert.ok(!fs.existsSync(again.imgPath(keptPic.id)));
});

test('strip: hold and tap walks the cards, letting go pastes; one tap just opens; the queue pastes in copy order', async (t) => {
  const dir = tmp(t);
  const handlers = {}; const invokes = {}; const shortcuts = {}; const sent = [];
  const clip = { text: '', formats: [], written: [] };
  class Win { constructor() { this.shown = false; this.focused = false; this.webContents = { send: (c, d) => sent.push([c, d]), executeJavaScript: async () => {} }; }
    setAlwaysOnTop() {} loadFile() {} loadURL() {} on() {} once() {} setIgnoreMouseEvents() {} isVisible() { return this.shown; } isDestroyed() { return false; }
    hide() { this.shown = false; this.focused = false; } show() { this.shown = true; } showInactive() { this.shown = true; } focus() { this.focused = true; } setBounds() {} destroy() {} }
  const electron = {
    clipboard: { readText: () => clip.text, readHTML: () => '', availableFormats: () => clip.formats, readImage: () => ({ isEmpty: () => true }), readBuffer: () => Buffer.alloc(0),
      writeText: (x) => { clip.text = x; clip.written.push(x); }, write: (d) => { clip.text = d.text; clip.written.push(d.text); }, writeImage() {} },
    ipcMain: { on: (c, f) => { handlers[c] = f; }, removeListener: (c) => { delete handlers[c]; }, handle: (c, f) => { invokes[c] = f; }, removeHandler: (c) => { delete invokes[c]; } },
    globalShortcut: { register: (k, f) => { shortcuts[k] = f; return true; }, unregister: (k) => { delete shortcuts[k]; } },
    screen: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }) },
    nativeImage: { createFromPath: () => ({ isEmpty: () => true }) }, shell: { openPath() {} }, BrowserWindow: Win
  };
  let altDown = true; let pasted = 0;
  const api = { electron, dataDir: dir, log() {}, warn() {}, paste: () => { pasted++; },
    shell: () => ({ run: async (cmd) => (cmd.includes('::Down(') ? (altDown ? '1' : '0') : '') }) };
  const mod = require('../mods/clipstrip/index.js');
  assert.deepEqual(mod.modifierKeys('Control+Alt+Q'), [17, 18]);
  assert.deepEqual(mod.modifierKeys('F9'), []);
  const st = await mod.start(api, { hotkey: 'Alt+`', queueKey: 'Control+Alt+Q', keepDays: 30, maxItems: 500, encrypt: false });
  t.after(() => mod.stop());
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(30);
  assert.equal(st.fastKeys, true);
  const copy = async (text) => { clip.text = text; await wait(560); };
  await copy('first'); await copy('second'); await copy('third');
  assert.deepEqual(st.store.items.map((x) => x.text), ['third', 'second', 'first']);

  // hold Alt, tap three times, let go: the third card is pasted and the strip never took focus
  shortcuts['Alt+`'](); await wait(100); shortcuts['Alt+`'](); await wait(100); shortcuts['Alt+`'](); await wait(100);
  assert.equal(st.win.shown, true); assert.equal(st.win.focused, false);
  assert.deepEqual(sent.filter((x) => x[0] === 'strip:sel').map((x) => x[1]), [1, 2]);
  altDown = false; await wait(250);
  assert.equal(clip.written.at(-1), 'first'); assert.equal(pasted, 1); assert.equal(st.win.shown, false);
  assert.equal(st.store.items[0].text, 'first', 'the pasted card moves to the front');

  // one tap and let go: nothing is pasted, the strip stays open with the keyboard focus
  altDown = true; shortcuts['Alt+`'](); await wait(60); altDown = false; await wait(200);
  assert.equal(st.win.shown, true); assert.equal(st.win.focused, true); assert.equal(pasted, 1);
  assert.ok(sent.some((x) => x[0] === 'strip:mode'));
  handlers['strip:close']();

  // a key that is held down repeats: repeats are not taps
  altDown = true; shortcuts['Alt+`'](); for (let i = 0; i < 5; i++) { await wait(30); shortcuts['Alt+`'](); }
  assert.equal(st.taps, 1);
  handlers['strip:released'](); handlers['strip:close']();

  // paste queue: start, copy three things, paste them back in the same order
  const q = shortcuts['Control+Alt+Q'];
  await q(); assert.equal(st.queue.on, true);
  await copy('MPN-1'); await copy('500'); await copy('0.42');
  assert.equal(st.queue.ids.length, 3);
  await q(); assert.equal(clip.written.at(-1), 'MPN-1');
  await q(); assert.equal(clip.written.at(-1), '500');
  await wait(560); assert.equal(st.queue.ids.length, 1, 'its own pastes do not join the queue');
  await q(); assert.equal(clip.written.at(-1), '0.42');
  assert.equal(st.queue.on, false); assert.equal(pasted, 4);
  st.closePill();
});
