# Checks that Claude Code is installed, and offers to install it (Anthropic's own installer) and sign in.
# Run by the installer after it copies the files, and by the Start Menu shortcut "ตั้งค่า Claude Code".
# Deskside Office works without it, in practice mode (mock): staff answer with made-up replies and change no files.

$ErrorActionPreference = 'Continue'
function Show-Message([string]$Text, [string]$Buttons = 'OK', [string]$Icon = 'Information') {
  try {
    Add-Type -AssemblyName PresentationFramework
    return [string][System.Windows.MessageBox]::Show($Text, 'Deskside Office', $Buttons, $Icon)
  } catch { Write-Host $Text; return 'OK' }
}
# a script for a new visible window, passed encoded so quotes and new lines survive Start-Process
function Start-Window([string]$Script, [switch]$Stay) {
  $enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($Script))
  $a = @('-NoProfile', '-ExecutionPolicy', 'Bypass'); if ($Stay) { $a += '-NoExit' }
  Start-Process powershell.exe -ArgumentList ($a + @('-EncodedCommand', $enc))
}
function Find-Claude {
  $c = Get-Command claude -ErrorAction SilentlyContinue
  if ($c) { return $c.Source }
  $p = Join-Path $env:USERPROFILE '.local\bin\claude.exe'
  if (Test-Path -LiteralPath $p) { return $p }
  return $null
}

$install = $env:AO_CLAUDE_INSTALL -eq '1'   # from the installer's last page: the person already ticked "install"
$Root = [string]$(if ($env:DESKSIDE_ROOT) { $env:DESKSIDE_ROOT } else { $env:AGENT_OFFICE_ROOT })
$found = Find-Claude
if ($found) {
  if (-not $install) {
    $ans = Show-Message "พบ Claude Code แล้ว`n$found`n`nเปิดหน้าต่างเข้าสู่ระบบ (login) หรือเปลี่ยนบัญชีไหม?" 'YesNo' 'Question'
    if ($ans -eq 'Yes') {
      $q = $found.Replace("'", "''")
      Start-Window "Write-Host 'พิมพ์ /login แล้วทำตามขั้นตอนในเบราว์เซอร์ เสร็จแล้วปิดหน้าต่างนี้ได้เลย' -ForegroundColor Yellow; & '$q'" -Stay
    }
  }
  exit 0
}

$ans = if ($install) { 'Yes' } else { Show-Message ("Deskside Office ให้พนักงานทำงานด้วย Claude Code ซึ่งยังไม่ได้ติดตั้งในเครื่องนี้`n`n" +
  "ติดตั้งตอนนี้ไหม? (ใช้ตัวติดตั้งของ Anthropic ต้องต่ออินเทอร์เน็ต และต้องมีบัญชี Claude แบบ Pro/Max หรือ API)`n`n" +
  "ถ้ายังไม่ติดตั้ง Deskside Office จะเปิดในโหมดจำลอง (ตอบแบบสุ่ม ไม่แก้ไฟล์จริง) ติดตั้งทีหลังได้จาก Start Menu > Deskside Office > ตั้งค่า Claude Code") 'YesNo' 'Question' }
if ($ans -ne 'Yes') { exit 0 }

# A visible window: the person sees the download, then Claude Code starts so they can sign in
$cmd = @'
Write-Host 'กำลังติดตั้ง Claude Code...' -ForegroundColor Yellow
try { Invoke-RestMethod https://claude.ai/install.ps1 | Invoke-Expression } catch { Write-Host $_.Exception.Message -ForegroundColor Red }
$c = Join-Path $env:USERPROFILE '.local\bin\claude.exe'
if (-not (Test-Path -LiteralPath $c)) { $g = Get-Command claude -ErrorAction SilentlyContinue; if ($g) { $c = $g.Source } }
if (Test-Path -LiteralPath $c) {
  Write-Host ''
  Write-Host 'ติดตั้งเสร็จแล้ว ต่อไปคือเข้าสู่ระบบ: ทำตามขั้นตอนที่ Claude Code ถาม (หรือพิมพ์ /login)' -ForegroundColor Green
  Write-Host 'เข้าสู่ระบบเสร็จแล้ว พิมพ์ /exit แล้ว Deskside Office จะเปิดให้' -ForegroundColor Green
  & $c
  $root = '__ROOT__'
  $launcher = if ($root) { Join-Path $root 'windows\launcher.ps1' } else { '' }
  if ($launcher -and (Test-Path -LiteralPath $launcher)) {
    # its own hidden process (it stays in the tray): this window can close
    $env:DESKSIDE_ROOT = $root
    $env:CLAUDE_BIN = $c   # this window's PATH may predate the install
    $q = $launcher.Replace("'", "''")
    Start-Process powershell.exe -WindowStyle Hidden -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-Command', "Get-Content -Raw -Encoding UTF8 -LiteralPath '$q' | Invoke-Expression")
  }
} else {
  Write-Host 'ติดตั้งไม่สำเร็จ ดูข้อความด้านบน หรือติดตั้งเองจาก https://claude.com/claude-code' -ForegroundColor Red
  Read-Host 'กด Enter เพื่อปิด'
}
'@
Start-Window $cmd.Replace('__ROOT__', $Root.Replace("'", "''"))
exit 0
