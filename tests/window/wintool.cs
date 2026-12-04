// Native half of the window bench (tests/window/run.mjs). Compiled by run.mjs with the csc.exe of
// .NET Framework 4 into the bench's cache folder; never built into the app.
//
// It never synthesises input (no SendInput, mouse_event, keybd_event, SetCursorPos) and never
// calls SetForegroundWindow. Window calls act on the desktop of the calling process: "launch" runs
// on Bruno's desktop and starts the bench on a desktop of its own; every other command is called
// from inside that desktop and only sees the bench's windows.
//
//   launch <desktop> <monitor.jsonl> <exe> [args...]
//       Creates the desktop, a kill-on-close job, starts <exe> on that desktop inside the job
//       (std handles passed through), samples Bruno's desktop every 100 ms into monitor.jsonl
//       (foreground window and its pid, cursor, last input tick, the job's pids, any window of a
//       job pid on his desktop), waits for <exe>, kills what is left in the job, prints a JSON
//       verdict on its last stdout line and exits 0 (clean) or 3 (a check failed).
//   probe                     JSON: this process's desktop, the input desktop, the taskbar window
//   list <pid,pid,...>        JSON: the windows of those pids on this desktop
//   info <hwnd>               JSON: one window (rect, client, style, DWM attributes)
//   print <hwnd> <out.png> [flags]   PrintWindow into a PNG (flags default 2, PW_RENDERFULLCONTENT)
//   hittest <hwnd> <x> <y>    WM_NCHITTEST by SendMessage, x y in window coordinates (physical px)
//   procs <pid,...>           JSON: every process descending from those pids, with command lines
//   colours <file.png>        JSON: size and distinct colours on a 64x64 grid (a blank capture has 1)
//   input                     JSON: tick, the session's last input tick, the foreground seen from here
//   sysclose <hwnd>           WM_SYSCOMMAND SC_CLOSE by message: what the native X does
//   ncdblclick <hwnd> <x> <y> WM_NCLBUTTONDBLCLK on HTCAPTION by message: a caption double click
//   movebench <hwnd> <steps> <everyMs> <sizemove 0|1> <pid,...>
//       A stand-in for a drag with no mouse: moves the window <steps> times by SetWindowPos (the
//       call returns once the window's thread handled WM_WINDOWPOSCHANGING/CHANGED and WM_MOVE),
//       one step every <everyMs> ms, along a small loop, and times each call and the WM_NULL round
//       trip right after it (work the move left queued on that thread). With sizemove 1 the steps
//       sit between WM_ENTERSIZEMOVE and WM_EXITSIZEMOVE, as in Windows' own move loop. Also the
//       WM_NULL round trip at rest before, and the CPU time of the pids and their descendants
//       spent during the moves. Puts the window back where it was.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Management;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

static class W
{
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct STARTUPINFO
    {
        public int cb; public string lpReserved; public string lpDesktop; public string lpTitle;
        public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }

    [StructLayout(LayoutKind.Sequential)]
    public struct JOBOBJECT_BASIC_LIMIT_INFORMATION
    {
        public long PerProcessUserTimeLimit, PerJobUserTimeLimit; public uint LimitFlags;
        public UIntPtr MinimumWorkingSetSize, MaximumWorkingSetSize; public uint ActiveProcessLimit;
        public UIntPtr Affinity; public uint PriorityClass, SchedulingClass;
    }
    [StructLayout(LayoutKind.Sequential)]
    public struct IO_COUNTERS { public ulong a, b, c, d, e, f; }
    [StructLayout(LayoutKind.Sequential)]
    public struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION
    {
        public JOBOBJECT_BASIC_LIMIT_INFORMATION Basic; public IO_COUNTERS Io;
        public UIntPtr ProcessMemoryLimit, JobMemoryLimit, PeakProcessMemoryUsed, PeakJobMemoryUsed;
    }

    public delegate bool EnumProc(IntPtr h, IntPtr l);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern IntPtr CreateDesktop(string name, IntPtr dev, IntPtr mode, uint flags, uint access, IntPtr sa);
    [DllImport("user32.dll")] public static extern bool CloseDesktop(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr GetThreadDesktop(int tid);
    [DllImport("user32.dll", SetLastError = true)] public static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint access);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern bool GetUserObjectInformation(IntPtr h, int index, StringBuilder info, int len, out int needed);
    [DllImport("user32.dll")] public static extern IntPtr GetProcessWindowStation();
    [DllImport("kernel32.dll")] public static extern int GetCurrentThreadId();

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern bool CreateProcess(string app, StringBuilder cmd, IntPtr pa, IntPtr ta, bool inherit, uint flags,
        IntPtr env, string cwd, ref STARTUPINFO si, out PROCESS_INFORMATION pi);
    [DllImport("kernel32.dll")] public static extern uint ResumeThread(IntPtr h);
    [DllImport("kernel32.dll")] public static extern uint WaitForSingleObject(IntPtr h, uint ms);
    [DllImport("kernel32.dll")] public static extern bool GetExitCodeProcess(IntPtr h, out uint code);
    [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll")] public static extern IntPtr GetStdHandle(int n);
    [DllImport("kernel32.dll")] public static extern bool SetHandleInformation(IntPtr h, uint mask, uint flags);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr CreateJobObject(IntPtr sa, string name);
    [DllImport("kernel32.dll")] public static extern bool SetInformationJobObject(IntPtr job, int cls, ref JOBOBJECT_EXTENDED_LIMIT_INFORMATION info, int len);
    [DllImport("kernel32.dll")] public static extern bool AssignProcessToJobObject(IntPtr job, IntPtr proc);
    [DllImport("kernel32.dll")] public static extern bool QueryInformationJobObject(IntPtr job, int cls, IntPtr info, int len, IntPtr ret);
    [DllImport("kernel32.dll")] public static extern bool TerminateJobObject(IntPtr job, uint code);
    [DllImport("kernel32.dll")] public static extern uint GetTickCount();

    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO i);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
    [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr parent, EnumProc f, IntPtr l);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref POINT p);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] public static extern IntPtr GetWindowLongPtr(IntPtr h, int i);
    [DllImport("user32.dll", EntryPoint = "GetClassLongPtrW")] public static extern IntPtr GetClassLongPtr(IntPtr h, int i);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
    [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr h, int msg, IntPtr w, IntPtr l, uint flags, uint ms, out IntPtr result);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string cls, string title);
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int size);
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);
}

static class Program
{
    static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };

    static int Main(string[] args)
    {
        // Per monitor v2: rects and captures in physical pixels, like the app sees them
        W.SetProcessDpiAwarenessContext(new IntPtr(-4));
        try
        {
            switch (args.Length > 0 ? args[0] : "")
            {
                case "launch": return Launch(args);
                case "probe": Out(Probe()); return 0;
                case "list": Out(List(ParsePids(args[1]))); return 0;
                case "info": Out(Info(Hwnd(args[1]))); return 0;
                case "print": Out(Print(Hwnd(args[1]), args[2], args.Length > 3 ? uint.Parse(args[3]) : 2u)); return 0;
                case "hittest": Out(HitTest(Hwnd(args[1]), int.Parse(args[2]), int.Parse(args[3]))); return 0;
                case "procs": Out(Procs(ParsePids(args[1]))); return 0;
                case "colours": Out(Colours(args[1])); return 0;
                case "input": Out(InputState()); return 0;
                case "sysclose": Out(Message(Hwnd(args[1]), 0x0112 /* WM_SYSCOMMAND */, new IntPtr(0xF060) /* SC_CLOSE */, IntPtr.Zero)); return 0;
                case "ncdblclick": Out(NcDoubleClick(Hwnd(args[1]), int.Parse(args[2]), int.Parse(args[3]))); return 0;
                case "movebench": Out(MoveBench(Hwnd(args[1]), int.Parse(args[2]), int.Parse(args[3]), args[4] == "1", ParsePids(args[5]))); return 0;
                default: Console.Error.WriteLine("usage: see the header of wintool.cs"); return 2;
            }
        }
        catch (Exception e)
        {
            Out(new Dictionary<string, object> { { "error", e.GetType().Name + ": " + e.Message } });
            return 1;
        }
    }

    static void Out(object o) { Console.Out.WriteLine(Json.Serialize(o)); Console.Out.Flush(); }
    static IntPtr Hwnd(string s) { return new IntPtr(long.Parse(s)); }
    static HashSet<int> ParsePids(string s)
    {
        var set = new HashSet<int>();
        foreach (var p in s.Split(',')) if (p.Trim().Length > 0) set.Add(int.Parse(p));
        return set;
    }

    static string DeskName(IntPtr desk)
    {
        if (desk == IntPtr.Zero) return null;
        var sb = new StringBuilder(256); int needed;
        return W.GetUserObjectInformation(desk, 2 /* UOI_NAME */, sb, sb.Capacity * 2, out needed) ? sb.ToString() : null;
    }

    static Dictionary<string, object> Probe()
    {
        var input = W.OpenInputDesktop(0, false, 0x0001 /* DESKTOP_READOBJECTS */);
        var r = new Dictionary<string, object> {
            { "pid", Process.GetCurrentProcess().Id },
            { "desktop", DeskName(W.GetThreadDesktop(W.GetCurrentThreadId())) },
            { "station", DeskName(W.GetProcessWindowStation()) },
            { "inputDesktop", DeskName(input) },
            // The taskbar: found only on Bruno's desktop. A tray icon cannot register without it.
            { "taskbar", W.FindWindow("Shell_TrayWnd", null).ToInt64() },
        };
        if (input != IntPtr.Zero) W.CloseDesktop(input);
        return r;
    }

    // ---------- windows on the calling desktop ----------

    static Dictionary<string, object> Rect(W.RECT r)
    {
        return new Dictionary<string, object> { { "x", r.L }, { "y", r.T }, { "w", r.R - r.L }, { "h", r.B - r.T } };
    }

    static List<Dictionary<string, object>> List(HashSet<int> pids)
    {
        var list = new List<Dictionary<string, object>>();
        W.EnumWindows((h, l) =>
        {
            int pid; W.GetWindowThreadProcessId(h, out pid);
            if (pids.Contains(pid)) list.Add(Info(h));
            return true;
        }, IntPtr.Zero);
        return list;
    }

    static Dictionary<string, object> Info(IntPtr h)
    {
        int pid; W.GetWindowThreadProcessId(h, out pid);
        var cls = new StringBuilder(256); W.GetClassName(h, cls, 256);
        var title = new StringBuilder(512); W.GetWindowText(h, title, 512);
        W.RECT r; W.GetWindowRect(h, out r);
        W.RECT c; W.GetClientRect(h, out c);
        var origin = new W.POINT(); W.ClientToScreen(h, ref origin);
        W.RECT frame; bool hasFrame = W.DwmGetWindowAttribute(h, 9 /* EXTENDED_FRAME_BOUNDS */, out frame, 16) == 0;
        int corner, border, cloaked, ncr;
        bool hasCorner = W.DwmGetWindowAttribute(h, 33 /* WINDOW_CORNER_PREFERENCE */, out corner, 4) == 0;
        bool hasBorder = W.DwmGetWindowAttribute(h, 34 /* BORDER_COLOR */, out border, 4) == 0;
        W.DwmGetWindowAttribute(h, 14 /* CLOAKED */, out cloaked, 4);
        W.DwmGetWindowAttribute(h, 1 /* NCRENDERING_ENABLED */, out ncr, 4);
        long style = W.GetWindowLongPtr(h, -16).ToInt64(), ex = W.GetWindowLongPtr(h, -20).ToInt64();
        long clsStyle = W.GetClassLongPtr(h, -26).ToInt64();
        return new Dictionary<string, object> {
            { "hwnd", h.ToInt64() }, { "pid", pid }, { "class", cls.ToString() }, { "title", title.ToString() },
            { "visible", W.IsWindowVisible(h) }, { "minimized", W.IsIconic(h) }, { "maximized", W.IsZoomed(h) },
            { "owner", W.GetWindow(h, 4 /* GW_OWNER */).ToInt64() },
            { "rect", Rect(r) },
            { "client", new Dictionary<string, object> { { "x", origin.X }, { "y", origin.Y }, { "w", c.R }, { "h", c.B } } },
            { "frame", hasFrame ? Rect(frame) : null },
            { "dpi", W.GetDpiForWindow(h) },
            { "style", style }, { "exStyle", ex }, { "classStyle", clsStyle },
            { "styles", new Dictionary<string, object> {
                { "caption", (style & 0x00C00000) == 0x00C00000 }, { "thickFrame", (style & 0x00040000) != 0 },
                { "sysMenu", (style & 0x00080000) != 0 }, { "minimizeBox", (style & 0x00020000) != 0 },
                { "maximizeBox", (style & 0x00010000) != 0 }, { "popup", (style & 0x80000000L) != 0 },
                { "border", (style & 0x00800000) != 0 },
                { "toolWindow", (ex & 0x80) != 0 }, { "topmost", (ex & 0x8) != 0 }, { "layered", (ex & 0x80000) != 0 },
                { "noActivate", (ex & 0x08000000) != 0 }, { "appWindow", (ex & 0x40000) != 0 },
                { "classDropShadow", (clsStyle & 0x00020000) != 0 },
            } },
            // DWMWCP: 0 default, 1 do not round, 2 round, 3 round small; DWMWA_BORDER_COLOR: 0xFFFFFFFF default
            { "dwm", new Dictionary<string, object> {
                { "cornerPreference", hasCorner ? (object)corner : null }, { "borderColor", hasBorder ? (object)(uint)border : null },
                { "cloaked", cloaked }, { "ncRendering", ncr != 0 },
            } },
        };
    }

    static Dictionary<string, object> Print(IntPtr h, string file, uint flags)
    {
        W.RECT r; W.GetWindowRect(h, out r);
        int w = r.R - r.L, hh = r.B - r.T;
        if (w <= 0 || hh <= 0) throw new Exception("window has no size");
        using (var bmp = new Bitmap(w, hh, PixelFormat.Format32bppArgb))
        {
            bool ok;
            using (var g = Graphics.FromImage(bmp))
            {
                g.Clear(Color.FromArgb(0, 255, 0, 255));
                var dc = g.GetHdc();
                ok = W.PrintWindow(h, dc, flags);
                g.ReleaseHdc(dc);
            }
            // Distinct colours on a coarse grid: a blank or single-colour capture says so
            var colours = new HashSet<int>();
            for (int y = 0; y < hh; y += Math.Max(1, hh / 64))
                for (int x = 0; x < w; x += Math.Max(1, w / 64))
                    colours.Add(bmp.GetPixel(x, y).ToArgb());
            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(file)));
            bmp.Save(file, ImageFormat.Png);
            return new Dictionary<string, object> { { "ok", ok }, { "file", file }, { "w", w }, { "h", hh }, { "colours", colours.Count } };
        }
    }

    static Dictionary<string, object> Colours(string file)
    {
        using (var bmp = new Bitmap(file))
        {
            var colours = new HashSet<int>();
            for (int y = 0; y < bmp.Height; y += Math.Max(1, bmp.Height / 64))
                for (int x = 0; x < bmp.Width; x += Math.Max(1, bmp.Width / 64))
                    colours.Add(bmp.GetPixel(x, y).ToArgb());
            return new Dictionary<string, object> { { "w", bmp.Width }, { "h", bmp.Height }, { "colours", colours.Count } };
        }
    }

    /** The session's last input tick (any keyboard or mouse input, injected or real) and the foreground as this desktop sees it */
    static Dictionary<string, object> InputState()
    {
        var li = new W.LASTINPUTINFO { cbSize = 8 }; W.GetLastInputInfo(ref li);
        var fg = W.GetForegroundWindow(); int pid; W.GetWindowThreadProcessId(fg, out pid);
        return new Dictionary<string, object> { { "tick", W.GetTickCount() }, { "lastInput", li.dwTime }, { "foreground", fg.ToInt64() }, { "foregroundPid", pid } };
    }

    static Dictionary<string, object> Message(IntPtr h, int msg, IntPtr w, IntPtr l)
    {
        IntPtr result;
        var ok = W.SendMessageTimeout(h, msg, w, l, 0x2, 3000, out result) != IntPtr.Zero;
        return new Dictionary<string, object> { { "ok", ok }, { "result", result.ToInt64() } };
    }

    /** What Windows does with a double click on the caption: WM_NCLBUTTONDBLCLK with HTCAPTION, as a message (no mouse) */
    static Dictionary<string, object> NcDoubleClick(IntPtr h, int x, int y)
    {
        W.RECT r; W.GetWindowRect(h, out r);
        var l = new IntPtr((((r.T + y) & 0xFFFF) << 16) | ((r.L + x) & 0xFFFF));
        return Message(h, 0x00A3 /* WM_NCLBUTTONDBLCLK */, new IntPtr(2) /* HTCAPTION */, l);
    }

    static Dictionary<string, object> HitTest(IntPtr h, int x, int y)
    {
        W.RECT r; W.GetWindowRect(h, out r);
        int sx = r.L + x, sy = r.T + y;
        var l = new IntPtr(((sy & 0xFFFF) << 16) | (sx & 0xFFFF));
        IntPtr result;
        // SMTO_ABORTIFHUNG: a hung window answers nothing instead of stopping the bench
        var ok = W.SendMessageTimeout(h, 0x0084 /* WM_NCHITTEST */, IntPtr.Zero, l, 0x2, 2000, out result) != IntPtr.Zero;
        return new Dictionary<string, object> { { "ok", ok }, { "code", result.ToInt64() }, { "screen", new[] { sx, sy } } };
    }

    [DllImport("winmm.dll")] static extern uint timeBeginPeriod(uint ms);
    [DllImport("winmm.dll")] static extern uint timeEndPeriod(uint ms);

    static Dictionary<string, object> Stats(List<double> ms)
    {
        if (ms.Count == 0) return null;
        var s = new List<double>(ms); s.Sort();
        Func<double, double> at = q => Math.Round(s[Math.Min(s.Count - 1, (int)Math.Floor(q * s.Count))], 3);
        double sum = 0; foreach (var v in s) sum += v;
        int over16 = 0, over33 = 0; foreach (var v in s) { if (v > 16.7) over16++; if (v > 33.3) over33++; }
        return new Dictionary<string, object> {
            { "n", s.Count }, { "mean", Math.Round(sum / s.Count, 3) }, { "p50", at(0.5) }, { "p90", at(0.9) },
            { "p99", at(0.99) }, { "max", Math.Round(s[s.Count - 1], 3) }, { "over16ms", over16 }, { "over33ms", over33 },
        };
    }

    static double Ping(IntPtr h)
    {
        var sw = Stopwatch.StartNew(); IntPtr r;
        if (W.SendMessageTimeout(h, 0 /* WM_NULL */, IntPtr.Zero, IntPtr.Zero, 0x2, 5000, out r) == IntPtr.Zero) return -1;
        return sw.Elapsed.TotalMilliseconds;
    }

    /** CPU time (ms) of each process of the tree, by name: the app, its WebView2 browser, renderer, GPU and utility processes */
    static Dictionary<int, double> CpuOf(List<int> pids)
    {
        var d = new Dictionary<int, double>();
        foreach (var p in pids)
            try { using (var pr = Process.GetProcessById(p)) d[p] = pr.TotalProcessorTime.TotalMilliseconds; } catch { }
        return d;
    }

    static Dictionary<string, object> MoveBench(IntPtr h, int steps, int everyMs, bool sizeMove, HashSet<int> roots)
    {
        var tree = Procs(roots);
        var pids = new List<int>(); var names = new Dictionary<int, string>();
        foreach (var p in tree)
        {
            int pid = (int)p["pid"]; pids.Add(pid);
            var cmd = (p["cmd"] as string) ?? "";
            var m = System.Text.RegularExpressions.Regex.Match(cmd, "--type=([a-z-]+)");
            names[pid] = p["name"] + (m.Success ? ":" + m.Groups[1].Value : "");
        }
        W.RECT r0; W.GetWindowRect(h, out r0);
        timeBeginPeriod(1);
        try
        {
            var idle = new List<double>();
            for (int i = 0; i < 100; i++) { idle.Add(Ping(h)); Thread.Sleep(2); }
            var cpu0 = CpuOf(pids);
            // The WebView2's own windows inside this one (another process: its browser thread answers them)
            int myPid; W.GetWindowThreadProcessId(h, out myPid);
            var kids = new List<IntPtr>(); var kidInfo = new List<object>();
            W.EnumChildWindows(h, (c, l) =>
            {
                int pid; W.GetWindowThreadProcessId(c, out pid);
                var cls = new StringBuilder(128); W.GetClassName(c, cls, 128);
                kidInfo.Add(new Dictionary<string, object> { { "hwnd", c.ToInt64() }, { "pid", pid }, { "class", cls.ToString() }, { "visible", W.IsWindowVisible(c) } });
                if (pid != myPid) kids.Add(c);
                return true;
            }, IntPtr.Zero);
            var kidIdle = new List<double>();
            foreach (var k in kids) for (int i = 0; i < 30; i++) kidIdle.Add(Ping(k));
            var kidMove = new List<double>();
            var slow = new List<object>();
            var call = new List<double>(); var after = new List<double>(); var step = new List<double>();
            IntPtr res;
            if (sizeMove) W.SendMessageTimeout(h, 0x0231 /* WM_ENTERSIZEMOVE */, IntPtr.Zero, IntPtr.Zero, 0x2, 5000, out res);
            var wall = Stopwatch.StartNew();
            double next = 0;
            for (int i = 0; i < steps; i++)
            {
                while (wall.Elapsed.TotalMilliseconds < next) Thread.Sleep(1);
                // A late step does not bunch the next ones together: the cadence restarts from now
                next = Math.Max(next + everyMs, wall.Elapsed.TotalMilliseconds);
                // A small loop of 60 px radius around the start, so the window comes back near where it was
                double a = i * 2 * Math.PI / 120.0;
                int x = r0.L + (int)Math.Round(60 * Math.Sin(a)), y = r0.T + (int)Math.Round(60 * (1 - Math.Cos(a)) / 2);
                var sw = Stopwatch.StartNew();
                W.SetWindowPos(h, IntPtr.Zero, x, y, 0, 0, 0x1 /* NOSIZE */ | 0x4 /* NOZORDER */ | 0x10 /* NOACTIVATE */);
                double c = sw.Elapsed.TotalMilliseconds;
                double p = Ping(h);
                call.Add(c); after.Add(p); step.Add(c + p);
                if (c + p > 16.7) slow.Add(new[] { Math.Round(wall.Elapsed.TotalMilliseconds), Math.Round(c + p, 1) });
                // Every 4th step, the WebView2's windows too (each ping is a round trip to the browser process)
                if (i % 4 == 0) foreach (var k in kids) kidMove.Add(Ping(k));
            }
            double movedMs = wall.Elapsed.TotalMilliseconds;
            if (sizeMove) W.SendMessageTimeout(h, 0x0232 /* WM_EXITSIZEMOVE */, IntPtr.Zero, IntPtr.Zero, 0x2, 5000, out res);
            var cpu1 = CpuOf(pids);
            W.SetWindowPos(h, IntPtr.Zero, r0.L, r0.T, 0, 0, 0x1 | 0x4 | 0x10);
            var cpu = new Dictionary<string, object>(); double total = 0;
            foreach (var kv in cpu1)
            {
                double d0; if (!cpu0.TryGetValue(kv.Key, out d0)) continue;
                double used = kv.Value - d0; total += used;
                if (used > 0) cpu[kv.Key + " " + names[kv.Key]] = Math.Round(used, 1);
            }
            W.RECT r1; W.GetWindowRect(h, out r1);
            return new Dictionary<string, object> {
                { "steps", steps }, { "everyMs", everyMs }, { "sizeMove", sizeMove }, { "wallMs", Math.Round(movedMs, 1) },
                { "stepsPerSecond", Math.Round(steps * 1000.0 / movedMs, 1) },
                { "idlePing", Stats(idle) }, { "setWindowPos", Stats(call) }, { "pingAfterMove", Stats(after) }, { "step", Stats(step) },
                { "cpuMs", cpu }, { "cpuMsTotal", Math.Round(total, 1) }, { "cpuPercentOfOneCore", Math.Round(100 * total / movedMs, 1) },
                { "backAt", new[] { r1.L, r1.T } }, { "startAt", new[] { r0.L, r0.T } },
                { "children", kidInfo }, { "webviewIdlePing", Stats(kidIdle) }, { "webviewPingDuringMove", Stats(kidMove) },
                { "slowSteps", slow },
            };
        }
        finally { timeEndPeriod(1); }
    }

    static List<Dictionary<string, object>> Procs(HashSet<int> roots)
    {
        var all = new List<Dictionary<string, object>>();
        var parent = new Dictionary<int, int>();
        var rows = new Dictionary<int, ManagementBaseObject>();
        using (var s = new ManagementObjectSearcher("SELECT ProcessId, ParentProcessId, Name, CommandLine FROM Win32_Process"))
            foreach (var o in s.Get())
            {
                int pid = Convert.ToInt32(o["ProcessId"]);
                parent[pid] = Convert.ToInt32(o["ParentProcessId"]);
                rows[pid] = o;
            }
        foreach (var pid in rows.Keys)
        {
            // Walk up to a root (bounded: pids get reused)
            int p = pid; bool mine = false;
            for (int i = 0; i < 16 && !mine; i++) { if (roots.Contains(p)) mine = true; else if (!parent.TryGetValue(p, out p)) break; }
            if (!mine) continue;
            var o = rows[pid];
            all.Add(new Dictionary<string, object> { { "pid", pid }, { "parent", parent[pid] }, { "name", o["Name"] }, { "cmd", o["CommandLine"] } });
        }
        return all;
    }

    // ---------- launch: the hidden desktop, the job and the monitor of Bruno's desktop ----------

    static int JobQueryFailures = 0;

    static List<int> JobPids(IntPtr job)
    {
        var list = new List<int>();
        int size = 8 + 1024 * IntPtr.Size;
        var buf = Marshal.AllocHGlobal(size);
        try
        {
            if (W.QueryInformationJobObject(job, 3 /* BasicProcessIdList */, buf, size, IntPtr.Zero))
            {
                int n = Marshal.ReadInt32(buf, 4);
                for (int i = 0; i < n; i++) list.Add((int)Marshal.ReadIntPtr(buf, 8 + i * IntPtr.Size).ToInt64());
            }
            else
            {
                // An empty list here would read as "nothing alive": the verdict counts the failure instead
                JobQueryFailures++;
            }
        }
        finally { Marshal.FreeHGlobal(buf); }
        return list;
    }

    static string Quote(string a)
    {
        if (a.Length > 0 && a.IndexOfAny(new[] { ' ', '\t', '"' }) < 0) return a;
        var sb = new StringBuilder("\"");
        int slashes = 0;
        foreach (char ch in a)
        {
            if (ch == '\\') { slashes++; continue; }
            if (ch == '"') { sb.Append('\\', slashes * 2 + 1); sb.Append('"'); slashes = 0; continue; }
            sb.Append('\\', slashes); slashes = 0; sb.Append(ch);
        }
        sb.Append('\\', slashes * 2);
        return sb.Append('"').ToString();
    }

    static int Launch(string[] args)
    {
        string deskName = args[1], monitorFile = args[2], exe = args[3];
        var cmd = new StringBuilder(Quote(exe));
        for (int i = 4; i < args.Length; i++) cmd.Append(' ').Append(Quote(args[i]));

        var samples = new List<string>();
        var jobPids = new HashSet<int>();
        object gate = new object();
        IntPtr job = IntPtr.Zero;
        var stop = new ManualResetEvent(false);
        int fgMine = 0, windowsMine = 0, visibleMine = 0, cursorMovesNoInput = 0, n = 0;
        var foregrounds = new HashSet<string>();
        W.POINT lastCursor = new W.POINT(); uint lastTick = 0; bool first = true;
        string ourDesk = DeskName(W.GetThreadDesktop(W.GetCurrentThreadId()));

        Action sample = () =>
        {
            uint tick = W.GetTickCount();
            var fg = W.GetForegroundWindow(); int fgPid; W.GetWindowThreadProcessId(fg, out fgPid);
            W.POINT cur; bool curOk = W.GetCursorPos(out cur);
            var li = new W.LASTINPUTINFO { cbSize = 8 }; W.GetLastInputInfo(ref li);
            List<int> pids;
            lock (gate) { pids = job == IntPtr.Zero ? new List<int>() : JobPids(job); foreach (var p in pids) jobPids.Add(p); }
            var set = new HashSet<int>(pids);
            var mineWins = new List<object>();
            W.EnumWindows((h, l) =>
            {
                int pid; W.GetWindowThreadProcessId(h, out pid);
                if (set.Contains(pid)) mineWins.Add(new Dictionary<string, object> { { "hwnd", h.ToInt64() }, { "pid", pid }, { "visible", W.IsWindowVisible(h) } });
                return true;
            }, IntPtr.Zero);
            bool fgIsMine = set.Contains(fgPid);
            if (fgIsMine) fgMine++;
            windowsMine += mineWins.Count;
            foreach (Dictionary<string, object> mw in mineWins) if ((bool)mw["visible"]) visibleMine++;
            foregrounds.Add(fgPid.ToString());
            // A move with no keyboard or mouse input since shortly before the previous sample: only a
            // program (SetCursorPos) moves the cursor that way. The 100 ms of slack covers an input
            // that landed between the previous sample's cursor read and its last-input read.
            if (!first && curOk && (cur.X != lastCursor.X || cur.Y != lastCursor.Y) && (int)(li.dwTime - (lastTick - 100)) < 0) cursorMovesNoInput++;
            first = false; lastCursor = cur; lastTick = tick; n++;
            samples.Add(Json.Serialize(new Dictionary<string, object> {
                { "t", tick }, { "fg", fg.ToInt64() }, { "fgPid", fgPid }, { "fgMine", fgIsMine },
                { "cursor", curOk ? new[] { cur.X, cur.Y } : null }, { "lastInput", li.dwTime },
                { "jobPids", pids }, { "myWindowsOnYourDesktop", mineWins },
            }));
        };
        // The caller (run.mjs) gone means nobody waits for this run: kill the job and leave, so no
        // process stays alive unseen on the bench desktop
        Process caller = null;
        int callerPid;
        if (int.TryParse(Environment.GetEnvironmentVariable("QP_BENCH_CALLER") ?? "", out callerPid))
            try { caller = Process.GetProcessById(callerPid); } catch { }
        var monitor = new Thread(() =>
        {
            while (!stop.WaitOne(100))
            {
                sample();
                if (caller != null && caller.HasExited)
                {
                    lock (gate) { if (job != IntPtr.Zero) W.TerminateJobObject(job, 1); }
                    Console.Error.WriteLine("wintool: the caller exited, the bench job was killed");
                    Environment.Exit(4);
                }
            }
        }) { IsBackground = true };
        // Baseline before anything exists
        for (int i = 0; i < 5; i++) { sample(); Thread.Sleep(100); }
        monitor.Start();

        // GENERIC_ALL on the new desktop; its windows never reach the input desktop
        IntPtr desk = W.CreateDesktop(deskName, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero);
        if (desk == IntPtr.Zero) throw new Exception("CreateDesktop failed: " + Marshal.GetLastWin32Error());
        lock (gate)
        {
            job = W.CreateJobObject(IntPtr.Zero, null);
            var info = new W.JOBOBJECT_EXTENDED_LIMIT_INFORMATION();
            info.Basic.LimitFlags = 0x2000; // KILL_ON_JOB_CLOSE
            if (!W.SetInformationJobObject(job, 9, ref info, Marshal.SizeOf(info))) throw new Exception("job limits failed");
        }

        var si = new W.STARTUPINFO();
        si.cb = Marshal.SizeOf(si);
        si.lpDesktop = DeskName(W.GetProcessWindowStation()) + "\\" + deskName;
        si.dwFlags = 0x100; // STARTF_USESTDHANDLES
        si.hStdInput = W.GetStdHandle(-10); si.hStdOutput = W.GetStdHandle(-11); si.hStdError = W.GetStdHandle(-12);
        foreach (var hnd in new[] { si.hStdInput, si.hStdOutput, si.hStdError }) W.SetHandleInformation(hnd, 1, 1);
        W.PROCESS_INFORMATION pi;
        // CREATE_SUSPENDED | CREATE_NO_WINDOW | CREATE_UNICODE_ENVIRONMENT: in the job before it runs a line
        if (!W.CreateProcess(null, cmd, IntPtr.Zero, IntPtr.Zero, true, 0x4 | 0x08000000 | 0x400, IntPtr.Zero, null, ref si, out pi))
        {
            int err = Marshal.GetLastWin32Error();
            W.CloseDesktop(desk);
            throw new Exception("CreateProcess failed: " + err);
        }
        bool assigned;
        lock (gate) assigned = W.AssignProcessToJobObject(job, pi.hProcess);
        if (!assigned)
        {
            // Never let an unjailed process run: it would be one nothing cleans up
            Process.GetProcessById(pi.dwProcessId).Kill();
            W.CloseDesktop(desk);
            throw new Exception("AssignProcessToJobObject failed");
        }
        W.ResumeThread(pi.hThread);
        W.WaitForSingleObject(pi.hProcess, 0xFFFFFFFF);
        uint code; W.GetExitCodeProcess(pi.hProcess, out code);

        // What the child left behind (its app, WebView2) gets 5 s to exit on its own, then the job kills it
        int left = 0;
        for (int i = 0; i < 50; i++) { lock (gate) left = JobPids(job).Count; if (left == 0) break; Thread.Sleep(100); }
        bool killed = false;
        if (left > 0) { lock (gate) { W.TerminateJobObject(job, 1); killed = true; } Thread.Sleep(500); }
        int after; lock (gate) after = JobPids(job).Count;
        Thread.Sleep(500);
        stop.Set(); monitor.Join();
        sample();
        lock (gate) { W.CloseHandle(job); job = IntPtr.Zero; }
        bool closed = W.CloseDesktop(desk);
        File.WriteAllLines(monitorFile, samples.ToArray());

        bool clean = fgMine == 0 && windowsMine == 0 && cursorMovesNoInput == 0 && after == 0 && JobQueryFailures == 0;
        Out(new Dictionary<string, object> {
            { "verdict", clean ? "clean" : "FAILED" }, { "exitCode", code }, { "desktop", si.lpDesktop }, { "yourDesktop", ourDesk },
            { "samples", n }, { "foregroundWasMine", fgMine }, { "myWindowsOnYourDesktop", windowsMine }, { "visibleOnes", visibleMine },
            { "cursorMovedWithoutInput", cursorMovesNoInput }, { "foregroundPids", new List<string>(foregrounds) },
            { "jobPidsSeen", new List<int>(jobPids) }, { "leftAtEnd", left }, { "killedByJob", killed }, { "aliveAfter", after },
            { "desktopClosed", closed }, { "jobQueryFailures", JobQueryFailures }, { "monitor", monitorFile },
        });
        return clean ? 0 : 3;
    }
}
