# Para cada repo, o tauri.conf.json: as janelas (label, create, visible, additionalBrowserArgs) e se
# o código cria janelas por WebviewWindowBuilder. Só lê os repos de código, nada no AppData.
import json, os, re, sys
from pathlib import Path

SKIP = {"node_modules", "target", "dist", "build", ".git", "gen"}


def walk(root: Path, pattern):
    """Os arquivos do repo que casam com pattern, sem descer nas pastas de SKIP"""
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP]
        for name in filenames:
            f = Path(dirpath) / name
            # Só arquivo comum: um pipe com esse nome travaria a leitura
            if re.fullmatch(pattern, name) and f.is_file():
                yield f


for repo in sys.argv[1:]:
    root = Path(repo)
    confs = list(walk(root, r"tauri\.conf\.json"))
    print(f"== {root.name}: {len(confs)} tauri.conf.json")
    for c in confs:
        try:
            d = json.loads(c.read_text(encoding="utf-8-sig"))
        except (OSError, ValueError) as e:
            print("  ", c, "ilegível:", e)
            continue
        tauri = d.get("tauri") or {}
        wins = (d.get("app") or {}).get("windows") or tauri.get("windows") or []
        ver = d.get("version") or (d.get("package") or {}).get("version")
        print(f"  {c.relative_to(root)} versão {ver if ver is not None else 'desconhecida'}")
        for w in wins:
            print(f"    janela {w.get('label', 'main')}: create={w.get('create', True)} visible={w.get('visible', True)} args={w.get('additionalBrowserArgs')!r} {w.get('width')}x{w.get('height')}")
        n = blocks = hide_on_close = 0
        src = c.parent / "src"
        for rs in walk(src, r".*\.rs") if src.exists() else []:
            t = rs.read_text(encoding="utf-8", errors="ignore")
            n += len(re.findall(r"WebviewWindowBuilder::(new|from_config)", t))
            # prevent_close só bloqueia o fechamento; conta como "esconde ao fechar" quando um hide(
            # está perto dele, antes ou depois, no mesmo bloco (sem passar de chave)
            for m in re.finditer(r"prevent_close\(\)", t):
                blocks += 1
                before = t[max(0, m.start() - 300):m.start()].rsplit("{", 1)[-1].rsplit("}", 1)[-1]
                after = t[m.end():m.end() + 300].split("}", 1)[0]
                if re.search(r"\bhide\(", before + after):
                    hide_on_close += 1
        print(f"    janelas criadas no código: {n}; fechamentos bloqueados: {blocks}, dos quais escondem a janela: {hide_on_close}")
