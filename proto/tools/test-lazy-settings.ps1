# Teste de função da variante light: as configurações nascem no clique (aqui pelo --settings, o mesmo
# show_settings_window do botão), aparecem desenhadas, e o Esc as destrói e devolve o processo delas.
param([string]$Exe, [string]$Dir, [string]$Env)
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Definition
. (Join-Path $here "win.ps1")
Add-Type -AssemblyName System.Windows.Forms
Add-Type -Name U -Namespace T -MemberDefinition '[DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);'

$psi = New-Object Diagnostics.ProcessStartInfo
$psi.FileName = (Resolve-Path $Exe).Path
$psi.Arguments = "--dir `"$Dir`" --settings"
$psi.UseShellExecute = $false; $psi.RedirectStandardInput = $true; $psi.RedirectStandardOutput = $true
foreach ($kv in ($Env -split ";" | Where-Object { $_ })) { $k, $v = $kv -split "=", 2; $psi.Environment[$k] = $v }
$p = [Diagnostics.Process]::Start($psi); $p.BeginOutputReadLine()

$sw = [Diagnostics.Stopwatch]::StartNew(); $h = [IntPtr]::Zero
while ($sw.ElapsedMilliseconds -lt 15000 -and $h -eq [IntPtr]::Zero) { $h = Get-MainWindow $p.Id; Start-Sleep -Milliseconds 20 }
if ($h -eq [IntPtr]::Zero) { "FALHOU: a janela de configurações não apareceu em 15 s"; $p.Kill(); exit 1 }
"janela apareceu em $($sw.ElapsedMilliseconds) ms"
Start-Sleep -Seconds 3
$r = [W]::Rect($h); "tamanho $($r.R - $r.L)x$($r.B - $r.T)"
[void](Save-WindowShot $h (Join-Path $here "..\shots\light-settings.png") -Screen)
$before = @(Get-Tree $p.Id).Count
"processos com a janela aberta: $before"

[void][W]::SetForegroundWindow($h); Start-Sleep -Milliseconds 300
$fg = [W]::GetForegroundWindow()
[System.Windows.Forms.SendKeys]::SendWait("{ESC}")
Start-Sleep -Seconds 4
$after = @(Get-Tree $p.Id).Count
"depois do Esc: janela existe=$([T.U]::IsWindow($h)), visível=$([W]::IsWindowVisible($h)), processos $after, app vivo=$(-not $p.HasExited), primeiro plano antes do Esc=$($fg -eq $h)"
$ids = @(Get-Tree $p.Id | ForEach-Object { $_.ProcessId }); foreach ($i in $ids) { Stop-Process -Id $i -Force -ErrorAction SilentlyContinue }
