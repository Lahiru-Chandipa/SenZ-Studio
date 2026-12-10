#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Err(err) = senz_studio_lib::run() {
        eprintln!("Failed to run SenZ Studio: {err}");
        std::process::exit(1);
    }
}
