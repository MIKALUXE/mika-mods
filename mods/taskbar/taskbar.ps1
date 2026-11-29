# taskbar.ps1 (MIKA Mods)
# Hides the Windows taskbar. It comes back when you
#   - click the small label at the bottom corner of the screen (stays until you click somewhere else),
#   - left-click at the very bottom edge of the screen, or
#   - press the Windows key (Start menu opens).
# Run:  Start-TaskbarHider.bat     Stop:  Stop-TaskbarHider.bat

param([switch]$Stop, [string]$Config = "")

# ---- Settings come from MIKA Mods (-Config JSON) ----
$cfg = @{}
if ($Config -and (Test-Path $Config)) { try { $cfg = Get-Content $Config -Raw | ConvertFrom-Json } catch {} }
function Cfg($name, $default) { if ($cfg -and $cfg.PSObject.Properties[$name] -and $null -ne $cfg.$name) { return $cfg.$name } else { return $default } }
$LabelCorner  = Cfg 'corner' 'Right'
$LabelWidth   = [int](Cfg 'width' 90)
$LabelHeight  = 12
$LabelOpacity = [double](Cfg 'opacity' 55) / 100.0
$glowName     = Cfg 'glow' 'Cyan'
$LabelGlow    = switch ($glowName) { 'Green' { @(61,220,151) } 'Gold' { @(233,196,106) } 'White' { @(240,240,240) } default { @(0,170,255) } }
$SlideMs      = [int](Cfg 'slideMs' 220)
$ShowLabel    = [bool](Cfg 'showLabel' $true)
# -----------------------------------------------------

Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class W {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c, string t);
  [DllImport("user32.dll")] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string t);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int k);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L; public int T; public int R; public int B; }
}
"@

Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing @"
using System;
using System.Windows.Forms;
public class Pill : Form {
  protected override CreateParams CreateParams {
    get {
      CreateParams cp = base.CreateParams;
      cp.ExStyle |= 0x08000000; // WS_EX_NOACTIVATE (clicking it won't steal focus)
      cp.ExStyle |= 0x00000080; // WS_EX_TOOLWINDOW (no taskbar button, no Alt+Tab entry)
      cp.ExStyle |= 0x00000008; // WS_EX_TOPMOST
      return cp;
    }
  }
  protected override bool ShowWithoutActivation { get { return true; } }
}
"@

[void][W]::SetProcessDPIAware()

function Set-Taskbar([bool]$show) {
  $cmd = if ($show) { 5 } else { 0 }   # SW_SHOW / SW_HIDE
  $main = [W]::FindWindow("Shell_TrayWnd", $null)
  if ($main -ne [IntPtr]::Zero) { [void][W]::ShowWindow($main, $cmd) }
  $s = [IntPtr]::Zero
  while ($true) {
    $s = [W]::FindWindowEx([IntPtr]::Zero, $s, "Shell_SecondaryTrayWnd", $null)
    if ($s -eq [IntPtr]::Zero) { break }
    [void][W]::ShowWindow($s, $cmd)
  }
}

# Show the main taskbar with a slide-up animation (other monitors' taskbars just appear)
function Show-TaskbarAnimated {
  $main = [W]::FindWindow("Shell_TrayWnd", $null)
  if ($SlideMs -le 0 -or $main -eq [IntPtr]::Zero -or $script:normalTop -lt 0) { Set-Taskbar $true; return }
  $screenH = [W]::GetSystemMetrics(1)
  $flags = 0x15   # SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE
  [void][W]::SetWindowPos($main, [IntPtr]::Zero, $script:normalLeft, $screenH, 0, 0, $flags)
  Set-Taskbar $true
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  while ($sw.ElapsedMilliseconds -lt $SlideMs) {
    $p = $sw.ElapsedMilliseconds / $SlideMs
    $e = 1 - [math]::Pow(1 - $p, 3)   # ease-out
    $y = [int]($screenH - ($screenH - $script:normalTop) * $e)
    [void][W]::SetWindowPos($main, [IntPtr]::Zero, $script:normalLeft, $y, 0, 0, $flags)
    Start-Sleep -Milliseconds 8
  }
  [void][W]::SetWindowPos($main, [IntPtr]::Zero, $script:normalLeft, $script:normalTop, 0, 0, $flags)
}

if ($Stop) {
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
    Where-Object { $_.CommandLine -like '*taskbar.ps1*' -and $_.ProcessId -ne $PID } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  Set-Taskbar $true
  exit
}

# Only one copy at a time
$created = $false
$mutex = New-Object System.Threading.Mutex($true, "Local\TaskbarHiderMutex", [ref]$created)
if (-not $created) { exit }

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

function Get-ForegroundInfo {
  $h = [W]::GetForegroundWindow()
  $sb = New-Object System.Text.StringBuilder 256
  [void][W]::GetClassName($h, $sb, 256)
  $procId = 0
  [void][W]::GetWindowThreadProcessId($h, [ref]$procId)
  $name = ""
  try { $name = (Get-Process -Id $procId -ErrorAction Stop).ProcessName } catch {}
  return @{ Class = $sb.ToString(); Proc = $name }
}

$keepProcs   = @("StartMenuExperienceHost", "SearchHost", "SearchApp", "ShellExperienceHost")
$keepClasses = @("Shell_TrayWnd", "TopLevelWindowForOverflowXamlIsland")
$screenW = [W]::GetSystemMetrics(0)   # primary monitor
$screenH = [W]::GetSystemMetrics(1)

# The small clickable label
$script:labelClicked = $false
$pill = New-Object Pill
$pill.FormBorderStyle = "None"
$pill.StartPosition   = "Manual"
$pill.ShowInTaskbar   = $false
$pill.TopMost         = $true
$pill.BackColor       = [System.Drawing.Color]::FromArgb(40, 40, 40)
$pill.Opacity         = $LabelOpacity
$pill.Width           = $LabelWidth
$pill.Height          = $LabelHeight
$pill.Cursor          = [System.Windows.Forms.Cursors]::Hand
if (-not $ShowLabel) { $pill.Opacity = 0.01 }
$x = if ($LabelCorner -eq "Left") { 8 } else { $screenW - $LabelWidth - 8 }
$pill.Location = New-Object System.Drawing.Point($x, ($screenH - $LabelHeight))
$pill.Add_MouseDown({ $script:labelClicked = $true })

# Remember where the taskbar normally sits (for the slide animation)
$script:normalTop = -1
$script:normalLeft = 0
$trayNow = [W]::FindWindow("Shell_TrayWnd", $null)
$rect0 = New-Object W+RECT
if ($trayNow -ne [IntPtr]::Zero -and [W]::GetWindowRect($trayNow, [ref]$rect0) -and $rect0.T -gt ($screenH / 2)) {
  $script:normalTop = $rect0.T
  $script:normalLeft = $rect0.L
}
$hover = 0.0   # 0 = idle, 1 = fully glowing

$shown = $true
$sticky = $false
$pendingHide = $false
$prevLeft = $false
$last = Get-Date
$lastFgCheck = Get-Date "2000-01-01"
$fgKeep = $false

function Hide-Now {
  Set-Taskbar $false
  $script:shown = $false
  $script:sticky = $false
  $script:pendingHide = $false
  $pill.Visible = $true
}

try {
  Set-Taskbar $false
  $shown = $false
  $pill.Show()
  while ($true) {
    Start-Sleep -Milliseconds 40
    [System.Windows.Forms.Application]::DoEvents()
    $now = Get-Date
    $pt = New-Object W+POINT
    [void][W]::GetCursorPos([ref]$pt)
    $winDown  = (([W]::GetAsyncKeyState(0x5B) -band 0x8000) -ne 0) -or (([W]::GetAsyncKeyState(0x5C) -band 0x8000) -ne 0)
    $leftDown = ([W]::GetAsyncKeyState(0x01) -band 0x8000) -ne 0
    $risingClick = $leftDown -and (-not $prevLeft)
    $bottomClick = $risingClick -and ($pt.Y -ge ($screenH - 3))

    if (-not $shown) {
      if ($script:labelClicked -or $winDown -or $bottomClick) {
        $sticky = $script:labelClicked   # label click: stays until you click elsewhere
        $script:labelClicked = $false
        $pill.Visible = $false
        Show-TaskbarAnimated
        $shown = $true
        $pendingHide = $false
        $last = Get-Date
        $hover = 0.0
      } else {
        # Hover glow on the label (smooth fade in/out)
        $overPill = ($pt.X -ge $pill.Left) -and ($pt.X -lt ($pill.Left + $LabelWidth)) -and ($pt.Y -ge ($screenH - 20))
        $target = if ($overPill) { 1.0 } else { 0.0 }
        $hover = $hover + (($target - $hover) * 0.35)
        if ([math]::Abs($target - $hover) -lt 0.01) { $hover = $target }
        $h = [int]($LabelHeight + 6 * $hover)
        $pill.SetBounds($pill.Left, ($screenH - $h), $LabelWidth, $h)
        if ($ShowLabel) { $pill.Opacity = $LabelOpacity + ((1.0 - $LabelOpacity) * $hover) }
        $pill.BackColor = [System.Drawing.Color]::FromArgb(
          [int](40 + ($LabelGlow[0] - 40) * $hover),
          [int](40 + ($LabelGlow[1] - 40) * $hover),
          [int](40 + ($LabelGlow[2] - 40) * $hover))
        # If Windows re-shows the taskbar by itself, hide it again
        $tray = [W]::FindWindow("Shell_TrayWnd", $null)
        if ($tray -ne [IntPtr]::Zero -and [W]::IsWindowVisible($tray)) { Set-Taskbar $false }
      }
    } else {
      $script:labelClicked = $false
      $tray = [W]::FindWindow("Shell_TrayWnd", $null)
      $r = New-Object W+RECT
      $overTray = $false
      if ($tray -ne [IntPtr]::Zero -and [W]::GetWindowRect($tray, [ref]$r)) {
        if ($pt.Y -ge $r.T) { $overTray = $true }
      }
      if (($now - $lastFgCheck).TotalMilliseconds -ge 250) {
        $fg = Get-ForegroundInfo
        $fgKeep = ($keepProcs -contains $fg.Proc) -or ($keepClasses -contains $fg.Class)
        $lastFgCheck = $now
      }

      if ($sticky) {
        # Stay visible until you click outside the taskbar and Start/Search menus
        if ($risingClick -and (-not $overTray)) { $pendingHide = $true }
        if ($pendingHide -and (-not $fgKeep)) { Hide-Now }
      } else {
        $keep = $winDown -or $leftDown -or $overTray -or $fgKeep
        if ($keep) { $last = $now }
        elseif (($now - $last).TotalSeconds -ge 1.0) { Hide-Now }
      }
    }
    $prevLeft = $leftDown
  }
}
finally {
  Set-Taskbar $true
  try { $pill.Close() } catch {}
  $mutex.ReleaseMutex()
}
