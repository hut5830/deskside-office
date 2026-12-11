; Deskside Office installer (Inno Setup 6). Build with installer\build.ps1, which fills these in:
;   AppVersion, StageDir (the files to install), OutDir, StopCmd (encoded PowerShell that stops a running office)
; Per-user install (no admin): %LOCALAPPDATA%\Programs\Deskside Office. The person's data stays in {app}\data
; and {app}\office.config.json, which the installer never ships, so an upgrade keeps them.

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#ifndef StageDir
  #define StageDir "..\dist\stage"
#endif
#ifndef OutDir
  #define OutDir "..\dist"
#endif
#ifndef StopCmd
  #define StopCmd ""
#endif

#define PS "{sys}\WindowsPowerShell\v1.0\powershell.exe"
; the same command line install-shortcut.ps1 gives its shortcuts: the launcher read through Invoke-Expression,
; so a machine that blocks .ps1 files by policy still opens it
#define Launch "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command """"$env:DESKSIDE_ROOT='{app}'; Get-Content -Raw -Encoding UTF8 -LiteralPath '{app}\windows\launcher.ps1' | Invoke-Expression"""""
#define LaunchBg "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command """"$env:DESKSIDE_BACKGROUND='1'; $env:DESKSIDE_ROOT='{app}'; Get-Content -Raw -Encoding UTF8 -LiteralPath '{app}\windows\launcher.ps1' | Invoke-Expression"""""
#define ClaudeSetup "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command """"$env:DESKSIDE_ROOT='{app}'; Get-Content -Raw -Encoding UTF8 -LiteralPath '{app}\windows\claude-setup.ps1' | Invoke-Expression"""""
#define ClaudeInstall "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command """"$env:AO_CLAUDE_INSTALL='1'; $env:DESKSIDE_ROOT='{app}'; Get-Content -Raw -Encoding UTF8 -LiteralPath '{app}\windows\claude-setup.ps1' | Invoke-Expression"""""

[Setup]
AppId={{26992653-A015-4E4D-8A39-9AA99C2B98C4}
AppName=Deskside Office
AppVersion={#AppVersion}
AppVerName=Deskside Office {#AppVersion}
AppPublisher=Deskside Office
DefaultDirName={autopf}\Deskside Office
DefaultGroupName=Deskside Office
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
OutputDir={#OutDir}
OutputBaseFilename=DesksideOffice-Setup-{#AppVersion}
SetupIconFile=..\windows\deskside-office.ico
UninstallDisplayIcon={app}\windows\deskside-office.ico
UninstallDisplayName=Deskside Office
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
CloseApplications=no

[Tasks]
Name: "desktopicon"; Description: "สร้างไอคอนบน Desktop"; GroupDescription: "ไอคอน:"
Name: "startup"; Description: "เปิดพร้อม Windows (ทำงานเบื้องหลัง พนักงานรับงานต่อได้ ไม่เปิดหน้าต่าง)"; GroupDescription: "เพิ่มเติม:"; Flags: unchecked

[InstallDelete]
; icons from before the rename (Agent Office), so an upgrade doesn't leave two of each
Type: files; Name: "{autodesktop}\Agent Office.lnk"
Type: files; Name: "{userstartup}\Agent Office.lnk"
Type: filesandordirs; Name: "{autoprograms}\Agent Office"
; old modules are replaced whole, so a package dropped in a newer version does not linger
Type: filesandordirs; Name: "{app}\node_modules"

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
Name: "{group}\Deskside Office"; Filename: "{#PS}"; Parameters: "{#Launch}"; WorkingDir: "{app}"; IconFilename: "{app}\windows\deskside-office.ico"; AppUserModelID: "AgentOffice.App"; Comment: "Deskside Office"
Name: "{group}\ตั้งค่า Claude Code"; Filename: "{#PS}"; Parameters: "{#ClaudeSetup}"; WorkingDir: "{app}"; IconFilename: "{app}\windows\deskside-office.ico"
Name: "{group}\ปิด Deskside Office ที่ทำงานเบื้องหลัง"; Filename: "{app}\windows\stop-background.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\windows\deskside-office.ico"
Name: "{autodesktop}\Deskside Office"; Filename: "{#PS}"; Parameters: "{#Launch}"; WorkingDir: "{app}"; IconFilename: "{app}\windows\deskside-office.ico"; AppUserModelID: "AgentOffice.App"; Tasks: desktopicon
Name: "{userstartup}\Deskside Office"; Filename: "{#PS}"; Parameters: "{#LaunchBg}"; WorkingDir: "{app}"; IconFilename: "{app}\windows\deskside-office.ico"; Tasks: startup

[Run]
; no Claude Code yet: offer to install it (Anthropic's installer, in a window the person watches). Deskside Office opens
; from that window once they have signed in, since the server checks for Claude Code when it starts.
Filename: "{#PS}"; Parameters: "{#ClaudeInstall}"; WorkingDir: "{app}"; Description: "ติดตั้ง Claude Code และเข้าสู่ระบบ (จำเป็นสำหรับงานจริง เสร็จแล้ว Deskside Office จะเปิดเอง)"; Flags: postinstall nowait skipifsilent runhidden; Check: ClaudeMissing
; an update from inside the app (lib/update.js runs this installer with /VERYSILENT /RELAUNCH=1): open the office again
Filename: "{#PS}"; Parameters: "{#Launch}"; WorkingDir: "{app}"; Flags: nowait runhidden; Check: Relaunch
Filename: "{#PS}"; Parameters: "{#Launch}"; WorkingDir: "{app}"; Description: "เปิด Deskside Office"; Flags: postinstall nowait skipifsilent runhidden; Check: not ClaudeMissing
Filename: "{#PS}"; Parameters: "{#Launch}"; WorkingDir: "{app}"; Description: "เปิด Deskside Office เลย (โหมดจำลอง จนกว่าจะติดตั้ง Claude Code)"; Flags: postinstall nowait skipifsilent runhidden unchecked; Check: ClaudeMissing

#if StopCmd != ""
[UninstallRun]
Filename: "{#PS}"; Parameters: "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -EncodedCommand {#StopCmd}"; RunOnceId: "StopOffice"; Flags: runhidden waituntilterminated
#endif

[Code]
// /RELAUNCH=1: started by the app's own update, which stopped the office first
function Relaunch: Boolean;
begin
  Result := ExpandConstant('{param:RELAUNCH|0}') = '1';
end;

// Claude Code on PATH, or where its own installer puts it
function ClaudeMissing: Boolean;
begin
  Result := (FileSearch('claude.exe', GetEnv('PATH')) = '') and (FileSearch('claude.cmd', GetEnv('PATH')) = '')
    and not FileExists(ExpandConstant('{%USERPROFILE}\.local\bin\claude.exe'));
end;

// stop a running office first: its node.exe (runtime\node.exe) would be locked and could not be replaced
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  Result := '';
  if '{#StopCmd}' <> '' then
    Exec(ExpandConstant('{#PS}'), '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -EncodedCommand {#StopCmd}', '', SW_HIDE, ewWaitUntilTerminated, Code);
end;

// the person's own data is not ours to delete without asking
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usPostUninstall then
    if DirExists(ExpandConstant('{app}\data')) or FileExists(ExpandConstant('{app}\office.config.json')) then
      // SuppressibleMsgBox: a silent uninstall (/SUPPRESSMSGBOXES) keeps the data instead of waiting on this question
      if SuppressibleMsgBox('ลบข้อมูลของ Deskside Office ด้วยไหม?' + #13#10#13#10 +
                'การตั้งค่า ทีม งาน ประวัติแชท และโฟลเดอร์ workspace ใน' + #13#10 + ExpandConstant('{app}') + #13#10#13#10 +
                'เลือก No เพื่อเก็บไว้ (ติดตั้งใหม่แล้วใช้ต่อได้)', mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES then
        DelTree(ExpandConstant('{app}'), True, True, True);
end;
