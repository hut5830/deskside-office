# Now playing on this PC (Windows media sessions: Spotify, YouTube Music in Chrome/Edge, anything the media keys control).
# Run by lib/media.js: prints one JSON line whenever something changes, reads commands one per line on stdin:
#   play | pause | resume | next | prev | seek <sec> | shuffle | repeat | sel <session id or empty> | vol <0..1> <pan -1..1> | restore
# "vol" sets the volume of the playing app only (Windows' per-app mixer) with a left/right balance: the office speaker.
# The app's own volume is noted before the first change (data/media-vol.json) and put back on "restore", on exit,
# and at the next start if this process was killed first.
# ASCII only; Windows PowerShell 5.1 (WinRT types load there).
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Media.MediaPlaybackAutoRepeatMode, Windows.Media, ContentType = WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
function Wait-Op($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); [void]$task.Wait(4000); if ($task.IsCompleted -and -not $task.IsFaulted) { $task.Result } else { $null } }

# Per-app volume (Core Audio): every audio session of the processes with this name, on the default output
if (-not ('AoAppVol' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;

public static class AoAppVol {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator { int NotImpl1(); [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice dev); }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice { [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionManager2 { int NotImpl1(); int NotImpl2(); [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator e); }
  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionEnumerator { [PreserveSig] int GetCount(out int n); [PreserveSig] int GetSession(int i, out IAudioSessionControl2 s); }
  [ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl2 {
    int NotImpl0(); int NotImpl1(); int NotImpl2(); int NotImpl3(); int NotImpl4(); int NotImpl5(); int NotImpl6(); int NotImpl7(); int NotImpl8();
    int NotImpl9(); int NotImpl10(); [PreserveSig] int GetProcessId(out uint pid);
  }
  [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISimpleAudioVolume { [PreserveSig] int SetMasterVolume(float v, ref Guid ctx); [PreserveSig] int GetMasterVolume(out float v); }
  [ComImport, Guid("1C158861-B533-4B30-B1CF-E853E51C59B8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IChannelAudioVolume {
    [PreserveSig] int GetChannelCount(out uint n); [PreserveSig] int SetChannelVolume(uint i, float v, ref Guid ctx);
    [PreserveSig] int GetChannelVolume(uint i, out float v);
  }

  static List<object> Sessions(string name) {
    List<object> got = new List<object>();
    IMMDeviceEnumerator en = (IMMDeviceEnumerator)new MMDeviceEnumerator();
    IMMDevice dev;
    if (en.GetDefaultAudioEndpoint(0, 1, out dev) != 0) return got;
    Guid iid = typeof(IAudioSessionManager2).GUID; object o;
    if (dev.Activate(ref iid, 23, IntPtr.Zero, out o) != 0) return got;
    IAudioSessionEnumerator se;
    if (((IAudioSessionManager2)o).GetSessionEnumerator(out se) != 0) return got;
    int n; se.GetCount(out n);
    for (int i = 0; i < n; i++) {
      IAudioSessionControl2 s; if (se.GetSession(i, out s) != 0 || s == null) continue;
      uint pid; if (s.GetProcessId(out pid) != 0 || pid == 0) continue;
      string pn; try { pn = Process.GetProcessById((int)pid).ProcessName; } catch { continue; }
      if (string.Equals(pn, name, StringComparison.OrdinalIgnoreCase)) got.Add(s);
    }
    return got;
  }
  // master volume of the first session (-1 = this app makes no sound right now)
  public static float Get(string name) {
    foreach (object s in Sessions(name)) { float v; if (((ISimpleAudioVolume)s).GetMasterVolume(out v) == 0) return v; }
    return -1;
  }
  // level 0..1, pan -1 (left) .. 1 (right); returns how many sessions took it
  public static int Set(string name, float level, float pan) {
    Guid g = Guid.Empty; int n = 0;
    float l = pan > 0 ? 1 - pan : 1, r = pan < 0 ? 1 + pan : 1;
    foreach (object s in Sessions(name)) {
      ((ISimpleAudioVolume)s).SetMasterVolume(Math.Max(0, Math.Min(1, level)), ref g);
      IChannelAudioVolume ch = s as IChannelAudioVolume;
      uint c; if (ch != null && ch.GetChannelCount(out c) == 0 && c >= 2) { ch.SetChannelVolume(0, l, ref g); ch.SetChannelVolume(1, r, ref g); for (uint i = 2; i < c; i++) ch.SetChannelVolume(i, (l + r) / 2, ref g); }
      n++;
    }
    return n;
  }
}
'@
}

$mgr = Wait-Op ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
if (-not $mgr) { '{"error":"no media manager"}'; exit 1 }

# the process behind a media session's app id (Spotify.exe, Chrome._crx_..., MSEdge, ...)
function Get-Proc([string]$id) {
  if ($id -match 'spotify') { return 'Spotify' }
  if ($id -match '^chrome') { return 'chrome' }
  if ($id -match 'msedge|microsoftedge') { return 'msedge' }
  if ($id -match 'firefox') { return 'firefox' }
  return ($id -replace '^.*[\\/]', '' -replace '!.*$', '' -replace '\.exe$', '')
}

# volumes before we touched them: {proc: level}; kept on disk so a killed helper can still put them back next time
$volFile = if ($env:AO_MEDIA_VOL) { $env:AO_MEDIA_VOL } else { Join-Path $env:TEMP 'deskside-office-media-vol.json' }
$saved = @{}
function Restore-Vol {
  foreach ($k in @($saved.Keys)) { try { [void][AoAppVol]::Set($k, [float]$saved[$k], 0) } catch { } }
  $script:saved = @{}
  Remove-Item -LiteralPath $volFile -ErrorAction SilentlyContinue
}
if (Test-Path -LiteralPath $volFile) {
  try { $o = Get-Content -Raw -LiteralPath $volFile | ConvertFrom-Json; foreach ($p in $o.PSObject.Properties) { $saved[$p.Name] = [float]$p.Value } } catch { }
  Restore-Vol
}

# album art as a data: URL. The stream comes back as a bare COM object PowerShell cannot call into,
# so its interfaces are reached through reflection.
function Get-Art($props) {
  try {
    if (-not $props.Thumbnail) { return '' }
    $s = Wait-Op ($props.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    if (-not $s) { return '' }
    $size = [Windows.Storage.Streams.IRandomAccessStream].GetProperty('Size').GetValue($s)
    if ($size -le 0 -or $size -gt 400000) { return '' }
    $mime = [Windows.Storage.Streams.IContentTypeProvider].GetProperty('ContentType').GetValue($s)
    $ns = [System.IO.WindowsRuntimeStreamExtensions].GetMethod('AsStreamForRead', [Type[]]@([Windows.Storage.Streams.IInputStream])).Invoke($null, @($s))
    $ms = New-Object System.IO.MemoryStream
    $ns.CopyTo($ms)
    if (-not $mime) { $mime = 'image/png' }
    return "data:$mime;base64," + [Convert]::ToBase64String($ms.ToArray())
  } catch { return '' }
}

$sel = ''   # the session picked in the app ('' = whatever Windows calls current)
function Get-Cur {
  if ($sel) { foreach ($s in $mgr.GetSessions()) { if ($s.SourceAppUserModelId -eq $sel) { return $s } } }
  return $mgr.GetCurrentSession()
}

function Invoke-MediaCmd([string]$line) {
  $a = $line.Trim() -split '\s+', 2
  $cmd = $a[0]; $arg = if ($a.Count -gt 1) { $a[1] } else { '' }
  if ($cmd -eq 'sel') { $script:sel = $arg; return }
  if ($cmd -eq 'restore') { Restore-Vol; return }
  $cur = Get-Cur
  if (-not $cur) { return }
  switch ($cmd) {
    'play' { [void](Wait-Op ($cur.TryTogglePlayPauseAsync()) ([bool])) }
    'pause' { [void](Wait-Op ($cur.TryPauseAsync()) ([bool])) }
    'resume' { [void](Wait-Op ($cur.TryPlayAsync()) ([bool])) }
    'next' { [void](Wait-Op ($cur.TrySkipNextAsync()) ([bool])) }
    'prev' { [void](Wait-Op ($cur.TrySkipPreviousAsync()) ([bool])) }
    'seek' {
      $tl = $cur.GetTimelineProperties()
      $ticks = [int64]([double]$arg * 10000000) + $tl.StartTime.Ticks
      [void](Wait-Op ($cur.TryChangePlaybackPositionAsync($ticks)) ([bool]))
    }
    'shuffle' { $pb = $cur.GetPlaybackInfo(); [void](Wait-Op ($cur.TryChangeShuffleActiveAsync(-not [bool]$pb.IsShuffleActive)) ([bool])) }
    'repeat' {
      $pb = $cur.GetPlaybackInfo()
      $next = switch ("$($pb.AutoRepeatMode)") { 'List' { 'Track' } 'Track' { 'None' } default { 'List' } }
      [void](Wait-Op ($cur.TryChangeAutoRepeatModeAsync([Windows.Media.MediaPlaybackAutoRepeatMode]$next)) ([bool]))
    }
    'vol' {
      $v = $arg -split '\s+'
      $proc = Get-Proc $cur.SourceAppUserModelId
      if (-not $saved.ContainsKey($proc)) {
        $was = [AoAppVol]::Get($proc)
        if ($was -lt 0) { return }   # no sound from it yet: nothing to note or change
        $saved[$proc] = $was
        try { ($saved | ConvertTo-Json -Compress) | Set-Content -LiteralPath $volFile -Encoding ASCII } catch { }
      }
      [void][AoAppVol]::Set($proc, [float]$v[0], $(if ($v.Count -gt 1) { [float]$v[1] } else { 0 }))
    }
  }
}

$last = ''; $lastTrack = ''; $art = ''; $nextPoll = [DateTime]::MinValue
# Console.In reads synchronously even when asked for async; a StreamReader over stdin really waits in the background
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
$read = $stdin.ReadLineAsync()
try {
  while ($true) {
    $acted = $false
    while ($read.IsCompleted) {
      if ($null -eq $read.Result) { return }   # the server went away
      $line = "$($read.Result)"
      $read = $stdin.ReadLineAsync()
      try { Invoke-MediaCmd $line; if ($line -notmatch '^vol ') { $acted = $true } } catch { }
    }
    if ($acted) { $nextPoll = [DateTime]::MinValue; Start-Sleep -Milliseconds 150 }   # report right after a command
    if ([DateTime]::Now -ge $nextPoll) {
      $nextPoll = [DateTime]::Now.AddMilliseconds(700)
      $o = @{ on = $false }
      try {
        $cur = Get-Cur
        $list = @($mgr.GetSessions() | ForEach-Object { $_.SourceAppUserModelId })
        if ($cur) {
          $p = Wait-Op ($cur.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
          $pb = $cur.GetPlaybackInfo()
          $tl = $cur.GetTimelineProperties()
          $track = if ($p) { "$($p.Title)|$($p.Artist)" } else { '' }
          if ($track -ne $lastTrack) { $lastTrack = $track; $art = if ($p) { Get-Art $p } else { '' } }
          $proc = Get-Proc $cur.SourceAppUserModelId
          $o = @{
            on = [bool]($p -and $p.Title)
            id = $cur.SourceAppUserModelId
            sessions = $list
            title = if ($p) { $p.Title } else { '' }
            artist = if ($p) { $p.Artist } else { '' }
            album = if ($p) { $p.AlbumTitle } else { '' }
            playing = ("$($pb.PlaybackStatus)" -eq 'Playing')
            canNext = [bool]$pb.Controls.IsNextEnabled
            canPrev = [bool]$pb.Controls.IsPreviousEnabled
            canSeek = [bool]$pb.Controls.IsPlaybackPositionEnabled
            canShuffle = [bool]$pb.Controls.IsShuffleEnabled
            canRepeat = [bool]$pb.Controls.IsRepeatEnabled
            shuffle = [bool]$pb.IsShuffleActive
            repeat = "$($pb.AutoRepeatMode)"
            pos = [int]($tl.Position.TotalSeconds - $tl.StartTime.TotalSeconds)
            dur = [int]($tl.EndTime.TotalSeconds - $tl.StartTime.TotalSeconds)
            at = [int64](($tl.LastUpdatedTime.UtcDateTime - [datetime]'1970-01-01').TotalMilliseconds)
            vol = if ($saved.ContainsKey($proc)) { [math]::Round($saved[$proc], 2) } else { [math]::Round([AoAppVol]::Get($proc), 2) }
            art = $art
          }
        }
      } catch { $o = @{ on = $false; error = $_.Exception.Message } }
      $j = $o | ConvertTo-Json -Compress
      if ($j -ne $last) { $last = $j; [Console]::Out.WriteLine($j); [Console]::Out.Flush() }
    }
    Start-Sleep -Milliseconds 80
  }
} finally { Restore-Vol }
