# Monta a bancada do Tauri em proto/tauri-bench (fora do git): uma cópia do HEAD (o código do
# 1.1.4) com duas mudanças só de medição, e uma segunda cópia sem as animações CSS.
#   1. QP_BENCH=1 mostra o painel da bandeja ao iniciar, no canto de baixo à direita;
#   2. com QP_BENCH=1 o painel não se esconde ao perder o foco ("janela aberta e sem foco").
# A variante "noanim" acrescenta "*,*::before,*::after { animation: none !important }" ao style.css,
# o que a branch perf/idle-cpu faz à mão (lá o código ainda não estava pronto para compilar).
import subprocess, sys, shutil, io, tarfile
from pathlib import Path

root = Path(__file__).resolve().parents[2]
bench = root / "proto" / "tauri-bench"

def export(dest: Path):
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    data = subprocess.run(["git", "-C", str(root), "archive", "HEAD", "app", "presence.mjs", "config.json"],
                          check=True, capture_output=True).stdout
    tarfile.open(fileobj=io.BytesIO(data)).extractall(dest, filter="data")

def patch(dest: Path, noanim: bool):
    main = dest / "app/src-tauri/src/main.rs"
    s = main.read_text(encoding="utf-8")
    old_setup = "            if args.iter().any(|a| a == \"--settings\") {"
    new_setup = """            if std::env::var_os("QP_BENCH").is_some() {
                if let Some(w) = app.get_webview_window("tray") {
                    // Um "ícone" de 1 px de largura e altura zero, apoiado na borda de baixo da área
                    // de trabalho, no canto direito (y = base - altura do painel - TRAY_GAP): o
                    // place_tray do app põe o painel em cima dele, e o tray_fit o reposiciona com
                    // a altura real a cada mudança de tamanho
                    if let Ok(Some(m)) = w.primary_monitor() {
                        let a = m.work_area();
                        let right = (a.position.x + a.size.width as i32) as f64;
                        let bottom = (a.position.y + a.size.height as i32) as f64;
                        *app.state::<Shared>().tray_rect.lock().unwrap() = Some((right - 1.0, bottom, 1.0, 0.0));
                        place_tray(app.handle(), &w);
                    }
                    let _ = w.show();
                }
            }
""" + old_setup
    assert s.count(old_setup) == 1
    s = s.replace(old_setup, new_setup)
    old_blur = "            (\"tray\", WindowEvent::Focused(false)) => {"
    assert s.count(old_blur) == 1
    s = s.replace(old_blur, "            (\"tray\", WindowEvent::Focused(false)) if std::env::var_os(\"QP_BENCH\").is_none() => {")
    main.write_text(s, encoding="utf-8")
    if noanim:
        css = dest / "app/ui/style.css"
        css.write_text(css.read_text(encoding="utf-8") + "\n*, *::before, *::after { animation: none !important; }\n", encoding="utf-8")

for name, noanim in [("anim", False), ("noanim", True)]:
    d = bench / name
    export(d)
    patch(d, noanim)
    print("pronto:", d)
