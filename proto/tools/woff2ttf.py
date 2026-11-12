# Converte as fontes .woff2 do app para .ttf: nem o Slint (fontdb) nem o DirectWrite leem woff2.
import sys
from pathlib import Path
from fontTools.ttLib import TTFont

src, dst = Path(sys.argv[1]), Path(sys.argv[2])
for p in src.glob("*.woff2"):
    f = TTFont(p)
    f.flavor = None
    f.save(dst / (p.stem + ".ttf"))
    print(p.name, "->", p.stem + ".ttf")
