# Teste do botão Verificar: abre a bancada da branch como cópia instalada (o exe na pasta do --dir),
# com o painel aberto (QP_BENCH=open), captura o painel, aperta Verificar pela UI Automation dentro
# da janela do painel e espera a resposta (o toast ou a versão achada) aparecer no texto da página.
param([string]$Exe, [string]$Dir, [string]$Shots)
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Definition
. (Join-Path $here "win.ps1")
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

$psi = New-Object Diagnostics.ProcessStartInfo
$psi.FileName = (Resolve-Path $Exe).Path
$psi.Arguments = "--dir `"$Dir`""
$psi.UseShellExecute = $false; $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true
$psi.Environment["QP_BENCH"] = "open"
$p = [Diagnostics.Process]::Start($psi); $p.BeginOutputReadLine()
try {
    $sw = [Diagnostics.Stopwatch]::StartNew(); $h = [IntPtr]::Zero
    while ($sw.ElapsedMilliseconds -lt 15000 -and $h -eq [IntPtr]::Zero) { $h = Get-MainWindow $p.Id; Start-Sleep -Milliseconds 50 }
    if ($h -eq [IntPtr]::Zero) { "FALHOU: o painel não apareceu"; exit 1 }
    Start-Sleep -Seconds 2
    [void](Save-WindowShot $h (Join-Path $Shots "check-1-painel.png") -Screen)

    $win = [Windows.Automation.AutomationElement]::FromHandle($h)
    $all = [Windows.Automation.Condition]::TrueCondition
    function Texts { ($win.FindAll([Windows.Automation.TreeScope]::Descendants, $all) | ForEach-Object { $_.Current.Name } | Where-Object { $_ }) -join " | " }
    # Um clique de mouse de verdade no centro do texto "VERIFICAR" (o text-transform do CSS chega ao
    # nome), que a UI Automation localiza na tela
    $target = $null
    foreach ($e in $win.FindAll([Windows.Automation.TreeScope]::Descendants, $all)) {
        if ($e.Current.Name -like "*ERIFICAR*") { $target = $e; break }
    }
    if (-not $target) { "FALHOU: botão Verificar não achado. Textos: $(Texts)"; exit 1 }
    $r = $target.Current.BoundingRectangle
    $cx = [int]($r.X + $r.Width / 2); $cy = [int]($r.Y + $r.Height / 2)
    "botão em $cx,$cy ($($target.Current.ControlType.ProgrammaticName))"
    Add-Type -Name M -Namespace T -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, IntPtr e);'
    [void][T.M]::SetCursorPos($cx, $cy); Start-Sleep -Milliseconds 100
    [T.M]::mouse_event(0x2, 0, 0, 0, [IntPtr]::Zero); Start-Sleep -Milliseconds 60; [T.M]::mouse_event(0x4, 0, 0, 0, [IntPtr]::Zero)
    Start-Sleep -Milliseconds 150
    [void](Save-WindowShot $h (Join-Path $Shots "check-2-procurando.png") -Screen)
    $sw.Restart(); $answer = $null
    while ($sw.ElapsedMilliseconds -lt 20000 -and -not $answer) {
        $t = Texts
        if ($t -match "Nenhuma versão nova[^|]*|Não deu para procurar[^|]*|Versão [0-9.]+ disponível") { $answer = $Matches[0] }
        else { Start-Sleep -Milliseconds 200 }
    }
    "resposta em $($sw.ElapsedMilliseconds) ms: $answer"
    [void](Save-WindowShot $h (Join-Path $Shots "check-3-resposta.png") -Screen)
    "app vivo: $(-not $p.HasExited)"
} finally {
    $ids = @(Get-Tree $p.Id | ForEach-Object { $_.ProcessId }); foreach ($i in $ids) { Stop-Process -Id $i -Force -ErrorAction SilentlyContinue }
}
