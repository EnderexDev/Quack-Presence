# Junta os screenshots lado a lado, cada um com o nome embaixo, num fundo cinza médio para os cantos
# transparentes (ou não) aparecerem.
param([string]$Names = "tauri-noanim,slint-sw,winui", [string]$Out = "side-by-side.png")
# -File entrega a lista como um texto só: os nomes vêm separados por vírgula
$list = @($Names -split ",")
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
$here = Split-Path -Parent $MyInvocation.MyCommand.Definition
$shots = Join-Path $here "..\shots"
$imgs = $list | ForEach-Object { [System.Drawing.Image]::FromFile((Resolve-Path (Join-Path $shots "$_.png")).Path) }
$pad = 24; $label = 34
$w = $pad; $maxH = 0
foreach ($im in $imgs) { $w += $im.Width + $pad; if ($im.Height -gt $maxH) { $maxH = $im.Height } }
$h = $maxH + $pad * 2 + $label
$bmp = New-Object System.Drawing.Bitmap $w, $h
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.Clear([System.Drawing.Color]::FromArgb(255, 128, 128, 128))
$g.TextRenderingHint = "AntiAlias"
$font = New-Object System.Drawing.Font "Segoe UI", 13, ([System.Drawing.FontStyle]::Bold)
$x = $pad
for ($i = 0; $i -lt $imgs.Count; $i++) {
    $g.DrawImage($imgs[$i], $x, $pad, $imgs[$i].Width, $imgs[$i].Height)
    $g.DrawString($list[$i], $font, [System.Drawing.Brushes]::White, $x, $pad + $imgs[$i].Height + 8)
    $x += $imgs[$i].Width + $pad
}
$path = Join-Path $shots $Out
$bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose(); $imgs | ForEach-Object { $_.Dispose() }
$path
