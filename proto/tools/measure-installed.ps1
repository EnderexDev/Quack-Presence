# Mede o Quack Presence instalado sem tocar nele: a árvore do exe (com os msedgewebview2) e o
# node do presence.mjs que o abriu, cada um na sua linha. Só lê processos e o tamanho do exe.
param([int]$CpuSeconds = 30)
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Definition
. (Join-Path $here "win.ps1")

$exe = Get-CimInstance Win32_Process -Filter "Name = 'Quack Presence.exe'" | Select-Object -First 1
if (-not $exe) { throw "Quack Presence não está rodando" }
$node = Get-CimInstance Win32_Process -Filter "ProcessId = $($exe.ParentProcessId)"

function Snapshot([int[]]$ids) {
    $perf = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $ids -contains [int]$_.IDProcess }
    $cpu = 0.0; $commit = 0
    foreach ($i in $ids) { $p = Get-Process -Id $i -ErrorAction SilentlyContinue; if ($p) { $cpu += $p.TotalProcessorTime.TotalSeconds; $commit += $p.PrivateMemorySize64 } }
    [pscustomobject]@{ Ws = ($perf | Measure-Object WorkingSetPrivate -Sum).Sum; Commit = $commit; Cpu = $cpu }
}

$ui = @(Get-Tree $exe.ProcessId | ForEach-Object { [int]$_.ProcessId })
$back = @([int]$node.ProcessId)
$names = (Get-Tree $exe.ProcessId | Group-Object Name | ForEach-Object { "$($_.Name) x$($_.Count)" }) -join ", "
$h = Get-MainWindow $exe.ProcessId
$a0 = Snapshot $ui; $b0 = Snapshot $back; $sw = [Diagnostics.Stopwatch]::StartNew()
Start-Sleep -Seconds $CpuSeconds
$a1 = Snapshot $ui; $b1 = Snapshot $back; $t = $sw.Elapsed.TotalSeconds

[pscustomobject]@{
    exe = $exe.ExecutablePath
    exeMB = [math]::Round((Get-Item -LiteralPath $exe.ExecutablePath).Length / 1MB, 2)
    panelVisible = ($h -ne [IntPtr]::Zero)
    processes = $names
    uiPrivateWsMB = [math]::Round($a1.Ws / 1MB, 1); uiPrivateBytesMB = [math]::Round($a1.Commit / 1MB, 1)
    uiCpuCores = [math]::Round(($a1.Cpu - $a0.Cpu) / $t, 4)
    nodePrivateWsMB = [math]::Round($b1.Ws / 1MB, 1); nodePrivateBytesMB = [math]::Round($b1.Commit / 1MB, 1)
    nodeCpuCores = [math]::Round(($b1.Cpu - $b0.Cpu) / $t, 4)
    nodeIsPresence = [bool]($node.CommandLine -match "presence\.mjs")
} | ConvertTo-Json -Compress
