# Para cada app com processos msedgewebview2 filhos: quantos, a memória (residente e commit) e a CPU
# em 20 s, e se os WebView2 rodam com GPU. Só lê processos.
param([int]$Seconds = 20)
$here = Split-Path -Parent $MyInvocation.MyCommand.Definition
. (Join-Path $here "win.ps1")
$all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, ExecutablePath, CommandLine
$roots = $all | Where-Object { $_.Name -eq "msedgewebview2.exe" -and $_.CommandLine -notmatch "--type=" } |
    ForEach-Object { $wv = $_; $all | Where-Object { $_.ProcessId -eq $wv.ParentProcessId } } | Sort-Object ProcessId -Unique
function Snap($ids) {
    $perf = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $ids -contains [int]$_.IDProcess }
    $cpu = 0.0; $commit = 0
    foreach ($i in $ids) { $p = Get-Process -Id $i -ErrorAction SilentlyContinue; if ($p) { $cpu += $p.TotalProcessorTime.TotalSeconds; $commit += $p.PrivateMemorySize64 } }
    [pscustomobject]@{ Ws = ($perf | Measure-Object WorkingSetPrivate -Sum).Sum; Commit = $commit; Cpu = $cpu }
}
$rows = foreach ($r in $roots) {
    $tree = @(Get-Tree $r.ProcessId)
    $ids = @($tree | ForEach-Object { [int]$_.ProcessId })
    $wv = @($tree | Where-Object { $_.Name -eq "msedgewebview2.exe" })
    [pscustomobject]@{ App = $r.Name; Exe = $r.ExecutablePath; Ids = $ids; Wv = $wv.Count
        Gpu = [bool]($wv | Where-Object { $_.CommandLine -match "--type=gpu-process" })
        Renderers = @($wv | Where-Object { $_.CommandLine -match "--type=renderer" }).Count
        Windows = @([W]::Windows([uint32]$r.ProcessId, $true) | Where-Object { $rc = [W]::Rect($_); ($rc.R - $rc.L) -gt 100 }).Count
        S0 = Snap $ids }
}
Start-Sleep -Seconds $Seconds
foreach ($x in $rows) {
    $s1 = Snap $x.Ids
    [pscustomobject]@{ app = $x.App; exe = $x.Exe; webview2 = $x.Wv; renderers = $x.Renderers; gpu = $x.Gpu; visibleWindows = $x.Windows
        wsMB = [math]::Round($s1.Ws / 1MB); commitMB = [math]::Round($s1.Commit / 1MB)
        cpuCores = [math]::Round(($s1.Cpu - $x.S0.Cpu) / $Seconds, 3) } | ConvertTo-Json -Compress
}
