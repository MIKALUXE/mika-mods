# expander.ps1 (MIKA Mods) - types your snippets when you type their shortcut, in any app.
param([string]$Config = "")

$cfg = $null
if ($Config -and (Test-Path $Config)) { try { $cfg = Get-Content $Config -Raw | ConvertFrom-Json } catch {} }

Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

public static class Expander {
  delegate IntPtr HookProc(int code, IntPtr wParam, IntPtr lParam);
  [StructLayout(LayoutKind.Sequential)] struct KBD { public uint vk; public uint scan; public uint flags; public uint time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public KI ki; public long pad; }
  [StructLayout(LayoutKind.Sequential)] struct KI { public ushort vk; public ushort scan; public uint flags; public uint time; public IntPtr extra; }

  [DllImport("user32.dll")] static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr mod, uint tid);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr h, int code, IntPtr w, IntPtr l);
  [DllImport("kernel32.dll")] static extern IntPtr GetModuleHandle(string n);
  [DllImport("user32.dll")] static extern short GetKeyState(int vk);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [DllImport("user32.dll")] static extern bool GetKeyboardState(byte[] s);
  [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint t);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern int ToUnicodeEx(uint vk, uint sc, byte[] ks, StringBuilder buf, int n, uint fl, IntPtr layout);
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] i, int size);

  static HookProc proc;
  static Dictionary<string, string> map = new Dictionary<string, string>();
  static StringBuilder buf = new StringBuilder();
  static int maxLen = 0;
  static volatile bool busy = false;
  static IntPtr lastWindow = IntPtr.Zero;

  public static void Add(string key, string text) { if (!string.IsNullOrEmpty(key)) { map[key] = text ?? ""; if (key.Length > maxLen) maxLen = key.Length; } }
  public static int Count { get { return map.Count; } }

  public static void Run() {
    proc = Callback;
    IntPtr hook = SetWindowsHookEx(13, proc, GetModuleHandle(Process.GetCurrentProcess().MainModule.ModuleName), 0);
    if (hook == IntPtr.Zero) throw new Exception("Could not install keyboard hook");
    Application.Run();
  }

  static IntPtr Callback(int code, IntPtr w, IntPtr l) {
    try {
      if (code >= 0 && !busy && ((int)w == 0x100 || (int)w == 0x104)) {
        KBD k = (KBD)Marshal.PtrToStructure(l, typeof(KBD));
        if ((k.flags & 0x10) == 0) Handle(k);   // ignore keys we injected ourselves
      }
    } catch { }
    return CallNextHookEx(IntPtr.Zero, code, w, l);
  }

  static void Handle(KBD k) {
    uint vk = k.vk;
    if (vk == 0x10 || vk == 0xA0 || vk == 0xA1 || vk == 0x14) return;           // shift, caps
    // GetAsyncKeyState gives the real state of the keys right now (GetKeyState can lag inside a hook).
    bool ctrl = (GetAsyncKeyState(0x11) & 0x8000) != 0, alt = (GetAsyncKeyState(0x12) & 0x8000) != 0, shift = (GetAsyncKeyState(0x10) & 0x8000) != 0;
    if (ctrl || alt) { buf.Length = 0; return; }
    // Typing continues in another window: what was typed before does not count.
    IntPtr fg = GetForegroundWindow();
    if (fg != lastWindow) { lastWindow = fg; buf.Length = 0; }
    if (vk == 0x08) { if (buf.Length > 0) buf.Length--; return; }                // backspace
    byte[] ks = new byte[256];
    if (!GetKeyboardState(ks)) return;
    ks[0x10] = (byte)(shift ? 0x80 : 0);
    if ((GetKeyState(0x14) & 1) != 0) ks[0x14] = 1;
    uint pid; uint tid = GetWindowThreadProcessId(fg, out pid);
    StringBuilder sb = new StringBuilder(8);
    // Flag 4: only look the key up, do not disturb accent ("dead") keys the user is in the middle of typing.
    int n = ToUnicodeEx(vk, k.scan, ks, sb, sb.Capacity, 4, GetKeyboardLayout(tid));
    if (n < 1 || char.IsControl(sb[0])) { buf.Length = 0; return; }
    buf.Append(sb.ToString(0, 1));
    if (buf.Length > maxLen + 4) buf.Remove(0, buf.Length - maxLen);
    string s = buf.ToString();
    foreach (var kv in map) {
      if (s.EndsWith(kv.Key, StringComparison.Ordinal)) {
        buf.Length = 0;
        string key = kv.Key, text = kv.Value;
        busy = true;
        var t = new Thread(() => Expand(key, text));
        t.SetApartmentState(ApartmentState.STA); t.IsBackground = true; t.Start();
        return;
      }
    }
  }

  static void Key(ushort vk, bool up) {
    INPUT[] i = new INPUT[1];
    i[0].type = 1; i[0].ki.vk = vk; i[0].ki.flags = up ? 2u : 0u;
    SendInput(1, i, Marshal.SizeOf(typeof(INPUT)));
  }

  static void Expand(string key, string text) {
    try {
      Thread.Sleep(40);
      for (int i = 0; i < key.Length; i++) { Key(0x08, false); Key(0x08, true); }
      Thread.Sleep(30);
      IDataObject old = null;
      try { old = Clipboard.GetDataObject(); } catch { }
      // Marked so clipboard history tools (Windows' own and MIKA Mods') do not record every snippet.
      DataObject data = new DataObject();
      data.SetData(DataFormats.UnicodeText, true, text);
      data.SetData("ExcludeClipboardContentFromMonitorProcessing", false, new System.IO.MemoryStream(new byte[] { 1, 0, 0, 0 }));
      data.SetData("CanIncludeInClipboardHistory", false, new System.IO.MemoryStream(new byte[] { 0, 0, 0, 0 }));
      for (int a = 0; a < 5; a++) { try { Clipboard.SetDataObject(data, true); break; } catch { Thread.Sleep(30); } }
      Thread.Sleep(30);
      Key(0x11, false); Key(0x56, false); Key(0x56, true); Key(0x11, true);
      Thread.Sleep(250);
      if (old != null) { try { Clipboard.SetDataObject(old, true); } catch { } }
    } catch { }
    finally { busy = false; }
  }
}
"@

if ($cfg -and $cfg.snippets) {
  foreach ($s in $cfg.snippets) { [Expander]::Add([string]$s.key, [string]$s.text) }
}
if ([Expander]::Count -eq 0) { Write-Output "No snippets yet. Add some in the mod's settings." }
else { Write-Output ("Watching for {0} snippet(s)." -f [Expander]::Count) }
[Expander]::Run()
