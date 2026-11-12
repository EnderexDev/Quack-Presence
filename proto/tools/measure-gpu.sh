#!/usr/bin/env bash
# Com e sem GPU: 10 aberturas do painel e 3 rodadas do fps.js (rolar e apertar), alternando os
# modos. Saída: results-gpu.jsonl.
set -u
cd "$(dirname "$0")/.."
B="$(cygpath -w "$PWD/tauri-bench")"
EXE=tauri-bench/out/qp-light3.exe
NOGPU="WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-gpu"
BASE="WEBVIEW2_USER_DATA_FOLDER=$B\\wv2-data"
rm -f results-gpu.jsonl
for mode in gpu nogpu; do
    extra=""; [ $mode = nogpu ] && extra=";$NOGPU"
    powershell -NoProfile -File tools/measure.ps1 -Name "open10-$mode" -Exe $EXE -Arguments "--dir \"$B\\data\"" \
        -Env "QP_BENCH=open;$BASE$extra" -Launches 10 -SettleSeconds 2 -CpuSeconds 5 2>/dev/null | grep '^{' >> results-gpu.jsonl
    sleep 3
done
for i in 1 2 3; do
    for mode in gpu nogpu; do
        extra=""; [ $mode = nogpu ] && extra=";$NOGPU"
        powershell -NoProfile -File tools/measure-fps.ps1 -Name "fps-$mode-$i" -Exe $EXE -Dir "$B\\data" \
            -Env "QP_BENCH=hidden;QP_FPS=1;$BASE$extra" 2>/dev/null | grep '^{' >> results-gpu.jsonl
        sleep 3
    done
done
echo FIM
