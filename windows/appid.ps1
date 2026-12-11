# One taskbar button for Deskside Office: Edge/Chrome name an --app window after its URL and profile
# (e.g. "MSEdge.127.0.0.1_/.chrome.Default"), which matches nothing the launcher shortcut says, so a pinned
# "Deskside Office" and the open window sat side by side. Both get the same AppUserModelID instead.
# Loaded with Invoke-Expression by launcher.ps1 and install-shortcut.ps1 (ASCII only, no BOM needed).

$AoAppId = 'AgentOffice.App'
if (-not ('AoAppId' -as [type])) {
  Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class AoAppId {
  [StructLayout(LayoutKind.Sequential, Pack = 4)]
  public struct PK { public Guid f; public int p; }

  [StructLayout(LayoutKind.Sequential)]
  public class PV { public ushort vt; public ushort r1, r2, r3; public IntPtr p; public IntPtr p2; }

  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore {
    [PreserveSig] int GetCount(out uint c);
    [PreserveSig] int GetAt(uint i, out PK k);
    [PreserveSig] int GetValue(ref PK k, [Out] PV v);
    [PreserveSig] int SetValue(ref PK k, [In] PV v);
    [PreserveSig] int Commit();
  }

  [ComImport, Guid("0000010b-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPersistFile {
    [PreserveSig] int GetClassID(out Guid g);
    [PreserveSig] int IsDirty();
    [PreserveSig] int Load([MarshalAs(UnmanagedType.LPWStr)] string f, int mode);
    [PreserveSig] int Save([MarshalAs(UnmanagedType.LPWStr)] string f, bool remember);
    [PreserveSig] int SaveCompleted([MarshalAs(UnmanagedType.LPWStr)] string f);
    [PreserveSig] int GetCurFile([MarshalAs(UnmanagedType.LPWStr)] out string f);
  }

  [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class ShellLink { }

  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr h, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IPropertyStore ps);
  [DllImport("ole32.dll")] static extern int PropVariantClear([In, Out] PV v);

  static PK Key(int id) { PK k = new PK(); k.f = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"); k.p = id; return k; }

  static string Read(IPropertyStore ps, int id) {
    PK k = Key(id); PV v = new PV();
    if (ps.GetValue(ref k, v) != 0) return null;
    string s = v.vt == 31 ? Marshal.PtrToStringUni(v.p) : null;
    PropVariantClear(v);
    return s;
  }

  static void Write(IPropertyStore ps, int id, string s) {
    PK k = Key(id); PV v = new PV(); v.vt = 31; v.p = Marshal.StringToCoTaskMemUni(s);
    try { ps.SetValue(ref k, v); } finally { Marshal.FreeCoTaskMem(v.p); }
  }

  // Visible browser windows of these processes; returns how many there are (all carry the ID afterwards).
  // Relaunch* tell Windows what "pin to taskbar" on the window should start: the launcher, not a bare browser.
  public static int SetWindows(int[] pids, string id, string relaunch, string name, string icon) {
    HashSet<uint> want = new HashSet<uint>();
    foreach (int p in pids) want.Add((uint)p);
    List<IntPtr> found = new List<IntPtr>();
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (!want.Contains(pid) || !IsWindowVisible(h)) return true;
      StringBuilder c = new StringBuilder(64); GetClassName(h, c, 64);
      if (c.ToString().StartsWith("Chrome_WidgetWin")) found.Add(h);
      return true;
    }, IntPtr.Zero);
    Guid g = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99");
    foreach (IntPtr h in found) {
      IPropertyStore ps;
      if (SHGetPropertyStoreForWindow(h, ref g, out ps) != 0 || ps == null) continue;
      try {
        if (Read(ps, 5) == id) continue;
        if (!string.IsNullOrEmpty(relaunch)) { Write(ps, 2, relaunch); Write(ps, 4, name); Write(ps, 3, icon); }
        Write(ps, 5, id);
      } finally { Marshal.ReleaseComObject(ps); }
    }
    return found.Count;
  }

  public static string GetLink(string path) {
    IPersistFile f = (IPersistFile)new ShellLink();
    try {
      if (f.Load(path, 0) != 0) return null;
      return Read((IPropertyStore)f, 5);
    } finally { Marshal.ReleaseComObject(f); }
  }

  // Writes the ID into a .lnk; false when it already had it.
  public static bool SetLink(string path, string id) {
    IPersistFile f = (IPersistFile)new ShellLink();
    try {
      if (f.Load(path, 2) != 0) throw new Exception("cannot open " + path);
      IPropertyStore ps = (IPropertyStore)f;
      if (Read(ps, 5) == id) return false;
      Write(ps, 5, id);
      ps.Commit();
      int hr = f.Save(null, true);
      if (hr != 0) throw new Exception("cannot save " + path + " (0x" + hr.ToString("x") + ")");
      return true;
    } finally { Marshal.ReleaseComObject(f); }
  }
}
'@
}
