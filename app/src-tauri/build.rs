fn main() {
    // O recurso do exe e generate_context! precisam da mesma configuração.
    if cfg!(feature = "dev-app") {
        println!("cargo:rerun-if-changed=tauri.dev.conf.json");
        let config = include_str!("tauri.dev.conf.json").lines().collect::<String>();
        std::env::set_var("TAURI_CONFIG", &config);
        println!("cargo:rustc-env=TAURI_CONFIG={config}");
    }
    tauri_build::build()
}
