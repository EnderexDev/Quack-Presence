# Abre a bancada da branch como cópia instalada, com o painel aberto e QP_CHECK (a página chama
# check_update_now 4 s depois de abrir), espera a linha do resultado no stderr e captura o painel.
param([string]$Exe, [string]$Dir, [string]$Shot)
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Definition
. (Join-Path $here "win.ps1")
$psi = New-Object Diagnostics.ProcessStartInfo
$psi.FileName = (Resolve-Path $Exe).Path
$psi.Arguments = "--dir `"$Dir`""
$psi.UseShellExecute = $false; $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
$psi.Environment["QP_BENCH"] = "open"; $psi.Environment["QP_CHECK"] = "1"
$p = [Diagnostics.Process]::Start($psi); $p.BeginOutputReadLine()
try {
    $line = $null; $sw = [Diagnostics.Stopwatch]::StartNew()
    $task = $p.StandardError.ReadLineAsync()
    while ($sw.Elapsed.TotalSeconds -lt 40 -and -not $line) {
        if ($task.Wait(500)) { $l = $task.Result; if ($l -match "check_update_now") { $line = $l } elseif ($null -ne $l) { $task = $p.StandardError.ReadLineAsync() } else { break } }
    }
    "resultado: $line"
    Start-Sleep -Seconds 2
    $h = Get-MainWindow $p.Id
    if ($h -ne [IntPtr]::Zero) { [void](Save-WindowShot $h $Shot -Screen); "painel capturado" }
    "app vivo: $(-not $p.HasExited)"
} finally {
    $ids = @(Get-Tree $p.Id | ForEach-Object { $_.ProcessId }); foreach ($i in $ids) { Stop-Process -Id $i -Force -ErrorAction SilentlyContinue }
}
