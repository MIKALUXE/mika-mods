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

const MIC = `Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume { int f(); int g(); int h(); int i(); int j(); int k(); int l(); int m(); int n(); int o(); int p();
 int SetMute([MarshalAs(UnmanagedType.Bool)] bool b, Guid c); int GetMute(out bool b); }
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice d); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator {}
public class Mic { public static string Toggle() {
 var e = new MMDeviceEnumerator() as IMMDeviceEnumerator; IMMDevice d; e.GetDefaultAudioEndpoint(1, 1, out d);
 Guid iid = typeof(IAudioEndpointVolume).GUID; object o; d.Activate(ref iid, 23, IntPtr.Zero, out o);
 var v = (IAudioEndpointVolume)o; bool m; v.GetMute(out m); v.SetMute(!m, Guid.Empty); return m ? "live" : "muted"; } }
"@
[Mic]::Toggle()`;
const SPEAKER = `Add-Type -TypeDefinition @"
using System.Runtime.InteropServices;
public class K { [DllImport("user32.dll")] public static extern void keybd_event(byte v, byte s, int f, int e); }
"@
[K]::keybd_event(0xAD,0,0,0); [K]::keybd_event(0xAD,0,2,0)`;

exports.start = async (api, settings) => {
  const { globalShortcut } = api.electron;
  const st = { api, keys: [] };
  S = st;
  const reg = (key, fn) => { if (!key) return; try { if (globalShortcut.register(key, fn)) st.keys.push(key); else api.log('Hotkey is taken: ' + key); } catch (e) { api.log('Invalid hotkey ' + key + ': ' + e.message); } };
  reg(settings.hotkey || 'Alt+M', async () => {
    const r = await ps(MIC);
    if (/muted/.test(r)) toast(api, 'Microphone muted'); else if (/live/.test(r)) toast(api, 'Microphone on'); else api.log('Mic toggle failed: ' + r.slice(0, 200));
  });
  reg(settings.speakerKey, async () => { await ps(SPEAKER); toast(api, 'Speakers toggled'); });
  return st;
};

exports.stop = async () => {
  if (!S) return;
  for (const k of S.keys) try { S.api.electron.globalShortcut.unregister(k); } catch (e) { /* ignore */ }
  S = null;
};
