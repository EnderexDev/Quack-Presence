#!/usr/bin/env bash
# Segunda parte do teste da branch: o painel pelo ícone (com o menu de ícones ocultos) e a memória
# depois de 3 minutos parado, para comparar com o instalado, que já roda há horas.
set -u
cd "$(dirname "$0")/.."
B="$(cygpath -w "$PWD/tauri-bench")"
EXE=tauri-bench/out/qp-branch.exe
echo "== painel pelo ícone"
powershell -NoProfile -File tools/test-tray-click.ps1 -Exe $EXE -Dir "$B\\data" -Shot "$(cygpath -w "$PWD/shots/branch-tray.png")" 2>&1 | grep -v '^\['
echo "== memória depois de 3 min parado"
powershell -NoProfile -File tools/measure.ps1 -Name "branch-hidden-3min" -Exe $EXE -Arguments "--dir \"$B\\data\"" \
    -Hidden -SettleSeconds 180 2>/dev/null | grep '^{' | tee -a results-branch.jsonl
echo "instalado:"
powershell -NoProfile -File tools/measure-installed.ps1 2>&1 | tail -1 | tee -a results-branch.jsonl
echo FIM
