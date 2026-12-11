@echo off
rem Stops Deskside Office if it was left working in the background
set "AO_ROOT=%~dp0.."
powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "$env:DESKSIDE_ROOT=$env:AO_ROOT; Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $env:AO_ROOT 'windows\stop-background.ps1') | Invoke-Expression"
