@echo off
rem Double-click to open Deskside Office
set "AO_ROOT=%~dp0"
start "" /min powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command "$env:DESKSIDE_ROOT=$env:AO_ROOT; Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $env:AO_ROOT 'windows\launcher.ps1') | Invoke-Expression"
