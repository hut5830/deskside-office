# Deskside Office launcher for Windows
# Opens the office as its own app window (Edge or Chrome in --app mode) and runs the server in the background.
# Closing the window leaves the server working in the background, with an icon in the notification area (tray).

$ErrorActionPreference = 'Stop'
# the name before Deskside Office (Agent Office): shortcuts made then still pass AGENT_OFFICE_*
foreach ($n in 'ROOT', 'BACKGROUND', 'BROWSER') { $o = [Environment]::GetEnvironmentVariable("AGENT_OFFICE_$n"); if ($o -and -not [Environment]::GetEnvironmentVariable("DESKSIDE_$n")) { [Environment]::SetEnvironmentVariable("DESKSIDE_$n", $o) } }
$Root = if ($env:DESKSIDE_ROOT) { (Resolve-Path -LiteralPath $env:DESKSIDE_ROOT).Path } else { Split-Path -Parent $PSScriptRoot }
$Data = Join-Path $Root 'data'
New-Item -ItemType Directory -Force -Path $Data | Out-Null
$PortRange = 4173..4183
# started with Windows (the "เปิดพร้อม Windows" shortcut in the Startup folder): server + tray only, no window
$Background = $env:DESKSIDE_BACKGROUND -eq '1'

# The app's language: texts are Thai here. public\i18n\th.json gives the Thai its key, public\i18n\<lang>.json the key its
# translation, one "key":"text" per line. Read as text: ConvertFrom-Json takes long on files this size.
$Dict = $null
$ThDict = $null
try {
  $cfgFile = if ($env:OFFICE_CONFIG) { $env:OFFICE_CONFIG } else { Join-Path $Root 'office.config.json' }
  if ([IO.File]::ReadAllText($cfgFile) -match '"lang"\s*:\s*"([a-z]{2})"' -and $Matches[1] -ne 'th') {
    $Dict = [IO.File]::ReadAllText((Join-Path $Root "public\i18n\$($Matches[1]).json"))
    $ThDict = [IO.File]::ReadAllText((Join-Path $Root 'public\i18n\th.json'))
  }
} catch { }
function T([string]$Text) {
  if (-not $Dict -or -not $ThDict) { return $Text }
  # the line whose value is this Thai gives the key ("key":"thai")
  $v = $ThDict.IndexOf('":"' + $Text.Trim().Replace('\', '\\').Replace('"', '\"') + '"', [StringComparison]::Ordinal)
  if ($v -lt 0) { return $Text }
  $s = $ThDict.LastIndexOf("`n", $v) + 1
  $k = $ThDict.Substring($s, $v - $s).TrimStart('{').Trim() + '":"'
  # the same key at the start of a line in the language's file
  $i = $Dict.IndexOf("`n" + $k, [StringComparison]::Ordinal)
  if ($i -ge 0) { $i += 1 } elseif ($Dict.StartsWith('{' + $k)) { $i = 1 } else { return $Text }
  $i += $k.Length
  $e = $Dict.IndexOf("`n", $i)
  if ($e -lt 0) { $e = $Dict.Length }
  try { return [string](ConvertFrom-Json ('["' + ($Dict.Substring($i, $e - $i) -replace '"[,}]\s*$', '') + '"]'))[0] } catch { return $Text }
}

function Show-Message([string]$Text, [string]$Buttons = 'OK', [string]$Icon = 'Information') {
  $Text = (($Text -split "`n") | ForEach-Object { T $_ }) -join "`n"
  try {
    Add-Type -AssemblyName PresentationFramework
    return [string][System.Windows.MessageBox]::Show($Text, 'Deskside Office', $Buttons, $Icon)
  } catch {
    Write-Host $Text
    return 'OK'
  }
}

function Test-Office([int]$Port) {
  try {
    $r = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/ping" -TimeoutSec 1
    return ($r.app -in 'deskside-office', 'agent-office')
  } catch { return $false }
}

# Ports something listens on, asked from Windows at once. A ping to a closed port takes ~1 s on Windows,
# so only ports that are listening get pinged. $null when .NET can't tell (locked-down PowerShell).
function Get-Listening {
  try { return ,@([System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | ForEach-Object { $_.Port }) } catch { return $null }
}
# Does something accept a connection on this port? Asked by connecting, not from the listener list:
# on this Windows build node's listening socket can show as "Bound" and be left out of that list.
function Test-Listening([int]$Port) {
  try {
    $c = New-Object System.Net.Sockets.TcpClient
    $t = $c.ConnectAsync('127.0.0.1', $Port)
    $ok = $t.Wait(300) -and $t.Status -eq 'RanToCompletion'
    $c.Close()
    return $ok
  } catch { return $false }
}

# Ports that accept a connection, tried all at once (a local port that listens answers in a few ms; closed ones are not waited for)
function Get-OpenPorts([int[]]$Ports) {
  try {
    $tries = foreach ($p in $Ports) { $c = New-Object System.Net.Sockets.TcpClient; [pscustomobject]@{ Port = $p; Client = $c; Task = $c.ConnectAsync('127.0.0.1', $p) } }
    Start-Sleep -Milliseconds 400
    $open = @($tries | Where-Object { $_.Task.Status -eq 'RanToCompletion' } | ForEach-Object { $_.Port })
    foreach ($t in $tries) { try { $t.Client.Close() } catch { } }
    return ,$open
  } catch { return ,@() }
}

function Test-PortFree([int]$Port) {
  try {
    $l = New-Object System.Net.Sockets.TcpListener ([System.Net.IPAddress]::Loopback), $Port
    $l.Start(); $l.Stop()
    return $true
  } catch {
    # Locked-down PowerShell may not allow .NET sockets; ask Windows instead.
    try { return -not (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) } catch { return $false }
  }
}

function Find-Browser {
  $edge = @(
    (Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'),
    (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe')
  )
  $chrome = @(
    (Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'),
    (Join-Path ${env:ProgramFiles(x86)} 'Google\Chrome\Application\chrome.exe'),
    (Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe')
  )
  $order = if ($env:DESKSIDE_BROWSER -eq 'edge') { $edge + $chrome } else { $chrome + $edge }
  foreach ($p in $order) { if ($p -and (Test-Path -LiteralPath $p)) { return $p } }
  return $null
}

# Only one launcher manages the server; a second double-click just opens another window.
$mutex = $null
$owner = $true
try { $mutex = New-Object System.Threading.Mutex($false, 'Local\AgentOfficeLauncher'); $owner = $mutex.WaitOne(0) } catch { }
function Release-Launcher { if ($mutex -and $owner) { try { $mutex.ReleaseMutex() } catch { } } }

# 1. Node.js: the one the installer ships (runtime\node.exe) first, else the one on PATH
$bundled = Join-Path $Root 'runtime\node.exe'
$node = if (Test-Path -LiteralPath $bundled) { Get-Command $bundled -ErrorAction SilentlyContinue } else { Get-Command node -ErrorAction SilentlyContinue }
# Claude Code's own installer puts claude.exe in ~\.local\bin and adds it to PATH, which a process started
# before that install (Explorer) may not see yet: point the server at it
if (-not $env:CLAUDE_BIN -and -not (Get-Command claude -ErrorAction SilentlyContinue)) {
  $cl = Join-Path $env:USERPROFILE '.local\bin\claude.exe'
  if (Test-Path -LiteralPath $cl) { $env:CLAUDE_BIN = $cl }
}
if (-not $node) {
  $ans = Show-Message "ยังไม่ได้ติดตั้ง Node.js`n`nติดตั้ง Node.js เวอร์ชัน 22 ขึ้นไปก่อน แล้วเปิด Deskside Office อีกครั้ง`nเปิดหน้าดาวน์โหลดเลยไหม?" 'YesNo' 'Warning'
  if ($ans -eq 'Yes') { Start-Process 'https://nodejs.org/' }
  exit 1
}

# 2. Browser
$browser = Find-Browser
if (-not $browser) {
  Show-Message "ไม่พบ Microsoft Edge หรือ Google Chrome ในเครื่อง`nติดตั้งอย่างใดอย่างหนึ่งแล้วลองใหม่" 'OK' 'Error' | Out-Null
  exit 1
}

# 3. Find a running office, or a free port
$port = $null
$listening = Get-Listening
foreach ($p in $PortRange) { if ((($null -eq $listening) -or ($listening -contains $p)) -and (Test-Office $p)) { $port = $p; break } }
# A server that restarted itself can hold its port in a way the listener list leaves out (state "Bound"):
# knock on every port at once, then ping the ones that answered
$open = @()
if (-not $port) { $open = Get-OpenPorts $PortRange; foreach ($p in $open) { if (Test-Office $p) { $port = $p; break } } }
$running = [bool]$port
if ($running -and $Background) { exit 0 }   # already up: nothing to do at sign-in
if (-not $running) {
  # a port another program listens on (e.g. a dev server on :: that a 127.0.0.1 test would miss) is not free
  foreach ($p in $PortRange) { if ((($null -eq $listening) -or -not ($listening -contains $p)) -and -not ($open -contains $p) -and (Test-PortFree $p)) { $port = $p; break } }
  if (-not $port) { Show-Message "พอร์ต 4173-4183 ถูกโปรแกรมอื่นใช้อยู่ทั้งหมด" 'OK' 'Error' | Out-Null; exit 1 }
}

# 4. Open the app window right away, with its own profile so mic permission is remembered and we can tell when it closes.
#    While the server starts it shows windows\loading.html, which switches to the office once the server answers.
$setup = -not $running -and (-not (Test-Path -LiteralPath (Join-Path $Root 'node_modules\ws')) -or -not (Test-Path -LiteralPath (Join-Path $Root 'node_modules\three')) -or -not (Test-Path -LiteralPath (Join-Path $Root 'node_modules\monaco-editor')) -or -not (Test-Path -LiteralPath (Join-Path $Root 'node_modules\@mediapipe\tasks-vision')))
if ($setup) { $Background = $false }   # the first install runs in a visible window: show the office too
$url = "http://127.0.0.1:$port/"
if (-not $running) {
  $url =([Uri](Join-Path $Root 'windows\loading.html')).AbsoluteUri + "?port=$port" + $(if ($setup) { '&setup=1' } else { '' })
}
$profileDir = Join-Path $Data 'chrome'
$browserArgs = @(
  "--app=$url",
  "--user-data-dir=`"$profileDir`"",
  '--no-first-run', '--no-default-browser-check',
  # Edge signs the new profile in with the Windows account and syncs extensions, which pop their welcome tabs: none of that here
  '--disable-extensions', '--disable-sync',
  '--window-size=1440,900', '--start-fullscreen', '--disable-features=Translate,msImplicitSignin'
)
if (-not $Background) { $win = Start-Process -FilePath $browser -ArgumentList $browserArgs -PassThru }

# 5. First run: install dependencies in a visible window
if ($setup) {
  $cmd = "Write-Host '$((T 'Deskside Office: กำลังติดตั้งครั้งแรก ใช้เวลาไม่นาน...').Replace("'", "''"))' -ForegroundColor Yellow; npm install --no-audit --no-fund; if (`$LASTEXITCODE -ne 0) { Read-Host '$((T 'ติดตั้งไม่สำเร็จ ดูข้อความด้านบน แล้วกด Enter เพื่อปิด').Replace("'", "''"))' }; exit `$LASTEXITCODE"
  $p = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', $cmd) -WorkingDirectory $Root -Wait -PassThru
  if ($p.ExitCode -ne 0) { exit 1 }
}

# 6. Start the server hidden
$server = $null
if (-not $running) {
  $env:PORT = "$port"
  $env:HOST = '127.0.0.1'
  $server = Start-Process -FilePath $node.Source -ArgumentList 'server.js' -WorkingDirectory $Root -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput (Join-Path $Data 'server.log') -RedirectStandardError (Join-Path $Data 'server-error.log')
  $ready = $false
  $exitedAt = $null
  $deadline = (Get-Date).AddSeconds(30)
  while ((Get-Date) -lt $deadline) {
    if ((Test-Listening $port) -and (Test-Office $port)) { $ready = $true; break }
    # ours quit, maybe because a server that was restarting itself took the port back first: give that one a moment to answer
    if ($server.HasExited) {
      if (Test-Office $port) { $ready = $true; break }   # that server's socket may not show as listening, so just ask it
      if (-not $exitedAt) { $exitedAt = Get-Date }
      if (((Get-Date) - $exitedAt).TotalSeconds -gt 12) { break }
    }
    Start-Sleep -Milliseconds 100
  }
  if ($ready -and $server.HasExited) { $server = $null }   # the other server answers /api/shutdown when the window closes
  if (-not $ready) {
    Show-Message "เปิดเซิร์ฟเวอร์ไม่สำเร็จ`nดูรายละเอียดในไฟล์ data\server-error.log" 'OK' 'Error' | Out-Null
    if (-not $server.HasExited) { Stop-Process -Id $server.Id -Force }
    exit 1
  }
}

if (-not $owner) { exit 0 }   # another launcher already looks after the server

# 7. Live in the notification area (tray): closing the window leaves the office working in the background (agents, phone).
#    Click the icon to open the window again; right-click → quit. Quitting from the app's settings ends the tray too.
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$appUrl = "http://127.0.0.1:$port/"
$openArgs = @("--app=$appUrl") + @($browserArgs | Select-Object -Skip 1)
$pattern = [regex]::Escape($profileDir)
function Get-AppWindows { @(Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -and $_.CommandLine -match $pattern }) }

# One taskbar button: the window and the "Deskside Office" shortcuts share an AppUserModelID (windows\appid.ps1).
# Shortcuts pinned before this existed get the ID here; the window gets it on every tick (the browser sets its own when it opens).
$script:hasAppId = $false
try { Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $Root 'windows\appid.ps1') | Invoke-Expression; $script:hasAppId = $true } catch { }
$launchArgs = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command `"`$env:DESKSIDE_ROOT='$($Root.Replace("'", "''"))'; Get-Content -Raw -Encoding UTF8 -LiteralPath '$($Root.Replace("'", "''"))\windows\launcher.ps1' | Invoke-Expression`""
$relaunch = "`"$(Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe')`" $launchArgs"
$icoRes = (Join-Path $Root 'windows\deskside-office.ico') + ',0'
if ($script:hasAppId) {
  $sh = New-Object -ComObject WScript.Shell
  foreach ($dir in @((Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar'), [Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('Desktop'))) {
    if (-not $dir -or -not (Test-Path -LiteralPath $dir)) { continue }
    Get-ChildItem -LiteralPath $dir -Filter '*.lnk' -ErrorAction SilentlyContinue | ForEach-Object {
      try {
        $a = $sh.CreateShortcut($_.FullName).Arguments
        if ($_.Name -eq 'Agent Office.lnk' -and $dir -notmatch 'User Pinned' -and $a -match 'windows\\launcher\.ps1') {
          $new = Join-Path $dir 'Deskside Office.lnk'
          if (Test-Path -LiteralPath $new) { Remove-Item -LiteralPath $_.FullName -Force } else { Move-Item -LiteralPath $_.FullName -Destination $new }
          return
        }
        if ($a -match 'windows\\launcher\.ps1' -and $a -notmatch '(DESKSIDE|AGENT_OFFICE)_BACKGROUND') { [void][AoAppId]::SetLink($_.FullName, $AoAppId) }
      } catch { }
    }
  }
}
function Set-WindowAppId($wins) {
  if (-not $script:hasAppId) { return 0 }
  if ($null -eq $wins) { $wins = Get-AppWindows }
  try {
    $ids = @($wins | Where-Object { $_.CommandLine -notmatch '--type=' } | ForEach-Object { [int]$_.ProcessId })
    if ($ids.Count) { return [AoAppId]::SetWindows([int[]]$ids, $AoAppId, $relaunch, 'Deskside Office', $icoRes) }
  } catch { }
  return 0
}
# the window opened in step 4 is usually up by now; give it a few seconds so it joins the pinned button right away
if (-not $Background) { for ($i = 0; $i -lt 16; $i++) { if ((Set-WindowAppId) -gt 0) { break }; Start-Sleep -Milliseconds 250 } }
function Open-Window { try { Start-Process -FilePath $browser -ArgumentList $openArgs | Out-Null } catch { } }
function Stop-Office {
  try { $state = Invoke-RestMethod -Uri "${appUrl}api/busy" -TimeoutSec 3 } catch { $state = $null }
  if ($state -and $state.busy) {
    $who = if ($state.working.Count) { ($state.working -join ', ') } else { T 'มีงานรอคิวหรือมีประชุมอยู่' }
    if ((Show-Message "$(T 'พนักงานยังทำงานอยู่:') $who`n`nออกตอนนี้งานจะหยุดกลางคัน ออกเลยไหม?" 'YesNo' 'Question') -ne 'Yes') { return }
  }
  try { Invoke-RestMethod -Method Post -Uri "${appUrl}api/shutdown" -TimeoutSec 3 | Out-Null } catch { }
  if ($server) { if (-not $server.WaitForExit(6000)) { Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue } }
  Get-AppWindows | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }   # our own profile only
  [System.Windows.Forms.Application]::Exit()
}

# "เปิดพร้อม Windows": a shortcut in the user's Startup folder that runs this launcher with DESKSIDE_BACKGROUND=1
$startupDir = [Environment]::GetFolderPath('Startup')
$startupLnk = if ($env:AO_STARTUP_DIR) { Join-Path $env:AO_STARTUP_DIR 'Deskside Office.lnk' } elseif ($startupDir) { Join-Path $startupDir 'Deskside Office.lnk' } else { $null }
# the startup shortcut from before the rename
if ($startupLnk) { $oldLnk = Join-Path (Split-Path -Parent $startupLnk) 'Agent Office.lnk'; if ((Test-Path -LiteralPath $oldLnk) -and -not (Test-Path -LiteralPath $startupLnk)) { try { Move-Item -LiteralPath $oldLnk -Destination $startupLnk } catch { } } }
function Test-AutoStart { return [bool]($startupLnk -and (Test-Path -LiteralPath $startupLnk)) }
function Set-AutoStart([bool]$On) {
  try {
    if (-not $On) { Remove-Item -LiteralPath $startupLnk -Force -ErrorAction Stop; return }
    $ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $rootQ = $Root.Replace("'", "''")
    $sh = New-Object -ComObject WScript.Shell
    # saved under an ASCII temp name first: WScript.Shell cannot save into a folder name outside the ANSI code page
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ("deskside-office-{0}.lnk" -f [guid]::NewGuid().ToString('N'))
    $lnk = $sh.CreateShortcut($tmp)
    $lnk.TargetPath = $ps
    $lnk.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command `"`$env:DESKSIDE_BACKGROUND='1'; `$env:DESKSIDE_ROOT='$rootQ'; Get-Content -Raw -Encoding UTF8 -LiteralPath '$rootQ\windows\launcher.ps1' | Invoke-Expression`""
    $lnk.WorkingDirectory = $Root
    $ico = Join-Path $Root 'windows\deskside-office.ico'
    if (Test-Path -LiteralPath $ico) { $lnk.IconLocation = "$ico,0" }
    $lnk.WindowStyle = 7
    $lnk.Description = T 'Deskside Office: เปิดรอในถาดตอนเข้า Windows'
    $lnk.Save()
    Move-Item -LiteralPath $tmp -Destination $startupLnk -Force
  } catch { Show-Message "ตั้งค่าเปิดพร้อม Windows ไม่สำเร็จ`n$($_.Exception.Message)" 'OK' 'Error' | Out-Null }
}

$tray = New-Object System.Windows.Forms.NotifyIcon
$icoPath = Join-Path $Root 'windows\deskside-office.ico'
$tray.Icon = if (Test-Path -LiteralPath $icoPath) { New-Object System.Drawing.Icon $icoPath } else { [System.Drawing.SystemIcons]::Application }
$tip = T 'Deskside Office (ทำงานอยู่)'
$tray.Text = $tip.Substring(0, [Math]::Min(63, $tip.Length))   # Windows takes no more
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$miOpen = $menu.Items.Add((T 'เปิด Deskside Office'))
$miOpen.Font = New-Object System.Drawing.Font($miOpen.Font, [System.Drawing.FontStyle]::Bold)
$miAuto = $menu.Items.Add((T 'เปิดพร้อม Windows'))
$miAuto.Checked = Test-AutoStart
$miAuto.Enabled = [bool]$startupLnk
$miAuto.add_Click({ Set-AutoStart (-not (Test-AutoStart)); $miAuto.Checked = Test-AutoStart })
$null = $menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
$miQuit = $menu.Items.Add((T 'ออกจาก Deskside Office'))
$miOpen.add_Click({ Open-Window })
$miQuit.add_Click({ Stop-Office })
$tray.ContextMenuStrip = $menu
$tray.add_MouseClick({ param($s, $e) if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { Open-Window } })
$tray.Visible = $true

# every 3 s: the server still answers (gone = quit from the app, so the tray goes too), and say so when the window closes
$script:winOpen = -not $Background   # started with Windows: no window to have closed, so no balloon
$script:misses = 0
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 3000
$timer.add_Tick({
  try {
    if (Test-Office $port) { $script:misses = 0 }
    elseif (++$script:misses -ge 5) { [System.Windows.Forms.Application]::Exit(); return }   # ~15 s: longer than a self-restart
    $wins = Get-AppWindows
    $open = $wins.Count -gt 0
    if ($open) { [void](Set-WindowAppId $wins) }
    if ($script:winOpen -and -not $open) {
      $tray.ShowBalloonTip(5000, (T 'Deskside Office ยังทำงานอยู่เบื้องหลัง'), (T 'พนักงานและมือถือยังใช้ได้ คลิกไอคอนนี้เพื่อเปิด คลิกขวาเพื่อออก'), [System.Windows.Forms.ToolTipIcon]::Info)
    }
    $script:winOpen = $open
  } catch { }
})
$timer.Start()
[System.Windows.Forms.Application]::Run()

$timer.Stop()
$tray.Visible = $false
$tray.Dispose()
Release-Launcher
