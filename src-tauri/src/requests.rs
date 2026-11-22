// Agent requests forwarded by `scripts/lumen request FILE.lumen-request.json`.
// Rust reads and size-checks the file, queues its JSON until the renderer drains it
// (so a cold launch keeps it), and writes the renderer's receipt to
// `FILE.lumen-receipt.json`. The renderer never supplies a path.
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Emitter, Manager};

const MAX_REQUEST_BYTES: u64 = 16 * 1024 * 1024;
const REQUEST_SUFFIX: &str = ".lumen-request.json";
const RECEIPT_SUFFIX: &str = ".lumen-receipt.json";
const KINDS: [&str; 7] = [
    "create-set",
    "list-sets",
    "lesson-set",
    "list-readings",
    "open-reading",
    "queue-reading-pdf",
    "reading-receipt",
];

#[derive(Default)]
pub struct Requests {
    pending: Mutex<Vec<serde_json::Value>>,
    receipts: Mutex<HashMap<String, PathBuf>>,
}

pub fn receipt_path(request: &Path) -> Option<PathBuf> {
    let name = request.file_name()?.to_str()?;
    let stem = name.strip_suffix(REQUEST_SUFFIX)?;
    (!stem.is_empty() && !stem.starts_with('.'))
        .then(|| request.with_file_name(format!("{stem}{RECEIPT_SUFFIX}")))
}

pub fn valid_id(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn write_receipt(path: &Path, receipt: &serde_json::Value) -> Result<(), String> {
    let temp = path.with_extension("tmp");
    fs::write(&temp, serde_json::to_vec(receipt).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    fs::rename(&temp, path).map_err(|e| e.to_string())
}

pub fn parse(bytes: &[u8]) -> Result<serde_json::Value, String> {
    let value: serde_json::Value =
        serde_json::from_slice(bytes).map_err(|e| format!("The request is not valid JSON: {e}"))?;
    if value["version"] != 1 {
        return Err("Unsupported request version.".into());
    }
    if !value["id"].as_str().is_some_and(valid_id) {
        return Err("The request needs an id of letters, digits and hyphens.".into());
    }
    if !value["kind"].as_str().is_some_and(|k| KINDS.contains(&k)) {
        return Err("Unsupported request kind.".into());
    }
    Ok(value)
}

fn accept(app: &AppHandle, path: &Path) -> Result<(serde_json::Value, PathBuf), String> {
    let receipt = receipt_path(path)
        .ok_or_else(|| format!("Request files must be named like name{REQUEST_SUFFIX}."))?;
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > MAX_REQUEST_BYTES {
        return Err("Requests must be files of at most 16 MiB.".into());
    }
    let mut value = parse(&fs::read(path).map_err(|e| e.to_string())?)?;
    if value["kind"] == "lesson-set" {
        let lesson = value["path"]
            .as_str()
            .ok_or("A lesson set needs the lesson path.")?;
        let (relative, markdown) = super::reader::read_linked(app, Path::new(lesson))?;
        value["path"] = relative.to_string_lossy().into_owned().into();
        value["markdown"] = markdown.into();
    }
    Ok((value, receipt))
}

pub fn enqueue(app: &AppHandle, path: &Path) {
    match accept(app, path) {
        Ok((value, receipt)) => {
            let id = value["id"].as_str().unwrap_or_default().to_owned();
            let state = app.state::<Requests>();
            state.receipts.lock().unwrap().insert(id, receipt);
            state.pending.lock().unwrap().push(value);
            let _ = app.emit("lumen:requests", ());
        }
        Err(message) => {
            // Refuse visibly: the agent reads this instead of waiting for a timeout.
            if let Some(receipt) = receipt_path(path) {
                let _ = write_receipt(&receipt, &serde_json::json!({"ok": false, "error": message}));
            }
            eprintln!("{message}");
        }
    }
}

#[tauri::command]
pub fn requests_take(state: tauri::State<Requests>) -> Vec<serde_json::Value> {
    std::mem::take(&mut *state.pending.lock().unwrap())
}

#[tauri::command]
pub fn request_receipt(
    state: tauri::State<Requests>,
    id: String,
    receipt: serde_json::Value,
) -> Result<(), String> {
    let path = state
        .receipts
        .lock()
        .unwrap()
        .remove(&id)
        .ok_or("No pending request has that id.")?;
    let mut receipt = receipt;
    receipt["id"] = id.into();
    write_receipt(&path, &receipt)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn receipt_sits_beside_a_named_request() {
        assert_eq!(
            receipt_path(Path::new("/tmp/x/abc.lumen-request.json")),
            Some(PathBuf::from("/tmp/x/abc.lumen-receipt.json"))
        );
        assert_eq!(receipt_path(Path::new("/tmp/x/abc.json")), None);
        assert_eq!(receipt_path(Path::new("/tmp/x/.lumen-request.json")), None);
    }

    #[test]
    fn parse_refuses_malformed_requests() {
        assert!(parse(br#"{"version":1,"id":"a-1","kind":"list-sets"}"#).is_ok());
        assert!(parse(b"not json").is_err());
        assert!(parse(br#"{"version":2,"id":"a","kind":"list-sets"}"#).is_err());
        assert!(parse(br#"{"version":1,"id":"../x","kind":"list-sets"}"#).is_err());
        assert!(parse(br#"{"version":1,"id":"a","kind":"delete-everything"}"#).is_err());
    }
}
