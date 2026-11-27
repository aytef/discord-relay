fn main() {
    // nach dem Ziel fragen, nicht nach dem Rechner, auf dem gebaut wird
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=native/macos_tap.m");
        cc::Build::new()
            .file("native/macos_tap.m")
            .flag("-fobjc-arc")
            .flag("-mmacosx-version-min=14.4")
            .compile("relay_macos_tap");
        for framework in ["CoreAudio", "Foundation", "AppKit"] {
            println!("cargo:rustc-link-lib=framework={framework}");
        }
    }
    tauri_build::build()
}
