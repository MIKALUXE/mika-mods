"use strict";
const { spawn } = require('child_process');
let S = null;

function ps(script) {
  return new Promise((resolve) => {
    const c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', script], { windowsHide: true });
    let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
    c.on('close', () => resolve(out.trim())); c.on('error', () => resolve(''));
  });
}

function toast(api, text) {
  const { BrowserWindow, screen } = api.electron;
  const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const w = new BrowserWindow({ width: 260, height: 56, x: Math.round(wa.x + wa.width / 2 - 130), y: wa.y + 40, frame: false, transparent: true,
    focusable: false, skipTaskbar: true, alwaysOnTop: true, resizable: false, show: false, webPreferences: { sandbox: true } });
  w.setIgnoreMouseEvents(true); w.setAlwaysOnTop(true, 'screen-saver');
  const html = '<body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;font:600 14px Segoe UI,sans-serif;color:#e8eaee"><div style="padding:12px 22px;border-radius:24px;background:#15181d;border:1px solid #2f343d;box-shadow:0 4px 14px rgba(0,0,0,.4)">' + String(text).replace(/[<>&]/g, '') + '</div></body>';
  w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  w.once('ready-to-show', () => { w.showInactive(); setTimeout(() => { if (!w.isDestroyed()) w.destroy(); }, 1400); });
}

const SCRIPT = `Add-Type @"
using System; using System.Runtime.InteropServices;
public class P {
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
 [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
}
"@
$h = [P]::GetForegroundWindow()
$top = ([P]::GetWindowLong($h, -20) -band 0x8) -ne 0
if ($top) { [P]::SetWindowPos($h, [IntPtr]::new(-2), 0,0,0,0, 0x0003) | Out-Null; 'unpinned' }
else { [P]::SetWindowPos($h, [IntPtr]::new(-1), 0,0,0,0, 0x0003) | Out-Null; 'pinned' }`;

exports.start = async (api, settings) => {
  const { globalShortcut } = api.electron;
  const st = { api };
  S = st;
  try {
    const key = settings.hotkey || 'Control+Alt+T';
    if (globalShortcut.register(key, async () => { const r = await ps(SCRIPT); if (/unpinned/.test(r)) toast(api, 'Window unpinned'); else if (/pinned/.test(r)) toast(api, 'Window pinned on top'); else api.log('Pin failed: ' + r.slice(0, 200)); })) st.key = key;
    else api.log('Hotkey is taken: ' + key);
  } catch (e) { api.log('Invalid hotkey: ' + e.message); }
  return st;
};

exports.stop = async () => { if (S && S.key) try { S.api.electron.globalShortcut.unregister(S.key); } catch (e) { /* ignore */ } S = null; };
