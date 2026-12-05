"use strict";
let S = null;

exports.start = async (api, settings) => {
  const { BrowserWindow, screen, globalShortcut, Notification } = api.electron;
  const warn = (m) => (api.warn || api.log)(m);
  const st = { api, running: false, phase: 'focus', left: 0, end: 0, overlays: [] };
  S = st;
  const fmt = (s) => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  const draw = () => {
    if (!st.pill || st.pill.isDestroyed()) return;
    const label = st.phase === 'focus' ? 'Focus' : 'Break';
    st.pill.webContents.executeJavaScript(`document.getElementById('t').textContent=${JSON.stringify(fmt(st.left))};document.getElementById('p').textContent=${JSON.stringify(label)};document.body.className=${JSON.stringify(st.phase)}`).catch(() => {});
  };
  const closeOverlays = () => { for (const w of st.overlays) if (!w.isDestroyed()) w.destroy(); st.overlays = []; };
  const makeOverlays = () => {
    closeOverlays();
    if (!settings.dim || st.phase !== 'focus') return;
    const main = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    for (const d of screen.getAllDisplays()) {
      if (d.id === main.id) continue;
      const w = new BrowserWindow({ x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height, frame: false, transparent: true, focusable: false, skipTaskbar: true, alwaysOnTop: true, resizable: false, show: false, webPreferences: { sandbox: true } });
      w.setIgnoreMouseEvents(true); w.setAlwaysOnTop(true, 'screen-saver');
      w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent('<body style="margin:0;background:rgba(0,0,0,.72)"></body>'));
      w.once('ready-to-show', () => w.showInactive());
      st.overlays.push(w);
    }
  };
  const begin = (phase) => {
    st.phase = phase; st.left = (phase === 'focus' ? Number(settings.focusMin) || 25 : Number(settings.breakMin) || 5) * 60;
    st.end = Date.now() + st.left * 1000;   // counted against the clock, so it stays right after sleep or a busy PC
    makeOverlays(); draw();
  };
  const start = () => {
    const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    st.pill = new BrowserWindow({ width: 150, height: 44, x: Math.round(wa.x + wa.width / 2 - 75), y: wa.y + 12, frame: false, transparent: true, skipTaskbar: true, alwaysOnTop: true, resizable: false, focusable: false, show: false, webPreferences: { sandbox: true } });
    st.pill.setAlwaysOnTop(true, 'screen-saver');
    const html = '<body style="margin:0;-webkit-app-region:drag;font:600 13px Segoe UI,sans-serif;color:#e8eaee"><div id="b" style="display:flex;gap:10px;align-items:center;justify-content:center;height:40px;margin:2px;border-radius:22px;background:#15181d;border:1px solid #2f343d;box-shadow:0 4px 14px rgba(0,0,0,.4)"><span id="p" style="color:#00aaff"></span><span id="t" style="font-variant-numeric:tabular-nums;font-size:16px"></span></div><style>body.break #p{color:#3ddc97}</style></body>';
    st.pill.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    begin('focus');   // set the time before the first tick, so a slow start cannot skip straight to the break
    st.pill.once('ready-to-show', () => { if (st.pill && !st.pill.isDestroyed()) { st.pill.showInactive(); draw(); } });
    st.running = true;
    st.timer = setInterval(() => {
      st.left = Math.max(0, Math.round((st.end - Date.now()) / 1000));
      if (st.left <= 0) {
        const next = st.phase === 'focus' ? 'break' : 'focus';
        try { new Notification({ title: next === 'break' ? 'Time for a break' : 'Back to focus', body: next === 'break' ? 'Well done. Rest a little.' : 'Break is over.' }).show(); } catch (e) { /* ignore */ }
        begin(next);
      } else draw();
    }, 1000);
  };
  const stop = () => { clearInterval(st.timer); st.running = false; closeOverlays(); if (st.pill && !st.pill.isDestroyed()) st.pill.destroy(); st.pill = null; };
  st.stopAll = stop;
  {
    const key = settings.hotkey === undefined ? 'Control+Alt+F' : settings.hotkey;
    if (key) {
      try { if (globalShortcut.register(key, () => (st.running ? stop() : start()))) st.hotkey = key; else warn(`Hotkey ${key} is taken by another app`); }
      catch (e) { warn('Hotkey is not valid: ' + key); }
    }
  }
  return st;
};

exports.stop = async () => {
  if (!S) return;
  S.stopAll();
  if (S.hotkey) try { S.api.electron.globalShortcut.unregister(S.hotkey); } catch (e) { /* ignore */ }
  S = null;
};
