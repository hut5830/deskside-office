# Stops an Deskside Office server that was left working in the background.
$stopped = $false
foreach ($p in 4173..4183) {
  try {
    $r = Invoke-RestMethod -Uri "http://127.0.0.1:$p/api/ping" -TimeoutSec 1
    if ($r.app -in 'deskside-office', 'agent-office') { Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:$p/api/shutdown" -TimeoutSec 3 | Out-Null; $stopped = $true }
  } catch { }
}
$msg = if ($stopped) { 'ปิด Deskside Office ที่ทำงานเบื้องหลังแล้ว' } else { 'ไม่มี Deskside Office ทำงานอยู่' }
try {
  Add-Type -AssemblyName PresentationFramework
  [System.Windows.MessageBox]::Show($msg, 'Deskside Office', 'OK', 'Information') | Out-Null
} catch { Write-Host $msg }
