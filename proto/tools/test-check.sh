#!/usr/bin/env bash
# O comando check_update_now da branch, como cópia instalada e com o automático desligado:
#   a versão publicada mais nova (1.1.6): deve responder None;
#   1.1.0 fingida: deve achar a 1.1.6 e o painel mostrar "Versão 1.1.6 disponível" e Atualizar;
#   cópia de desenvolvimento (o exe fora da pasta do --dir): deve imprimir a recusa.
set -u
cd "$(dirname "$0")/.."
SRC="E:/worktrees/Quack Presence/perf-lighter-webview"
export CARGO_TARGET_DIR="$PWD/tauri-bench/target"
for v in 1.1.6 1.1.0; do
    d="tauri-bench/data-inst-$v"
    QP_VERSION=$v python tools/branch-bench.py "$SRC" >/dev/null || exit 1
    (cd tauri-bench/branch/app/src-tauri && cargo build --release 2>&1 | grep -E "^error|-->|Finished")
    mkdir -p "$d"
    cp tauri-bench/target/release/quack-presence-tray.exe "$d/"
    cp tauri-bench/data/presence.status.json "$d/"
    sed 's/"atualizarSozinho": true/"atualizarSozinho": false/' tauri-bench/data/config.json > "$d/config.json"
    echo "== versão $v"
    powershell -NoProfile -File tools/test-check-command.ps1 -Exe "$d/quack-presence-tray.exe" -Dir "$(cygpath -w "$PWD/$d")" \
        -Shot "$(cygpath -w "$PWD/shots/check-$v.png")" 2>&1 | grep -v '^\['
done
echo "== cópia de desenvolvimento"
powershell -NoProfile -File tools/test-check-command.ps1 -Exe "tauri-bench/data-inst-1.1.0/quack-presence-tray.exe" -Dir "$(cygpath -w "$PWD/tauri-bench/data")" \
    -Shot "$(cygpath -w "$PWD/shots/check-dev.png")" 2>&1 | grep -v '^\['
echo FIM
