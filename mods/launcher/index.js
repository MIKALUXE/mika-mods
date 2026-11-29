"use strict";
const path = require('path');
const fs = require('fs');
let S = null;

function scan(dir, depth, out) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const e of list) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth > 0) scan(p, depth - 1, out); }
    else if (/\.(lnk|exe|url)$/i.test(e.name)) out.push({ kind: 'app', name: e.name.replace(/\.(lnk|exe|url)$/i, ''), path: p });
  }
}
function scanFolder(dir, out) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const e of list.slice(0, 2000)) out.push({ kind: e.isDirectory() ? 'folder' : 'file', name: e.name, path: path.join(dir, e.name) });
}

exports.start = async (api, settings) => {
  const { BrowserWindow, ipcMain, screen, globalShortcut, shell } = api.electron;
  const st = { api, handlers: [], index: [], usage: {} };
  S = st;
  const usageFile = path.join(api.dataDir, 'usage.json');
  try { st.usage = JSON.parse(fs.readFileSync(usageFile, 'utf8')); } catch (e) { /* new */ }
  const build = () => {
    const out = [];
    for (const d of [path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft\\Windows\\Start Menu\\Programs'), path.join(process.env.APPDATA || '', 'Microsoft\\Windows\\Start Menu\\Programs')]) scan(d, 3, out);
    for (const f of String(settings.folders || '').split(';').map((s) => s.trim()).filter(Boolean)) scanFolder(f, out);
    st.index = out;
  };
  build(); st.refresh = setInterval(build, 10 * 60 * 1000);

  ipcMain.handle('launch:query', (_e, q) => {
    q = String(q || '').trim().toLowerCase();
    const items = [...st.index];
    try { for (const m of api.mods.list()) items.push({ kind: 'mod', name: (m.enabled ? 'Turn off ' : 'Turn on ') + m.name, path: m.id, enabled: m.enabled }); } catch (e) { /* none */ }
    const score = (it) => {
      const n = it.name.toLowerCase(); const u = (st.usage[it.path] || 0);
      if (!q) return u ? 100 + u : -1;
      const i = n.indexOf(q);
      if (i === 0) return 1000 + u; if (i > 0) return 500 - i + u;
      let k = 0; for (const c of n) if (c === q[k]) k++; return k === q.length ? 100 + u : -1;
    };
    const res = items.map((it) => ({ it, s: score(it) })).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s).slice(0, 8).map((x) => x.it);
    if (/^(https?:\/\/|www\.)\S+$/i.test(q)) res.unshift({ kind: 'url', name: 'Open ' + q, path: q.startsWith('www') ? 'https://' + q : q });
    return res;
  });
  ipcMain.handle('launch:run', async (_e, it) => {
    if (!it) return;
    st.win.hide();
    st.usage[it.path] = (st.usage[it.path] || 0) + 1;
    try { fs.writeFileSync(usageFile, JSON.stringify(st.usage)); } catch (e) { /* ignore */ }
    if (it.kind === 'mod') { it.enabled ? await api.mods.disable(it.path) : await api.mods.enable(it.path); }
    else if (it.kind === 'url') shell.openExternal(it.path);
    else shell.openPath(it.path);
  });
  ipcMain.on('launch:close', () => st.win.hide());
  st.handlers.push('launch:query', 'launch:run', 'launch:close');

  st.win = new BrowserWindow({ width: 560, height: 420, show: false, frame: false, resizable: false, skipTaskbar: true, alwaysOnTop: true,
    backgroundColor: '#15181d', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false } });
  st.win.setAlwaysOnTop(true, 'screen-saver');
  st.win.loadFile(path.join(__dirname, 'popup.html'));
  st.win.on('blur', () => st.win.hide());
  const open = () => {
    if (st.win.isVisible()) return st.win.hide();
    const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    st.win.setPosition(Math.round(wa.x + wa.width / 2 - 280), Math.round(wa.y + wa.height * 0.22));
    st.win.webContents.send('launch:open'); st.win.show(); st.win.focus();
  };
  try { if (!globalShortcut.register(settings.hotkey || 'Alt+Space', open)) api.log('Hotkey is taken: ' + settings.hotkey); st.hotkey = settings.hotkey || 'Alt+Space'; }
  catch (e) { api.log('Invalid hotkey: ' + e.message); }
  return st;
};

exports.stop = async () => {
  if (!S) return;
  const { ipcMain, globalShortcut } = S.api.electron;
  clearInterval(S.refresh);
  ipcMain.removeHandler('launch:query'); ipcMain.removeHandler('launch:run'); ipcMain.removeAllListeners('launch:close');
  if (S.hotkey) try { globalShortcut.unregister(S.hotkey); } catch (e) { /* ignore */ }
  if (S.win && !S.win.isDestroyed()) S.win.destroy();
  S = null;
};
