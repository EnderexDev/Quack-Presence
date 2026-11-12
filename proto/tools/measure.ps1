# Mede um app de janela da bandeja: tempo até a janela aparecer e até ela estar desenhada (mediana
# de N aberturas), memória privada e CPU média da árvore de processos, parado e sem foco.
#   powershell -File measure.ps1 -Name slint -Exe ..\slint\target\release\quack-presence-slint.exe
# Saída: uma linha JSON no fim e um screenshot em shots\<Name>.png.
param(
    [Parameter(Mandatory)] [string]$Name,
    [Parameter(Mandatory)] [string]$Exe,
    [string]$Arguments = "",
    [string]$Env = "",   # "NOME=valor;OUTRO=valor"
    [int]$Launches = 3,
    [int]$SettleSeconds = 10,
    [int]$CpuSeconds = 30,
    [string]$Shots = "",
    # Sem janela: abre o app, não espera janela nenhuma e mede o estado parado com tudo escondido
    [switch]$Hidden
)
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Definition
if (-not $Shots) { $Shots = Join-Path $here "..\shots" }
. (Join-Path $here "win.ps1")
Add-Type -AssemblyName System.Drawing

function Start-App {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = (Resolve-Path $Exe).Path
    $psi.Arguments = $Arguments
    $psi.UseShellExecute = $false
    # O stdin fica aberto: a bandeja do Tauri sai quando ele fecha (parent_watch). O stdout recebe
    # as linhas "input N" e é lido e jogado fora, para o pipe nunca encher.
    $psi.RedirectStandardInput = $true
    $psi.RedirectStandardOutput = $true
    foreach ($kv in ($Env -split ";" | Where-Object { $_ })) { $k, $v = $kv -split "=", 2; $psi.Environment[$k] = $v }
    $p = [System.Diagnostics.Process]::Start($psi)
    $p.BeginOutputReadLine()
    $p
}

# A janela "desenhada": algum pixel amarelo da marca (o toggle ligado, o botão Configurações)
function Test-Painted([IntPtr]$h) {
    $r = [W]::Rect($h); $w = $r.R - $r.L; $hh = $r.B - $r.T
    if ($w -lt 50 -or $hh -lt 50) { return $false }
    $bmp = New-Object System.Drawing.Bitmap $w, $hh
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($r.L, $r.T, 0, 0, (New-Object System.Drawing.Size $w, $hh))
    $hits = 0
    for ($y = 0; $y -lt $hh; $y += 4) { for ($x = 0; $x -lt $w; $x += 4) {
        $c = $bmp.GetPixel($x, $y); if ($c.R -gt 230 -and $c.G -gt 180 -and $c.B -lt 80) { $hits++ } } }
    $g.Dispose(); $bmp.Dispose()
    if ($env:QP_DEBUG) { [Console]::Error.WriteLine("hits $hits rect $w x $hh") }
    $hits -gt 40
}

function Stop-Tree([int]$id) {
    $ids = @(Get-Tree $id | ForEach-Object { $_.ProcessId })
    foreach ($i in $ids) { Stop-Process -Id $i -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Milliseconds 800
}

function Measure-Launch {
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $p = Start-App
    $shown = $null; $painted = $null; $h = [IntPtr]::Zero
    while ($sw.ElapsedMilliseconds -lt 20000) {
        if (-not $shown) { $h = Get-MainWindow $p.Id; if ($h -ne [IntPtr]::Zero) { $shown = $sw.ElapsedMilliseconds } }
        if ($shown -and (Test-Painted $h)) { $painted = $sw.ElapsedMilliseconds; break }
        Start-Sleep -Milliseconds 10
    }
    [pscustomobject]@{ Process = $p; Hwnd = $h; Shown = $shown; Painted = $painted }
}

# Memória privada (o "Memória" do Gerenciador de Tarefas: working set privado) e o commit privado
function Get-TreeMemory([int]$id) {
    $ids = @(Get-Tree $id | ForEach-Object { [int]$_.ProcessId })
    $perf = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $ids -contains [int]$_.IDProcess }
    $ws = ($perf | Measure-Object WorkingSetPrivate -Sum).Sum
    $commit = 0; $names = @()
    foreach ($i in $ids) { $gp = Get-Process -Id $i -ErrorAction SilentlyContinue; if ($gp) { $commit += $gp.PrivateMemorySize64; $names += $gp.ProcessName } }
    [pscustomobject]@{ Count = $ids.Count; PrivateWsMB = [math]::Round($ws / 1MB, 1); PrivateBytesMB = [math]::Round($commit / 1MB, 1); Names = ($names | Group-Object | ForEach-Object { "$($_.Name) x$($_.Count)" }) -join ", " }
}

function Get-TreeCpuSeconds([int]$id) {
    $t = @{}
    foreach ($p in Get-Tree $id) { $gp = Get-Process -Id $p.ProcessId -ErrorAction SilentlyContinue; if ($gp) { $t[[int]$p.ProcessId] = $gp.TotalProcessorTime.TotalSeconds } }
    $t
}

$before = [W]::GetForegroundWindow()
$runs = @()
if ($Hidden) { $Launches = 0; $runs += [pscustomobject]@{ Process = (Start-App); Hwnd = [IntPtr]::Zero; Shown = $null; Painted = $null } }
for ($i = 1; $i -le $Launches; $i++) {
    $m = Measure-Launch
    $runs += $m
    [Console]::Error.WriteLine("abertura ${i}: janela em $($m.Shown) ms, desenhada em $($m.Painted) ms")
    if ($i -lt $Launches) { Stop-Tree $m.Process.Id; Start-Sleep -Seconds 2 }
}
$last = $runs[-1]
$id = $last.Process.Id

# Sem foco: devolve o foco à janela que o tinha antes das aberturas
[void][W]::SetForegroundWindow($before)
Start-Sleep -Seconds $SettleSeconds
$focused = [W]::GetForegroundWindow() -ne (Get-MainWindow $id)
$memBefore = Get-TreeMemory $id
$c0 = Get-TreeCpuSeconds $id; $sw = [System.Diagnostics.Stopwatch]::StartNew()
Start-Sleep -Seconds $CpuSeconds
$c1 = Get-TreeCpuSeconds $id; $elapsed = $sw.Elapsed.TotalSeconds
$cpu = 0.0
foreach ($k in $c1.Keys) { $cpu += $c1[$k] - ($(if ($c0.ContainsKey($k)) { $c0[$k] } else { 0 })) }
$memAfter = Get-TreeMemory $id

New-Item -ItemType Directory -Force $Shots | Out-Null
$shot = Join-Path $Shots "$Name.png"
$h = Get-MainWindow $id
if ($h -ne [IntPtr]::Zero) { [void](Save-WindowShot $h $shot -Screen) }

$shown = @(@($runs | ForEach-Object { $_.Shown }) | Sort-Object)
$painted = @(@($runs | ForEach-Object { $_.Painted }) | Sort-Object)
Stop-Tree $id

[pscustomobject]@{
    name = $Name
    shownMs = $shown; paintedMs = $painted
    shownMedianMs = $shown[[int][math]::Floor($shown.Count / 2)]
    paintedMedianMs = $painted[[int][math]::Floor($painted.Count / 2)]
    firstPaintedMs = $runs[0].Painted
    privateWsMB = $memAfter.PrivateWsMB; privateBytesMB = $memAfter.PrivateBytesMB
    privateWsMBStart = $memBefore.PrivateWsMB
    processes = $memAfter.Names
    cpuCores = [math]::Round($cpu / $elapsed, 4)
    cpuSecondsWindow = [math]::Round($elapsed, 1)
    unfocused = $focused
} | ConvertTo-Json -Compress
