#!/usr/bin/env bash
# As três ideias de memória do Tauri, sozinhas e juntas, com o painel escondido e aberto.
# Usa o exe "light" de tools/tauri-bench.py; sem variável nenhuma ele é o noanim.
# Saída: results-light.jsonl e results-light.log.
set -u
cd "$(dirname "$0")/.."
B="$(cygpath -w "$PWD/tauri-bench")"
GPU="WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --disable-gpu"
BASE="WEBVIEW2_USER_DATA_FOLDER=$B\\wv2-data"
rm -f results-light.jsonl results-light.log
run() { # nome, modo (hidden|open), variáveis extras
    local name="$1" mode="$2" extra="$3" flag=""
    [ "$mode" = hidden ] && flag="-Hidden -SettleSeconds 15"
    powershell -NoProfile -File tools/measure.ps1 -Name "light-$mode-$name" -Exe tauri-bench/out/qp-light.exe \
        -Arguments "--dir \"$B\\data\"" -Env "QP_BENCH=$mode;$BASE${extra:+;$extra}" $flag > m.tmp 2>&1
    cat m.tmp >> results-light.log; grep '^{' m.tmp >> results-light.jsonl; rm -f m.tmp
    sleep 3
}
for mode in hidden open; do
    run base "$mode" ""
    run lazy "$mode" "QP_LAZY=1"
    run memlow "$mode" "QP_MEMLOW=1"
    run gpu "$mode" "$GPU"
    run all "$mode" "QP_LAZY=1;QP_MEMLOW=1;$GPU"
done
echo FIM
