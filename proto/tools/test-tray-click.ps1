# Abre o exe com --dir (sem pasta do WebView2 forçada, como o app roda), mostra a pasta que os
# msedgewebview2 usam, clica no ícone da bandeja pela UI Automation (o botão cujo nome tem o texto
# do card mockado, para não clicar no do app instalado) e confere que o painel aparece desenhado.
param([string]$Exe, [string]$Dir, [string]$Shot)
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Definition
. (Join-Path $here "win.ps1")
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

$psi = New-Object Diagnostics.ProcessStartInfo
$psi.FileName = (Resolve-Path $Exe).Path
$psi.Arguments = "--dir `"$Dir`""
$psi.UseShellExecute = $false; $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true
$p = [Diagnostics.Process]::Start($psi); $p.BeginOutputReadLine()
Start-Sleep -Seconds 6
if ($p.HasExited) { "FALHOU: o app saiu com código $($p.ExitCode)"; exit 1 }

$dirs = Get-Tree $p.Id | Where-Object { $_.Name -eq "msedgewebview2.exe" -and $_.CommandLine -match '--user-data-dir="?([^"]+?)"?( --|$)' } |
    ForEach-Object { $Matches[1] } | Select-Object -Unique
"pasta do WebView2: $($dirs -join ' | ')"
"processos: $(@(Get-Tree $p.Id).Count)"

# O ícone: um botão da bandeja com o texto do card mockado na dica
$root = [Windows.Automation.AutomationElement]::RootElement
$cond = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ControlTypeProperty), ([Windows.Automation.ControlType]::Button)
function Find-Icon {
    foreach ($b in $root.FindAll([Windows.Automation.TreeScope]::Descendants, $cond)) {
        if ($b.Current.Name -match "Quack Presence" -and $b.Current.Name -match "Programando") { return $b }
    }
    $null
}
$icon = Find-Icon
if (-not $icon) {
    # No menu de ícones ocultos: abre o menu pelo botão da seta e procura de novo
    foreach ($b in $root.FindAll([Windows.Automation.TreeScope]::Descendants, $cond)) {
        if ($b.Current.Name -match "ocultos|hidden icons") {
            $pt = $null
            if ($b.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$pt)) { $pt.Invoke() }
            elseif ($b.TryGetCurrentPattern([Windows.Automation.TogglePattern]::Pattern, [ref]$pt)) { $pt.Toggle() }
            "menu de ícones ocultos aberto ($($b.Current.Name))"
            Start-Sleep -Milliseconds 1500
            foreach ($x in $root.FindAll([Windows.Automation.TreeScope]::Descendants, $cond)) {
                if ($x.Current.ClassName -match "SystemTray" -and $x.Current.Name -match "Quack") { "  na bandeja: [$($x.Current.Name)]" }
            }
            $icon = Find-Icon
            break
        }
    }
}
if (-not $icon) { "ícone não achado pela UI Automation (pode estar no menu de ícones ocultos)"; Stop-Process -Id $p.Id -Force; exit 2 }
"ícone: $($icon.Current.Name)"
$pattern = $null
if ($icon.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) { $pattern.Invoke() } else { "o ícone não aceita Invoke"; exit 3 }

$sw = [Diagnostics.Stopwatch]::StartNew(); $h = [IntPtr]::Zero
while ($sw.ElapsedMilliseconds -lt 5000 -and $h -eq [IntPtr]::Zero) { $h = Get-MainWindow $p.Id; Start-Sleep -Milliseconds 20 }
if ($h -eq [IntPtr]::Zero) { "FALHOU: o painel não apareceu"; } else {
    Start-Sleep -Milliseconds 800
    "painel apareceu em $($sw.ElapsedMilliseconds) ms"
    [void](Save-WindowShot $h $Shot -Screen)
}
$ids = @(Get-Tree $p.Id | ForEach-Object { $_.ProcessId }); foreach ($i in $ids) { Stop-Process -Id $i -Force -ErrorAction SilentlyContinue }
