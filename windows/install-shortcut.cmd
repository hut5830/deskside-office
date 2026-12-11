@echo off
rem Creates Deskside Office shortcuts on the Desktop and in the Start Menu
chcp 65001 >nul
set "AO_ROOT=%~dp0.."
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$env:DESKSIDE_ROOT=$env:AO_ROOT; Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $env:AO_ROOT 'windows\install-shortcut.ps1') | Invoke-Expression"
if errorlevel 1 (
  echo.
  echo Shortcut was not created. Details: data\install-shortcut.log
  echo Workaround: right-click "Deskside Office.cmd" - Send to - Desktop ^(create shortcut^)
  pause
)
