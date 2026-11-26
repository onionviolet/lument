// Explicit opt-in automation for the real WKWebView. Absent from normal builds.
// A separate WebKit data-store identifier and data directory isolate synthetic fixtures.
use std::{fs, thread, time::Duration};
use tauri::Manager;
pub(crate) fn directory() -> Result<std::path::PathBuf, Box<dyn std::error::Error>> {
    let dir = std::path::PathBuf::from(std::env::var("LUMEN_PROOF_DIR")?);
    if !dir.is_absolute() || !dir.starts_with(std::env::current_dir()?.join("work")) {
        return Err("Proof directory must be inside this checkout's work directory".into());
    }
    Ok(dir)
}

// The WebKit data store for this proof run. Proofs that need a clean learner profile
// pass LUMEN_PROOF_STORE (32 hex digits); otherwise all proofs share one store.
pub fn store_identifier() -> [u8; 16] {
    let shared = [0x7b; 16];
    let Ok(hex) = std::env::var("LUMEN_PROOF_STORE") else { return shared };
    if hex.len() != 32 || !hex.is_ascii() {
        return shared;
    }
    let mut id = [0u8; 16];
    for (i, byte) in id.iter_mut().enumerate() {
        match u8::from_str_radix(&hex[2 * i..2 * i + 2], 16) {
            Ok(value) => *byte = value,
            Err(_) => return shared,
        }
    }
    id
}

pub fn validate(identifier: &str) -> Result<(), Box<dyn std::error::Error>> {
    if identifier == "local.lumen.learning.tauri" {
        return Err("Build proof bundles with --config src-tauri/tauri.proof.conf.json to keep the learner identity separate.".into());
    }
    directory()?;
    Ok(())
}

pub fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let dir = directory()?;
    fs::create_dir_all(&dir)?;
    let server = tiny_http::Server::http("127.0.0.1:0").map_err(|e| e.to_string())?;
    let endpoint = format!("http://{}", server.server_addr());
    fs::write(dir.join("endpoint"), &endpoint)?;
    let output = dir.clone();
    thread::spawn(move || {
        for mut request in server.incoming_requests() {
            if request.url() != "/result" || request.method() != &tiny_http::Method::Post {
                let _ = request.respond(tiny_http::Response::empty(404));
                continue;
            }
            let mut body = String::new();
            if request.as_reader().read_to_string(&mut body).is_ok() {
                let _ = fs::write(output.join("result.json"), body);
            }
            let _ = request.respond(tiny_http::Response::empty(200).with_header(
                tiny_http::Header::from_bytes("Access-Control-Allow-Origin", "*").unwrap(),
            ));
        }
    });
    let window = app.get_webview_window("main").unwrap();
    thread::spawn(move || {
        let mut previous = String::new();
        loop {
            if let Ok(command) = fs::read_to_string(dir.join("command.json")) {
                if command != previous {
                    if let Ok(value) = serde_json::from_str::<serde_json::Value>(&command) {
                        let id = value["id"].to_string();
                        if let Some(script) = value["script"].as_str() {
                            let js = format!("Promise.resolve().then(async()=>{{{script}\n}}).then(value=>({{id:{id},value}}),error=>({{id:{id},error:String(error),stack:error.stack}})).then(result=>fetch('{endpoint}/result',{{method:'POST',body:JSON.stringify(result)}}));");
                            let _ = window.eval(&js);
                        }
                    }
                    previous = command;
                }
            }
            thread::sleep(Duration::from_millis(100));
        }
    });
    Ok(())
}
