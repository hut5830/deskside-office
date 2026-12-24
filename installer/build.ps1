# Builds the Windows installer: dist\DesksideOffice-Setup-<version>.exe
#   powershell -NoProfile -ExecutionPolicy Bypass -File installer\build.ps1
# Needs Inno Setup 6 (winget install JRSoftware.InnoSetup) and Node 22+ on this machine.
# What goes in: the app's files from git (tracked + new, not ignored) minus private and dev-only ones,
# node_modules installed fresh from package-lock.json, and this machine's node.exe as runtime\node.exe.
# Nothing from data\ and no office.config.json: a new install starts from office.config.example.json.

param([switch]$StageOnly)
$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
$Root = Split-Path -Parent $PSScriptRoot
$Dist = Join-Path $Root 'dist'
$Stage = Join-Path $Dist 'stage'
Set-Location $Root

function Step([string]$t) { Write-Host "== $t" -ForegroundColor Cyan }

$pkg = Get-Content -Raw -Encoding UTF8 (Join-Path $Root 'package.json') | ConvertFrom-Json
$version = $pkg.version
Step "Deskside Office $version"

# 1. a clean stage
if (Test-Path $Stage) { Remove-Item -Recurse -Force $Stage }
New-Item -ItemType Directory -Force -Path $Stage | Out-Null

# 2. the app's files
Step 'คัดลอกไฟล์ของแอป'
$files = git -c core.quotepath=off ls-files --cached --others --exclude-standard
if ($LASTEXITCODE -ne 0) { throw 'git ls-files ไม่สำเร็จ' }
$skip = @(
  '^office\.config\.(?!example\.json$)',   # the owner's config and its backups (private links, local paths)
  '^office\.config\.json$',
  '^(CLAUDE|AGENTS|GEMINI)\.md$', '^docs/', '^agent-office-knowledge\.md$',   # notes for whoever develops this, with the owner's details
  '^installer/', '^dist/', '^site/', '^\.superdesign/', '^\.claude/', '^\.github/(?!release-notes/)',   # release notes ship: the app shows them (lib/whatsnew.js)
  '^data/', '^workspace/', '^node_modules/'
)
$n = 0
foreach ($f in $files) {
  if ($skip | Where-Object { $f -match $_ }) { continue }
  $src = Join-Path $Root $f
  if (-not (Test-Path -LiteralPath $src -PathType Leaf)) { continue }   # deleted in the working tree
  $dst = Join-Path $Stage $f
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dst) | Out-Null
  Copy-Item -LiteralPath $src -Destination $dst
  $n++
}
Write-Host "  $n ไฟล์"

# 3. nothing private may ship: e-mail addresses and this machine's user folder
Step 'ตรวจข้อมูลส่วนตัว'
$allow = '(noreply@|^you@|@example\.|@anthropic\.com|@users\.noreply\.github\.com|@media|@keyframes|@import|@supports|@font-face|@container|@layer|@property|@page|@charset)'
$mailRe = '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}'
$userDir = [Regex]::Escape($env:USERPROFILE)
$bad = @()
Get-ChildItem -LiteralPath $Stage -Recurse -File | Where-Object { $_.Extension -notin '.png', '.ico', '.jpg', '.jpeg', '.gif', '.webp', '.mp3', '.wav', '.woff', '.woff2', '.ttf' } | ForEach-Object {
  $rel = $_.FullName.Substring($Stage.Length + 1)
  $text = [IO.File]::ReadAllText($_.FullName)
  foreach ($m in [Regex]::Matches($text, $mailRe)) { if ($m.Value -notmatch $allow) { $bad += "$rel : $($m.Value)" } }
  if ($text -match $userDir) { $bad += "$rel : มี path โฟลเดอร์ผู้ใช้ของเครื่องนี้" }
}
$cfg = Get-Content -Raw -Encoding UTF8 (Join-Path $Stage 'office.config.example.json') | ConvertFrom-Json
if ($cfg.calendar -and $cfg.calendar.icsUrl) { $bad += 'office.config.example.json : calendar.icsUrl ไม่ว่าง' }
# an allow-list grown on the owner's machine carries passwords, cookies and internal addresses (P='...', connect.sid=..., 192.168...)
foreach ($t in @($cfg.claude.allowedTools)) {
  if ($t -match "='|=`"|sid=|\b(10|172|192)\.\d+\.\d+\.\d+|WebFetch\(domain:|mcp__claude_ai_") { $bad += "office.config.example.json : allowedTools มี $t" }
}
if ($bad.Count) {
  $bad | ForEach-Object { Write-Host "  $_" -ForegroundColor Red }
  throw 'พบข้อมูลที่อาจเป็นข้อมูลส่วนตัวในไฟล์ที่จะติดตั้ง ลบออกหรือเพิ่มในรายการยกเว้นของ build.ps1 ก่อน'
}
Write-Host '  ไม่พบ'

# 4. dependencies, exactly as package-lock.json pins them
Step 'npm ci'
Push-Location $Stage
try {
  npm ci --omit=dev --no-audit --no-fund --loglevel=error
  if ($LASTEXITCODE -ne 0) { throw 'npm ci ไม่สำเร็จ' }
} finally { Pop-Location }

# 5. Node itself, so the person installing needs nothing else
Step 'Node runtime'
$node = (Get-Command node).Source
$nv = (& $node -v).TrimStart('v')
if ([int]($nv.Split('.')[0]) -lt 22) { throw "ต้องใช้ Node 22 ขึ้นไป (เครื่องนี้ $nv)" }
New-Item -ItemType Directory -Force -Path (Join-Path $Stage 'runtime') | Out-Null
Copy-Item -LiteralPath $node -Destination (Join-Path $Stage 'runtime\node.exe')
Write-Host "  node $nv"
& (Join-Path $Stage 'runtime\node.exe') --check (Join-Path $Stage 'server.js')
if ($LASTEXITCODE -ne 0) { throw 'server.js มี syntax error' }

$size = (Get-ChildItem -LiteralPath $Stage -Recurse -File | Measure-Object Length -Sum).Sum / 1MB
Write-Host ("  stage {0:N0} MB: {1}" -f $size, $Stage)
if ($StageOnly) { exit 0 }

# 6. compile
Step 'Inno Setup'
$iscc = @(
  (Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6\ISCC.exe'),
  (Join-Path $env:ProgramFiles 'Inno Setup 6\ISCC.exe'),
  (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 6\ISCC.exe')
) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
if (-not $iscc) { $c = Get-Command iscc -ErrorAction SilentlyContinue; if ($c) { $iscc = $c.Source } }
if (-not $iscc) { throw 'ไม่พบ Inno Setup 6: ติดตั้งด้วย  winget install JRSoftware.InnoSetup  แล้วรันใหม่ (ไฟล์พร้อมแล้วที่ dist\stage)' }

# stops a running office before files are replaced and before uninstall (passed encoded: no quoting trouble)
$stop = @'
foreach ($p in 4173..4183) { try { $r = Invoke-RestMethod -Uri "http://127.0.0.1:$p/api/ping" -TimeoutSec 1; if ($r.app -in 'deskside-office', 'agent-office') { Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$p/api/shutdown" -TimeoutSec 3 | Out-Null; Start-Sleep -Seconds 2 } } catch { } }
'@
$stopEnc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($stop))
& $iscc "/DAppVersion=$version" "/DStageDir=$Stage" "/DOutDir=$Dist" "/DStopCmd=$stopEnc" (Join-Path $PSScriptRoot 'deskside-office.iss')
if ($LASTEXITCODE -ne 0) { throw 'Inno Setup compile ไม่สำเร็จ' }
$exe = Join-Path $Dist "DesksideOffice-Setup-$version.exe"
Write-Host ("เสร็จแล้ว: {0} ({1:N0} MB)" -f $exe, ((Get-Item $exe).Length / 1MB)) -ForegroundColor Green
