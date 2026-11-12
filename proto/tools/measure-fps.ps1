# Abre a variante light com --settings e QP_FPS: o tools/fps.js rola e aperta os botões dentro da
# janela de configurações. Este script lê as fases pelo título da janela, soma a CPU da árvore de
# processos em cada uma e devolve uma linha JSON com os quadros (do JS) e a CPU (daqui).
param([string]$Name, [string]$Exe, [string]$Dir, [string]$Env)
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Definition
. (Join-Path $here "win.ps1")
Add-Type -Name G -Namespace T -MemberDefinition '[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, System.Text.StringBuilder s, int n);'

function Title([IntPtr]$h) { $sb = New-Object System.Text.StringBuilder 4096; [void][T.G]::GetWindowText($h, $sb, 4096); $sb.ToString() }
function Cpu([int]$id) {
    $t = 0.0
    foreach ($p in Get-Tree $id) { $gp = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue; if ($gp) { $t += $gp.TotalProcessorTime.TotalSeconds } }
    $t
}

$psi = New-Object Diagnostics.ProcessStartInfo
$psi.FileName = (Resolve-Path $Exe).Path
$psi.Arguments = "--dir `"$Dir`" --settings"
$psi.UseShellExecute = $false; $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true
foreach ($kv in ($Env -split ";" | Where-Object { $_ })) { $k, $v = $kv -split "=", 2; $psi.Environment[$k] = $v }
$p = [Diagnostics.Process]::Start($psi); $p.BeginOutputReadLine()

$sw = [Diagnostics.Stopwatch]::StartNew()
$phase = ""; $t0 = 0.0; $c0 = 0.0; $cpu = @{}; $result = $null
while ($sw.Elapsed.TotalSeconds -lt 60 -and -not $result) {
    $h = Get-MainWindow $p.Id
    if ($h -ne [IntPtr]::Zero) {
        $t = Title $h
        # $ph e não $name: o PowerShell não diferencia maiúsculas e $name apagaria o parâmetro $Name
        $ph = ($t -split " ")[0]
        if ($ph -ne $phase) {
            $now = $sw.Elapsed.TotalSeconds; $c = Cpu $p.Id
            if ($phase -in @("ROLAR", "PAUSA", "APERTAR")) { $cpu[$phase] = [math]::Round(($c - $c0) / ($now - $t0), 3) }
            $phase = $ph; $t0 = $now; $c0 = $c
            if ($ph -eq "RESULTADO") { $result = $t.Substring(10) | ConvertFrom-Json }
        }
    }
    Start-Sleep -Milliseconds 30
}
$ids = @(Get-Tree $p.Id | ForEach-Object { $_.ProcessId }); foreach ($i in $ids) { Stop-Process -Id $i -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 1
if (-not $result) { throw "o fps.js não terminou em 60 s (última fase: $phase)" }
if ($result.erro) { throw "o fps.js não rodou: $($result.erro)" }
[pscustomobject]@{
    name = $Name
    scrollFps = $result.scroll.fps; scrollP95Ms = $result.scroll.p95ms; scrollMaxMs = $result.scroll.maxms; scrollLong = $result.scroll.longFrames
    pressFps = $result.press.fps; pressP95Ms = $result.press.p95ms; pressMaxMs = $result.press.maxms; pressLong = $result.press.longFrames
    cpuScroll = $cpu["ROLAR"]; cpuPause = $cpu["PAUSA"]; cpuPress = $cpu["APERTAR"]
    buttons = $result.buttons; scrollRangePx = $result.max
} | ConvertTo-Json -Compress
