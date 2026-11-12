# Monta a bancada do Tauri em proto/tauri-bench (fora do git): uma cópia do HEAD (o código do
# 1.1.4) com duas mudanças só de medição, e uma segunda cópia sem as animações CSS.
#   1. QP_BENCH=open mostra o painel da bandeja ao iniciar, no canto de baixo à direita
#      (QP_BENCH=hidden deixa tudo escondido, o estado normal do app);
#   2. com QP_BENCH definido o painel não se esconde ao perder o foco ("janela aberta e sem foco").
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
    new_setup = """            if std::env::var("QP_BENCH").as_deref() == Ok("open") {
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

def patch_light(dest: Path):
    """As três ideias de memória, cada uma ligada por uma variável de ambiente, sobre o noanim:
    QP_LAZY   a janela de configurações nasce no primeiro clique e é destruída ao fechar;
    QP_MEMLOW o WebView2 de uma janela escondida fica com MemoryUsageTargetLevel LOW;
    (a GPU sai pela variável WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS, sem código)."""
    conf = dest / "app/src-tauri/tauri.conf.json"
    c = conf.read_text(encoding="utf-8")
    old = '"label": "settings",'
    assert c.count(old) == 1
    conf.write_text(c.replace(old, old + '\n        "create": false,'), encoding="utf-8")

    cargo = dest / "app/src-tauri/Cargo.toml"
    t = cargo.read_text(encoding="utf-8")
    assert t.count('winreg = "0.55"') == 1
    t = t.replace('winreg = "0.55"', 'winreg = "0.55"\nwebview2-com = "0.39"\nwindows-core = "0.62"')
    cargo.write_text(t, encoding="utf-8")

    main = dest / "app/src-tauri/src/main.rs"
    s = main.read_text(encoding="utf-8")
    helpers = '''
fn bench_on(name: &str) -> bool {
    std::env::var_os(name).is_some()
}

/** A janela de configurações, criada agora a partir do tauri.conf.json se ainda não existe */
fn settings_window(app: &AppHandle) -> Option<WebviewWindow> {
    if let Some(w) = app.get_webview_window("settings") {
        return Some(w);
    }
    let cfg = app.config().app.windows.iter().find(|w| w.label == "settings")?.clone();
    let w = tauri::WebviewWindowBuilder::from_config(app, &cfg).ok()?.build().ok()?;
    if bench_on("QP_MEMLOW") {
        mem_level(&w, true);
    }
    Some(w)
}

/** LOW pede ao WebView2 que devolva memória enquanto a janela está escondida; NORMAL ao mostrar */
fn mem_level(window: &WebviewWindow, low: bool) {
    let _ = window.with_webview(move |wv| {
        use webview2_com::Microsoft::Web::WebView2::Win32::*;
        use windows_core::Interface;
        unsafe {
            if let Ok(core) = wv.controller().CoreWebView2() {
                if let Ok(c19) = core.cast::<ICoreWebView2_19>() {
                    let level = if low { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
                    let _ = c19.SetMemoryUsageTargetLevel(level);
                }
            }
        }
    });
}

fn show_settings_window(app: &AppHandle) {
    // Com QP_LAZY a janela pode não existir: criar um WebView dentro de um comando síncrono ou do
    // evento da bandeja trava a thread principal no Windows, então ela nasce numa thread à parte
    if app.get_webview_window("settings").is_none() {
        let app = app.clone();
        thread::spawn(move || {
            if settings_window(&app).is_some() {
                show_settings_window(&app);
            }
        });
        return;
    }'''
    old_fn = "\nfn show_settings_window(app: &AppHandle) {"
    assert s.count(old_fn) == 1
    s = s.replace(old_fn, helpers)
    old_get = '''    if let Some(window) = app.get_webview_window("settings") {
        let _ = app.emit_to("settings", "settings-shown", ());'''
    assert s.count(old_get) == 1
    s = s.replace(old_get, '''    if let Some(window) = settings_window(app) {
        if bench_on("QP_MEMLOW") {
            mem_level(&window, false);
        }
        let _ = app.emit_to("settings", "settings-shown", ());''')

    # Sem QP_LAZY a janela nasce no início, como no app de hoje; com QP_MEMLOW as duas começam em LOW
    old_setup = '            if args.iter().any(|a| a == "--settings") {'
    assert s.count(old_setup) == 1
    s = s.replace(old_setup, '''            if !bench_on("QP_LAZY") {
                let _ = settings_window(app.handle());
            }
            if bench_on("QP_MEMLOW") && std::env::var("QP_BENCH").as_deref() != Ok("open") {
                if let Some(w) = app.get_webview_window("tray") {
                    mem_level(&w, true);
                }
            }
''' + old_setup)

    # Fechar as configurações: com QP_LAZY a janela é destruída, senão só escondida
    old_close = '''            ("settings", WindowEvent::CloseRequested { api, .. }) => {
                api.prevent_close();
                let _ = window.hide();
            }'''
    assert s.count(old_close) == 1
    s = s.replace(old_close, '''            ("settings", WindowEvent::CloseRequested { api, .. }) => {
                if !bench_on("QP_LAZY") {
                    api.prevent_close();
                    let _ = window.hide();
                    if bench_on("QP_MEMLOW") {
                        if let Some(w) = window.app_handle().get_webview_window("settings") {
                            mem_level(&w, true);
                        }
                    }
                }
            }''')
    # O painel escondido pela perda de foco também vai para LOW
    old_hide = "                    *window.app_handle().state::<Shared>().tray_hidden_at.lock().unwrap() = Some(Instant::now());"
    assert s.count(old_hide) == 1
    s = s.replace(old_hide, old_hide + '''
                    if bench_on("QP_MEMLOW") {
                        if let Some(w) = window.app_handle().get_webview_window("tray") {
                            mem_level(&w, true);
                        }
                    }''')
    # O painel volta para NORMAL ao abrir pelo ícone
    old_show = """    place_tray(app, &window);
    let _ = window.show();"""
    assert s.count(old_show) == 1
    s = s.replace(old_show, """    place_tray(app, &window);
    if bench_on("QP_MEMLOW") {
        mem_level(&window, false);
    }
    let _ = window.show();""")
    main.write_text(s, encoding="utf-8")

    # Cancelar e Esc escondiam a janela direto pelo JS, sem passar pelo CloseRequested: com close()
    # passam, e lá o QP_LAZY destrói a janela e o QP_MEMLOW a põe em LOW
    js = dest / "app/ui/settings.js"
    j = js.read_text(encoding="utf-8")
    old_js = "  window.__TAURI__.window.getCurrentWindow().hide();"
    assert j.count(old_js) == 1
    js.write_text(j.replace(old_js, "  window.__TAURI__.window.getCurrentWindow().close();"), encoding="utf-8")
    cap = dest / "app/src-tauri/capabilities/default.json"
    k = cap.read_text(encoding="utf-8")
    assert k.count('"core:window:allow-hide"') == 1
    cap.write_text(k.replace('"core:window:allow-hide"', '"core:window:allow-hide", "core:window:allow-close", "core:window:allow-set-title"'), encoding="utf-8")

    # QP_FPS: 4 s depois de abrir, roda tools/fps.js dentro da janela de configurações (que o
    # --settings mostra). O script escreve as fases e o resultado no título da janela.
    fps_js = (Path(__file__).parent / "fps.js").read_text(encoding="utf-8")
    s = main.read_text(encoding="utf-8")
    old_fps = '            if args.iter().any(|a| a == "--settings") {'
    assert s.count(old_fps) == 1
    s = s.replace(old_fps, '''            if bench_on("QP_FPS") {
                let handle = app.handle().clone();
                thread::spawn(move || {
                    thread::sleep(Duration::from_secs(4));
                    if let Some(w) = handle.get_webview_window("settings") {
                        let _ = w.eval(FPS_JS);
                    }
                });
            }
''' + old_fps)
    s += "\nconst FPS_JS: &str = r####\"" + fps_js + "\"####;\n"
    main.write_text(s, encoding="utf-8")

for name, noanim in [("anim", False), ("noanim", True), ("light", True)]:
    d = bench / name
    export(d)
    patch(d, noanim)
    if name == "light":
        patch_light(d)
    print("pronto:", d)
