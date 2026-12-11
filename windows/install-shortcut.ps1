# Creates "Deskside Office" shortcuts on the Desktop and in the Start Menu.
# Works even where script files are blocked by policy (it is run through Invoke-Expression by the .cmd),
# and falls back to a small .cmd launcher on the Desktop if Windows does not allow creating .lnk files.

$ErrorActionPreference = 'Stop'
# the name before Deskside Office (Agent Office): shortcuts made then still pass AGENT_OFFICE_*
foreach ($n in 'ROOT', 'BACKGROUND', 'BROWSER') { $o = [Environment]::GetEnvironmentVariable("AGENT_OFFICE_$n"); if ($o -and -not [Environment]::GetEnvironmentVariable("DESKSIDE_$n")) { [Environment]::SetEnvironmentVariable("DESKSIDE_$n", $o) } }
$Root = if ($env:DESKSIDE_ROOT) { (Resolve-Path -LiteralPath $env:DESKSIDE_ROOT).Path } else { Split-Path -Parent $PSScriptRoot }
$Data = Join-Path $Root 'data'
New-Item -ItemType Directory -Force -Path $Data | Out-Null
$LogFile = Join-Path $Data 'install-shortcut.log'

function Log([string]$Text) {
  Write-Host $Text
  try { Add-Content -LiteralPath $LogFile -Value ("{0}  {1}" -f (Get-Date -Format s), $Text) -Encoding UTF8 } catch { }
}
function Show-Message([string]$Text, [string]$Icon = 'Information') {
  try {
    Add-Type -AssemblyName PresentationFramework
    [System.Windows.MessageBox]::Show($Text, 'Deskside Office', 'OK', $Icon) | Out-Null
  } catch { Write-Host "`n$Text`n" }
}

Log "---- install-shortcut ----"
Log "โฟลเดอร์โปรแกรม: $Root"
Log "PowerShell $($PSVersionTable.PSVersion), language mode: $($ExecutionContext.SessionState.LanguageMode)"

# Files extracted from a downloaded zip carry a "from the internet" mark that can block them.
try { Get-ChildItem -LiteralPath $Root -Recurse -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue; Log "ปลดบล็อกไฟล์จากอินเทอร์เน็ตแล้ว" } catch { Log "ปลดบล็อกไฟล์ไม่ได้: $($_.Exception.Message)" }

$launcher = Join-Path $Root 'windows\launcher.ps1'
$icon = Join-Path $Root 'windows\deskside-office.ico'
# Windows caches a shortcut's icon by file path, so point at a copy named after its content:
# a changed icon gets a new path and shows up without clearing the icon cache.
try {
  $hash = (Get-FileHash -LiteralPath $icon -Algorithm MD5).Hash.Substring(0, 8).ToLower()
  $iconDir = Join-Path $Data 'icons'
  New-Item -ItemType Directory -Force -Path $iconDir | Out-Null
  $copy = Join-Path $iconDir "deskside-office-$hash.ico"
  if (-not (Test-Path -LiteralPath $copy)) { Copy-Item -LiteralPath $icon -Destination $copy -Force }
  Get-ChildItem -LiteralPath $iconDir -Filter 'deskside-office-*.ico' | Where-Object { $_.FullName -ne $copy } | Remove-Item -Force -ErrorAction SilentlyContinue
  $icon = $copy
  Log "ไอคอน: $icon"
} catch { Log "คัดลอกไอคอนไม่ได้ ใช้ไฟล์เดิม: $($_.Exception.Message)" }
$ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$rootQ = $Root.Replace("'", "''")
$cmdLine = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command `"`$env:DESKSIDE_ROOT='$rootQ'; Get-Content -Raw -Encoding UTF8 -LiteralPath '$rootQ\windows\launcher.ps1' | Invoke-Expression`""

# Every place Windows might keep this user's Desktop (OneDrive redirection included).
$desktops = New-Object System.Collections.ArrayList
foreach ($d in @(
    [Environment]::GetFolderPath('Desktop'),
    $(try { [Environment]::ExpandEnvironmentVariables((Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders').Desktop) } catch { $null }),
    $(if ($env:OneDrive) { Join-Path $env:OneDrive 'Desktop' }),
    $(if ($env:USERPROFILE) { Join-Path $env:USERPROFILE 'Desktop' }))) {
  if ($d -and (Test-Path -LiteralPath $d) -and -not ($desktops -contains $d)) { [void]$desktops.Add($d) }
}
$startMenu = [Environment]::GetFolderPath('Programs')
Log ("Desktop ที่พบ: " + ($desktops -join ' | '))
Log "Start Menu: $startMenu"

$shell = $null
try { $shell = New-Object -ComObject WScript.Shell } catch { Log "สร้างไฟล์ทางลัด .lnk ไม่ได้บนเครื่องนี้: $($_.Exception.Message)" }

function Save-Lnk([string]$Path) {
  $lnk = $shell.CreateShortcut($Path)
  $lnk.TargetPath = $ps
  $lnk.Arguments = $cmdLine
  $lnk.WorkingDirectory = $Root
  $lnk.IconLocation = "$icon,0"
  $lnk.WindowStyle = 7
  $lnk.Description = 'Deskside Office'
  $lnk.Save()
  # same AppUserModelID as the app window, so a pinned shortcut and the open window share one taskbar button
  if ($script:hasAppId) { try { [void][AoAppId]::SetLink($Path, $AoAppId) } catch { Log "ใส่ AppID ไม่ได้: $($_.Exception.Message)" } }
}
$script:hasAppId = $false
try { Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $Root 'windows\appid.ps1') | Invoke-Expression; $script:hasAppId = $true } catch { Log "โหลด appid.ps1 ไม่ได้: $($_.Exception.Message)" }

function New-Shortcut([string]$Dir) {
  if ($shell) {
    $path = Join-Path $Dir 'Deskside Office.lnk'
    try { Save-Lnk $path } catch { Log "สร้าง .lnk ที่ $Dir ตรงๆ ไม่สำเร็จ: $($_.Exception.Message)" }
    if (-not (Test-Path -LiteralPath $path)) {
      # WScript.Shell cannot save to a folder name outside the ANSI code page (e.g. a Thai "เดสก์ท็อป"),
      # so save under an ASCII temp name and let PowerShell move it there.
      try {
        $tmp = Join-Path ([IO.Path]::GetTempPath()) ("deskside-office-{0}.lnk" -f [guid]::NewGuid().ToString('N'))
        Save-Lnk $tmp
        Move-Item -LiteralPath $tmp -Destination $path -Force
      } catch { Log "สร้าง .lnk ที่ $Dir ไม่สำเร็จ: $($_.Exception.Message)" }
    }
    if (Test-Path -LiteralPath $path) {
      # an earlier run may have left the icon-less .cmd fallback here
      $old = Join-Path $Dir 'Deskside Office.cmd'
      foreach ($o in 'Agent Office.lnk', 'Agent Office.cmd') { $op = Join-Path $Dir $o; if ($Dir -ne $Root -and (Test-Path -LiteralPath $op)) { Remove-Item -LiteralPath $op -Force -ErrorAction SilentlyContinue } }
      if ($Dir -ne $Root -and (Test-Path -LiteralPath $old)) { Remove-Item -LiteralPath $old -Force -ErrorAction SilentlyContinue }
      return $path
    }
  }
  # Fallback: a tiny .cmd that starts the launcher (no custom icon, but it works)
  try {
    $path = Join-Path $Dir 'Deskside Office.cmd'
    $body = "@echo off`r`nstart `"`" /min `"$ps`" $cmdLine`r`n"
    [System.IO.File]::WriteAllText($path, $body, (New-Object System.Text.UTF8Encoding($false)))
    return $path
  } catch {
    try { Set-Content -LiteralPath $path -Value $body -Encoding ASCII; return $path } catch { Log "สร้างไฟล์เปิดแอปที่ $Dir ไม่สำเร็จ: $($_.Exception.Message)"; return $null }
  }
}

$made = @()
foreach ($d in $desktops) { $p = New-Shortcut $d; if ($p) { $made += $p; Log "สร้างแล้ว: $p" } }
if ($startMenu -and (Test-Path -LiteralPath $startMenu)) { $p = New-Shortcut $startMenu; if ($p) { $made += $p; Log "สร้างแล้ว: $p" } }

# ask Explorer to drop its cached icons so the Desktop shows the new one right away
try { & (Join-Path $env:SystemRoot 'System32\ie4uinit.exe') -show } catch { }

if (-not $made.Count) {
  Log "ไม่สามารถสร้างไอคอนได้เลย"
  Show-Message "สร้างไอคอนไม่สำเร็จ`n`nรายละเอียดอยู่ในไฟล์:`n$LogFile`n`nใช้วิธีนี้แทนได้: คลิกขวาที่ 'Deskside Office.cmd' ในโฟลเดอร์โปรแกรม → Send to → Desktop (create shortcut)" 'Error'
  exit 1
}
Show-Message ("สร้างไอคอน Deskside Office แล้ว:`n`n" + ($made -join "`n") + "`n`nถ้ายังไม่เห็นบน Desktop ให้คลิกขวาที่ Desktop แล้วกด Refresh") 'Information'
exit 0
