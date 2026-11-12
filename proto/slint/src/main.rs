// Experimento: a janela da bandeja do Quack Presence em Slint. Os dados são os do teste de
// status_view em app/src-tauri/src/main.rs (card tipo 3, "Programando · Quack"), no formato que o
// tray.js recebe do get_view; nada aqui fala com o presence.mjs.
#![windows_subsystem = "windows"]

use slint::{ComponentHandle, Model, ModelRc, SharedString, VecModel};

slint::include_modules!();

fn main() -> Result<(), slint::PlatformError> {
    let ui = Tray::new()?;

    // view.app, view.nivel, view.estado, view.tipo, view.linha1, view.linha2
    ui.set_app("StarX Studio".into());
    ui.set_nivel("ok".into());
    ui.set_estado("Card no Discord".into());
    ui.set_tipo("Assistindo".into());
    ui.set_linha1("Programando · Quack".into());
    ui.set_linha2("Editando código".into());
    // view.config: ativo, atualizarSozinho, modos (as chaves do config.json, em ordem alfabética
    // como o serde_json do Tauri entrega), modoAtivo
    ui.set_ativo(true);
    ui.set_auto_update(true);
    let modos: Vec<SharedString> = ["completo", "discreto", "normal"].iter().map(|s| (*s).into()).collect();
    ui.set_modos(ModelRc::new(VecModel::from(modos)));
    ui.set_modo_ativo("normal".into());
    // add_app_state: versao, instalado (falso, como o build de bancada do Tauri), atualizacao
    ui.set_versao("1.1.4".into());
    ui.set_instalado(false);
    ui.set_atualizacao("".into());

    let weak = ui.as_weak();
    ui.on_set_mode(move |name| {
        if let Some(ui) = weak.upgrade() {
            ui.set_modo_ativo(name);
        }
    });
    let weak = ui.as_weak();
    ui.on_toggle_ativo(move || {
        if let Some(ui) = weak.upgrade() {
            ui.set_ativo(!ui.get_ativo());
        }
    });
    let weak = ui.as_weak();
    ui.on_toggle_auto(move || {
        if let Some(ui) = weak.upgrade() {
            ui.set_auto_update(!ui.get_auto_update());
        }
    });
    ui.on_quit(|| {
        let _ = slint::quit_event_loop();
    });
    ui.on_command(|name| eprintln!("comando: {name}"));
    let _ = ui.get_modos().row_count();

    // O canto de baixo à direita da área de trabalho, onde o painel do Tauri abre. O Slint não
    // expõe a área de trabalho: SPI_GETWORKAREA direto do user32. Antes do show() o Slint ainda
    // não mede texto (o layout pede 303 px dos 455 reais) e a janela tem tamanho 0: a posição vai
    // antes com essa estimativa e é corrigida logo depois do show(), com o tamanho real, antes do
    // laço de eventos desenhar o primeiro quadro.
    // SAFETY: GetDpiForSystem não recebe nada e só lê a configuração do sistema
    let scale = unsafe { GetDpiForSystem() } as f32 / 96.0;
    let area = work_area();
    let gap = (10.0 * scale) as i32;
    let corner = |w: i32, h: i32| slint::PhysicalPosition::new(area.2 - w - gap, area.3 - h - gap);
    ui.window().set_position(corner((320.0 * scale).ceil() as i32, (ui.get_want_height() * scale).ceil() as i32));
    ui.show()?;
    // Logo depois do show() o tamanho ainda vem na escala que o Slint conhece (1,0 até o primeiro
    // evento de DPI): volta para px lógicos por ela e multiplica pela escala do sistema
    let size = ui.window().size().to_logical(ui.window().scale_factor());
    ui.window().set_position(corner((size.width * scale).ceil() as i32, (size.height * scale).ceil() as i32));
    slint::run_event_loop()
}

#[repr(C)]
struct Rect {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}

#[link(name = "user32")]
extern "system" {
    fn SystemParametersInfoW(action: u32, param: u32, pv: *mut Rect, win_ini: u32) -> i32;
    fn GetDpiForSystem() -> u32;
}

/** (esquerda, topo, direita, base) da área de trabalho do monitor principal, em pixels físicos */
fn work_area() -> (i32, i32, i32, i32) {
    let mut r = Rect { left: 0, top: 0, right: 1920, bottom: 1040 };
    // SAFETY: SPI_GETWORKAREA (0x30) escreve um RECT no ponteiro, que vive até o fim da chamada
    unsafe { SystemParametersInfoW(0x30, 0, &mut r, 0) };
    (r.left, r.top, r.right, r.bottom)
}
