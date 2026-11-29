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

function script(action) {
  return `Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System; using System.Runtime.InteropServices;
public class W { 
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
 [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
}
"@
$h = [W]::GetForegroundWindow()
$s = [System.Windows.Forms.Screen]::FromHandle($h).WorkingArea
$x=$s.X; $y=$s.Y; $w=$s.Width; $hh=$s.Height; $a='${action}'
[W]::ShowWindow($h, 9) | Out-Null
switch ($a) {
 'left'   { $w=[int]($s.Width/2) }
 'right'  { $x=$s.X+[int]($s.Width/2); $w=[int]($s.Width/2) }
 'top'    { $hh=[int]($s.Height/2) }
 'bottom' { $y=$s.Y+[int]($s.Height/2); $hh=[int]($s.Height/2) }
 'full'   { [W]::ShowWindow($h, 3) | Out-Null; exit }
 'center' { $w=[int]($s.Width*0.6); $hh=[int]($s.Height*0.7); $x=$s.X+[int](($s.Width-$w)/2); $y=$s.Y+[int](($s.Height-$hh)/2) }
}
[W]::SetWindowPos($h, [IntPtr]::Zero, $x, $y, $w, $hh, 0x0044) | Out-Null`;
}

exports.start = async (api, settings) => {
  const { globalShortcut } = api.electron;
  const mod = settings.mod || 'Control+Alt';
  const st = { keys: [] };
  S = st;
  const map = { Left: 'left', Right: 'right', Up: 'top', Down: 'bottom', Return: 'full', C: 'center' };
  for (const [k, action] of Object.entries(map)) {
    const key = `${mod}+${k}`;
    try { if (globalShortcut.register(key, () => { ps(script(action)); })) st.keys.push(key); else api.log('Hotkey is taken: ' + key); }
    catch (e) { api.log('Invalid hotkey ' + key + ': ' + e.message); }
  }
  return st;
};

exports.stop = async () => {
  if (!S) return;
  const { globalShortcut } = require('electron');
  for (const k of S.keys) try { globalShortcut.unregister(k); } catch (e) { /* ignore */ }
  S = null;
};
