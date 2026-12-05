"use strict";
const { spawn } = require('child_process');
let S = null;

// Used only when the app has no fast PowerShell session (older MIKA Mods): starts PowerShell for every call.
function ps(script) {
  return new Promise((resolve) => {
    const c = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', script], { windowsHide: true });
    let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
    c.on('close', () => resolve(out.trim())); c.on('error', () => resolve(''));
  });
}

// Compiled once. Bump the class name whenever this code changes, so a running app loads the new one.
const CLASS = 'MikaLayout2';
const INIT = `Add-Type @"
using System; using System.Runtime.InteropServices;
public class ${CLASS} {
 [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L; public int T; public int R; public int B; }
 [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cb; public RECT rcMonitor; public RECT rcWork; public uint flags; }
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
 [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
 [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
 [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
 [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO i);
 [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
 [DllImport("shcore.dll")] static extern int SetProcessDpiAwareness(int v);
 [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int attr, out RECT r, int size);
 static bool dpi = false;
 public static string Snap(string a) {
  if (!dpi) { dpi = true; try { SetProcessDpiAwareness(2); } catch { try { SetProcessDPIAware(); } catch { } } }
  IntPtr h = GetForegroundWindow();
  if (h == IntPtr.Zero) return "none";
  if (a == "full") { ShowWindow(h, 3); return "ok"; }
  ShowWindow(h, 9);
  MONITORINFO mi = new MONITORINFO(); mi.cb = Marshal.SizeOf(typeof(MONITORINFO));
  if (!GetMonitorInfo(MonitorFromWindow(h, 2), ref mi)) return "none";
  RECT s = mi.rcWork; int sw = s.R - s.L; int sh = s.B - s.T;
  int x = s.L; int y = s.T; int w = sw; int hh = sh;
  int hw = sw / 2; int hv = sh / 2;
  switch (a) {
   case "left": w = hw; break;
   case "right": x = s.L + hw; w = sw - hw; break;
   case "top": hh = hv; break;
   case "bottom": y = s.T + hv; hh = sh - hv; break;
   case "tl": w = hw; hh = hv; break;
   case "tr": x = s.L + hw; w = sw - hw; hh = hv; break;
   case "bl": y = s.T + hv; w = hw; hh = sh - hv; break;
   case "br": x = s.L + hw; y = s.T + hv; w = sw - hw; hh = sh - hv; break;
   case "center": w = (int)(sw * 0.6); hh = (int)(sh * 0.7); x = s.L + (sw - w) / 2; y = s.T + (sh - hh) / 2; break;
   default: return "unknown";
  }
  // Windows keeps an invisible resize border around most windows. Grow the frame by that border
  // so the edges you can see meet the screen edges and each other, with no gaps.
  RECT wr; RECT fr;
  if (GetWindowRect(h, out wr) && DwmGetWindowAttribute(h, 9, out fr, Marshal.SizeOf(typeof(RECT))) == 0) {
   int l = fr.L - wr.L; int t = fr.T - wr.T; int r = wr.R - fr.R; int b = wr.B - fr.B;
   if (l >= 0 && l < 24 && t >= 0 && t < 24 && r >= 0 && r < 24 && b >= 0 && b < 24) { x -= l; y -= t; w += l + r; hh += t + b; }
  }
  SetWindowPos(h, IntPtr.Zero, x, y, w, hh, 0x0044);
  return "ok";
 }
}
"@`;

exports.start = async (api, settings) => {
  const { globalShortcut } = api.electron;
  const warn = (m) => (api.warn || api.log)(m);
  const mod = String(settings.mod || 'Control+Alt').replace(/\+\s*$/, '');
  const st = { keys: [], api };
  S = st;
  const sh = api.shell ? api.shell(INIT) : null;
  if (sh && sh.warm) sh.warm();
  const snap = async (action) => {
    const cmd = `[${CLASS}]::Snap('${action}')`;
    const out = sh ? await sh.run(cmd) : await ps(INIT + '\n' + cmd);
    if (out && !/^(ok|none)$/.test(out.trim())) api.log('Could not move the window: ' + out.slice(0, 200));
  };
  const map = { Left: 'left', Right: 'right', Up: 'top', Down: 'bottom', Return: 'full', C: 'center' };
  if (settings.quarters !== false) Object.assign(map, { U: 'tl', I: 'tr', J: 'bl', K: 'br' });
  const taken = [];
  for (const [k, action] of Object.entries(map)) {
    const key = `${mod}+${k}`;
    try { if (globalShortcut.register(key, () => { snap(action); })) st.keys.push(key); else taken.push(k); }
    catch (e) { warn('Modifier keys are not valid: ' + mod); break; }
  }
  if (taken.length) warn(`Taken by another app: ${mod}+${taken.join(', ')}`);
  return st;
};

exports.stop = async () => {
  if (!S) return;
  const { globalShortcut } = S.api.electron;
  for (const k of S.keys) try { globalShortcut.unregister(k); } catch (e) { /* ignore */ }
  S = null;
};
