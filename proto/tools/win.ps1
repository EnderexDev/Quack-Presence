# Funções comuns às medições: janelas de um processo, árvore de processos, captura de tela.
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class W {
    public delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
    [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int size);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
    public static List<IntPtr> Windows(uint pid, bool visibleOnly) {
        var list = new List<IntPtr>();
        EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p);
            if (p == pid && (!visibleOnly || IsWindowVisible(h))) list.Add(h); return true; }, IntPtr.Zero);
        return list;
    }
    public static RECT Rect(IntPtr h) {
        RECT r; if (DwmGetWindowAttribute(h, 9, out r, Marshal.SizeOf(typeof(RECT))) != 0) GetWindowRect(h, out r); return r;
    }
}
"@
# Coordenadas físicas em tudo (o mesmo que o Rust usa)
[void][W]::SetProcessDpiAwarenessContext([IntPtr]-4)

# A maior janela visível do processo (o winit cria também uma de 18x18 escondida no canto)
function Get-MainWindow([int]$ProcessId) {
    $best = [IntPtr]::Zero; $area = 0
    foreach ($h in [W]::Windows([uint32]$ProcessId, $true)) {
        $r = [W]::Rect($h); $a = ($r.R - $r.L) * ($r.B - $r.T)
        if ($a -gt $area) { $area = $a; $best = $h }
    }
    if ($area -ge 10000) { $best } else { [IntPtr]::Zero }
}

function Get-Tree([int]$RootId) {
    $all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CommandLine
    $ids = [System.Collections.Generic.List[int]]::new(); $ids.Add($RootId)
    $i = 0
    while ($i -lt $ids.Count) {
        foreach ($p in $all) { if ($p.ParentProcessId -eq $ids[$i] -and -not $ids.Contains([int]$p.ProcessId)) { $ids.Add([int]$p.ProcessId) } }
        $i++
    }
    $all | Where-Object { $ids.Contains([int]$_.ProcessId) }
}

function Save-WindowShot([IntPtr]$Hwnd, [string]$Path, [switch]$Screen) {
    Add-Type -AssemblyName System.Drawing
    $r = [W]::Rect($Hwnd)
    $w = $r.R - $r.L; $h = $r.B - $r.T
    $bmp = New-Object System.Drawing.Bitmap $w, $h
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    # PW_RENDERFULLCONTENT (2): pede à janela o próprio conteúdo, sem copiar o que está na tela
    # por cima dela; com -Screen copia a tela (mostra a transparência sobre o que está atrás)
    if ($Screen) { $g.CopyFromScreen($r.L, $r.T, 0, 0, (New-Object System.Drawing.Size $w, $h)) }
    else { $hdc = $g.GetHdc(); [void][W]::PrintWindow($Hwnd, $hdc, 2); $g.ReleaseHdc($hdc) }
    $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $bmp.Dispose()
    "$w x $h -> $Path"
}
