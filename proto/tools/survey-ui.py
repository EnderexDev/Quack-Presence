# O que pesa numa troca de GPU ou numa janela criada sob demanda: canvas/WebGL, vídeo, animações
# infinitas, backdrop-filter, e se o Rust já esconde o WebView2 (webview.hide / SetIsVisible).
import os, re, sys
from pathlib import Path

SKIP = {"node_modules", "target", "dist", "build", ".git", "gen"}
EXT = {".js", ".ts", ".tsx", ".jsx", ".css", ".html", ".rs", ".json", ".svelte", ".vue"}
pats = {
    # Só o uso de verdade: o contexto do canvas, a tag ou o import da biblioteca
    # Também o canvas criado por código (createElement, ou os montadores h()/el() dos apps) e os
    # imports com subcaminho (three/..., @pixi/...)
    "webgl/canvas": r"getContext\(['\"](webgl2?|2d)['\"]|<canvas\b|(createElement|\bh|\bel)\(['\"]canvas['\"]|(from|require\() *['\"](three|pixi\.js|@pixi)[/'\"]",
    "video": r"<video\b|HTMLVideoElement",
    "anim infinita": r"\binfinite\b",
    "backdrop-filter": r"backdrop-filter",
    "esconde webview2": r"webview\.hide\(\)|SetIsVisible",
    "nível de memória do webview2": r"MemoryUsageTargetLevel",
    "transparente": r"\"transparent\":\s*true",
}


def files(root: Path):
    """Os arquivos do repo, sem descer nas pastas de SKIP (só as de dentro do repo contam)"""
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP]
        for name in filenames:
            f = Path(dirpath) / name
            # Só arquivo comum: um pipe com extensão .js travaria a leitura
            if f.suffix in EXT and f.is_file():
                yield f


for repo in sys.argv[1:]:
    root = Path(repo); hits = {k: set() for k in pats}
    for f in files(root):
        try:
            if f.stat().st_size > 2_000_000:
                continue
            t = f.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        for k, p in pats.items():
            if re.search(p, t, re.I):
                hits[k].add(str(f.relative_to(root)))
    print(f"== {root.name}")
    for k, v in hits.items():
        print(f"  {k}: {len(v)} {sorted(v)[:6]}")
