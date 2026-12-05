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

// Compiled once per app run. Bump the namespace whenever this code changes, so a running app loads the new one.
const NS = 'MikaMic1';
const INIT = `Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
namespace ${NS} {
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume { int f(); int g(); int h(); int i(); int j(); int k(); int l(); int m(); int n(); int o(); int p();
 int SetMute([MarshalAs(UnmanagedType.Bool)] bool b, Guid c); int GetMute(out bool b); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice d); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}
public class Audio {
 static IAudioEndpointVolume Endpoint(int flow, int role) {
  try {
   var e = new MMDeviceEnumerator() as IMMDeviceEnumerator; IMMDevice d;
   e.GetDefaultAudioEndpoint(flow, role, out d);
   if (d == null) return null;
   Guid iid = typeof(IAudioEndpointVolume).GUID; object o; d.Activate(ref iid, 23, IntPtr.Zero, out o);
   return o as IAudioEndpointVolume;
  } catch { return null; }
 }
 // flow: 0 = speakers, 1 = microphone. Calls and meetings can use a different default device
 // (role 2) than everything else (role 1), so both are set to the same state.
 public static string Toggle(int flow) {
  var v = Endpoint(flow, 1); if (v == null) return "none";
  bool m; v.GetMute(out m); v.SetMute(!m, Guid.Empty);
  try { var c = Endpoint(flow, 2); if (c != null) c.SetMute(!m, Guid.Empty); } catch { }
  return m ? "live" : "muted";
 }
}
}
"@`;

exports.start = async (api, settings) => {
  const { globalShortcut } = api.electron;
  const warn = (m) => (api.warn || api.log)(m);
  const st = { api, keys: [] };
  S = st;
  const sh = api.shell ? api.shell(INIT) : null;
  if (sh && sh.warm) sh.warm();
  const run = (cmd) => (sh ? sh.run(cmd) : ps(INIT + '\n' + cmd));
  const reg = (key, fn) => {
    if (!key) return;
    try { if (globalShortcut.register(key, fn)) st.keys.push(key); else warn(`Hotkey ${key} is taken by another app`); }
    catch (e) { warn('Hotkey is not valid: ' + key); }
  };
  reg(settings.hotkey === undefined ? 'Control+Alt+M' : settings.hotkey, async () => {
    const r = await run(`[${NS}.Audio]::Toggle(1)`);
    if (/muted/.test(r)) toast(api, 'Microphone muted'); else if (/live/.test(r)) toast(api, 'Microphone on');
    else if (/none/.test(r)) toast(api, 'No microphone found'); else api.log('Mic toggle failed: ' + r.slice(0, 200));
  });
  reg(settings.speakerKey, async () => {
    const r = await run(`[${NS}.Audio]::Toggle(0)`);
    if (/muted/.test(r)) toast(api, 'Speakers muted'); else if (/live/.test(r)) toast(api, 'Speakers on');
    else api.log('Speaker toggle failed: ' + r.slice(0, 200));
  });
  return st;
};

exports.stop = async () => {
  if (!S) return;
  for (const k of S.keys) try { S.api.electron.globalShortcut.unregister(k); } catch (e) { /* ignore */ }
  S = null;
};
