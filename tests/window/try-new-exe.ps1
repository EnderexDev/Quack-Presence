# Opens a freshly built Quack Presence beside the installed one, with its Settings window open,
# for a test by hand (the real mouse on the title bar). The copy is isolated:
#   - it runs from a copy of the exe in -Root\bin, never from the build folder or the install;
#   - --dir is -Root\dir, with the repo's config.json: the installed config.json is never read or written;
#   - no presence.mjs: this script holds the copy's stdin and throws its stdout away, so nothing
#     touches Discord, the lock pipe or the installed presence.mjs, and Salvar saves nothing;
#   - WEBVIEW2_USER_DATA_FOLDER is -Root\webview (the installed copy's folder is never opened);
#   - TEMP and TMP are -Root\temp (the copy's clean_up deletes its updater file there, not in yours).
# One thing it cannot stop: in Settings, changing "Iniciar com o Windows" and pressing Salvar writes
# the Run key to this copy. Do not touch that switch. The script prints the Run key before and after.
# Close: press Enter in this window (or close it). The copy exits when its stdin closes.
#
#   powershell -ExecutionPolicy Bypass -File tests\window\try-new-exe.ps1
param(
  [string]$Exe = (Join-Path $PSScriptRoot "..\..\app\src-tauri\target\release\quack-presence-tray.exe"),
  [string]$Root = (Join-Path $env:TEMP "qp-try"),
  [string]$Config = (Join-Path $PSScriptRoot "..\..\config.json")
)
$ErrorActionPreference = "Stop"
$Exe = (Resolve-Path $Exe).Path
$runKey = { (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'Quack Presence' -ErrorAction SilentlyContinue).'Quack Presence' }
$before = & $runKey

$bin = Join-Path $Root "bin"; $dir = Join-Path $Root "dir"
foreach ($d in $bin, $dir, (Join-Path $Root "webview"), (Join-Path $Root "temp")) { New-Item -ItemType Directory -Force $d | Out-Null }
$copy = Join-Path $bin "qp-try.exe"
Copy-Item $Exe $copy -Force
if (-not (Test-Path (Join-Path $dir "config.json"))) { Copy-Item $Config (Join-Path $dir "config.json") }

$psi = New-Object System.Diagnostics.ProcessStartInfo $copy
$psi.Arguments = "--dir `"$dir`" --settings"
$psi.UseShellExecute = $false
$psi.RedirectStandardInput = $true
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
$psi.EnvironmentVariables["WEBVIEW2_USER_DATA_FOLDER"] = (Join-Path $Root "webview")
$psi.EnvironmentVariables["TEMP"] = (Join-Path $Root "temp")
$psi.EnvironmentVariables["TMP"] = (Join-Path $Root "temp")
$p = [System.Diagnostics.Process]::Start($psi)
# Drained and thrown away: "input N", "config {...}", "quit" were for a presence.mjs
$p.BeginOutputReadLine(); $p.BeginErrorReadLine()
Write-Host "qp-try: pid $($p.Id), --dir $dir"
Write-Host "qp-try: Enter (ou fechar esta janela) fecha a copia de teste"
[void][Console]::In.ReadLine()
$p.StandardInput.Close()
if (-not $p.WaitForExit(8000)) { Write-Host "qp-try: nao saiu em 8 s, encerrando o pid $($p.Id)"; $p.Kill() }
$after = & $runKey
Write-Host "qp-try: saiu com $($p.ExitCode); chave Run $(if ($before -eq $after) { 'igual' } else { "MUDOU: $before -> $after" })"
