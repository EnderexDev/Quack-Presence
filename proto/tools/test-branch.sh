#!/usr/bin/env bash
# Testa o exe da branch perf/lighter-webview (copiado para tauri-bench/out/qp-branch.exe) como o app
# roda, sem pasta do WebView2 forçada, com o Quack Presence instalado (versão antiga) aberto ao lado:
#   1. abre, mostra a pasta do WebView2, clica no ícone da bandeja e captura o painel;
#   2. as configurações nascem no clique, desenham e o Esc as destrói (3 vezes);
#   3. a memória com tudo escondido, duas vezes, e a do instalado para comparar.
set -u
cd "$(dirname "$0")/.."
B="$(cygpath -w "$PWD/tauri-bench")"
EXE=tauri-bench/out/qp-branch.exe
echo "== 1. painel pelo ícone"
powershell -NoProfile -File tools/test-tray-click.ps1 -Exe $EXE -Dir "$B\\data" -Shot "$(cygpath -w "$PWD/shots/branch-tray.png")" 2>&1 | grep -v '^\['
echo "== 2. configurações"
for i in 1 2 3; do
    powershell -NoProfile -File tools/test-lazy-settings.ps1 -Exe $EXE -Dir "$B\\data" -Env "" 2>&1 | grep -v '^\['
done
echo "== 3. memória com tudo escondido"
rm -f results-branch.jsonl
for i in 1 2; do
    powershell -NoProfile -File tools/measure.ps1 -Name "branch-hidden-$i" -Exe $EXE -Arguments "--dir \"$B\\data\"" \
        -Hidden -SettleSeconds 15 2>/dev/null | grep '^{' | tee -a results-branch.jsonl
done
echo "instalado:"
powershell -NoProfile -File tools/measure-installed.ps1 2>&1 | tail -1 | tee -a results-branch.jsonl
echo FIM
