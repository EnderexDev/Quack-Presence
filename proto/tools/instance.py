# Instâncias estáticas das fontes variáveis (o Slint lê só a instância padrão de uma fonte variável;
# a do Fredoka é a Light, e o título é Bold 700). Nome da família mantido, peso no OS/2.
import sys
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

d = Path(sys.argv[1])
jobs = [("Archivo", "Archivo", [400, 600, 700]), ("Fredoka", "Fredoka", [700]), ("JetBrainsMono", "JetBrains Mono", [600])]
names = {400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold"}
for stem, family, weights in jobs:
    for w in weights:
        f = TTFont(d / f"{stem}.ttf")
        axes = {"wght": w}
        if "wdth" in [a.axisTag for a in f["fvar"].axes]:
            axes["wdth"] = 100
        s = instancer.instantiateVariableFont(f, axes, updateFontNames=False)
        style = names[w]
        n = s["name"]
        n.removeNames(nameID=16); n.removeNames(nameID=17)
        n.setName(family, 1, 3, 1, 0x409); n.setName("Bold" if w == 700 else "Regular", 2, 3, 1, 0x409)
        n.setName(f"{family} {style}", 4, 3, 1, 0x409); n.setName(f"{family.replace(' ', '')}-{style}", 6, 3, 1, 0x409)
        n.setName(family, 16, 3, 1, 0x409); n.setName(style, 17, 3, 1, 0x409)
        s["OS/2"].usWeightClass = w
        s.save(d / f"{stem}-{style}.ttf")
        print(f"{stem}-{style}.ttf")
    (d / f"{stem}.ttf").unlink()
