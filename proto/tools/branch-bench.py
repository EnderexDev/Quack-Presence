# Copia o app da worktree perf/lighter-webview (com o que ainda não foi commitado) para
# proto/tauri-bench/branch e põe só o que a bancada precisa para ver o painel sem clicar no ícone:
# com QP_BENCH=open o painel abre ao iniciar no canto de baixo à direita e não se esconde ao perder
# o foco. O resto é o código da branch.
import shutil, sys
from pathlib import Path

src = Path(sys.argv[1])
root = Path(__file__).resolve().parents[2]
dest = root / "proto" / "tauri-bench" / "branch"
if dest.exists():
    shutil.rmtree(dest)
ignore = shutil.ignore_patterns("target", "node_modules", "gen")
shutil.copytree(src / "app", dest / "app", ignore=ignore)
for f in ["presence.mjs", "config.json"]:
    shutil.copy2(src / f, dest / f)

main = dest / "app/src-tauri/src/main.rs"
s = main.read_text(encoding="utf-8")
old_setup = '            if args.iter().any(|a| a == "--settings") {'
assert s.count(old_setup) == 1
s = s.replace(old_setup, '''            if std::env::var("QP_BENCH").as_deref() == Ok("open") {
                if let Some(w) = app.get_webview_window("tray") {
                    if let Ok(Some(m)) = w.primary_monitor() {
                        let a = m.work_area();
                        let right = (a.position.x + a.size.width as i32) as f64;
                        let bottom = (a.position.y + a.size.height as i32) as f64;
                        *app.state::<Shared>().tray_rect.lock().unwrap() = Some((right - 1.0, bottom, 1.0, 0.0));
                        place_tray(app.handle(), &w);
                    }
                    show(&w);
                }
            }
''' + old_setup)
old_blur = '            ("tray", WindowEvent::Focused(false)) => {'
assert s.count(old_blur) == 1
s = s.replace(old_blur, '            ("tray", WindowEvent::Focused(false)) if std::env::var("QP_BENCH").as_deref() != Ok("open") => {')
# QP_CHECK: 4 s depois de abrir, a página chama o comando check_update_now (o mesmo do botão
# Verificar) e o resultado sai no stderr. Sem clique simulado: só a chamada do comando.
old_ok = "    refresh(&app);\n    if found.is_some() {"
assert s.count(old_ok) == 1
s = s.replace(old_ok, '    eprintln!("check_update_now: {found:?}");\n' + old_ok)
old_ok2 = '''            if args.iter().any(|a| a == "--settings") {'''
assert s.count(old_ok2) == 1
s = s.replace(old_ok2, '''            if std::env::var_os("QP_CHECK").is_some() {
                let handle = app.handle().clone();
                thread::spawn(move || {
                    thread::sleep(Duration::from_secs(4));
                    if let Some(w) = handle.get_webview_window("tray") {
                        let _ = w.eval("window.__TAURI__.core.invoke('check_update_now').catch(() => {})");
                    }
                });
            }
''' + old_ok2, 1)
# Toda rejeição do comando (a cópia de dev, o updater, o GitHub) sai no stderr: o comando passa a
# ser um invólucro que imprime o erro do original
old_cmd = '''#[tauri::command]
async fn check_update_now(app: AppHandle) -> Result<Option<String>, String> {'''
assert s.count(old_cmd) == 1
s = s.replace(old_cmd, '''#[tauri::command]
async fn check_update_now(app: AppHandle) -> Result<Option<String>, String> {
    let result = check_update_now_inner(app).await;
    if let Err(e) = &result {
        eprintln!("check_update_now erro: {e}");
    }
    result
}

async fn check_update_now_inner(app: AppHandle) -> Result<Option<String>, String> {''')
main.write_text(s, encoding="utf-8")

# QP_VERSION na hora de gerar: finge outra versão (para o GitHub ter uma mais nova)
import os
fake = os.environ.get("QP_VERSION")
if fake:
    conf = dest / "app/src-tauri/tauri.conf.json"
    c = conf.read_text(encoding="utf-8")
    import re
    c, n = re.subn(r'"version": "[^"]+"', f'"version": "{fake}"', c, count=1)
    assert n == 1
    conf.write_text(c, encoding="utf-8")
print("pronto:", dest)
