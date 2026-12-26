// Agent requests forwarded by `scripts/lumen request FILE.lumen-request.json`.
// Rust reads and size-checks the file, queues its JSON until the renderer drains it
// (so a cold launch keeps it), and writes the renderer's receipt to
// `FILE.lumen-receipt.json`. The renderer never supplies a path.
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Emitter, Manager};

const MAX_REQUEST_BYTES: u64 = 16 * 1024 * 1024;
const REQUEST_SUFFIX: &str = ".lumen-request.json";
const RECEIPT_SUFFIX: &str = ".lumen-receipt.json";
const KINDS: [&str; 20] = [
    "check-agent-access",
    "import-backup",
    "list-collections",
    "create-set",
    "update-set",
    "import-question-draft",
    "list-course-sources",
    "list-course-objectives",
    "list-course-question-drafts",
    "read-course-question-draft",
    "correct-question-draft",
    "read-source-revision",
    "list-sets",
    "lesson-set",
    "list-readings",
    "open-reading",
    "queue-reading-pdf",
    "reading-receipt",
    "queue-study-file",
    "study-file-receipt",
];

#[derive(Default)]
pub struct Requests {
    pending: Mutex<Vec<serde_json::Value>>,
    receipts: Mutex<HashMap<String, PathBuf>>,
    taken: Mutex<HashSet<String>>,
}

pub fn receipt_path(request: &Path) -> Option<PathBuf> {
    let name = request.file_name()?.to_str()?;
    let stem = name.strip_suffix(REQUEST_SUFFIX)?;
    (!stem.is_empty() && !stem.starts_with('.'))
        .then(|| request.with_file_name(format!("{stem}{RECEIPT_SUFFIX}")))
}

pub fn valid_id(id: &str) -> bool {
    (1..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

fn write_receipt(path: &Path, receipt: &serde_json::Value) -> Result<(), String> {
    let temp = path.with_extension("tmp");
    fs::write(
        &temp,
        serde_json::to_vec(receipt).map_err(|e| e.to_string())?,
    )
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
    let (mut value, receipt) = read_request(path)?;
    if value["kind"] == "lesson-set" {
        let lesson = value["path"]
            .as_str()
            .ok_or("A lesson set needs the lesson path.")?;
        let (relative, markdown) = super::reader::read_linked(app, Path::new(lesson))?;
        value["lessonPath"] = fs::canonicalize(lesson)
            .map_err(|error| error.to_string())?
            .to_string_lossy()
            .into_owned()
            .into();
        value["path"] = relative.to_string_lossy().into_owned().into();
        value["markdown"] = markdown.into();
    }
    Ok((value, receipt))
}

fn read_request(path: &Path) -> Result<(serde_json::Value, PathBuf), String> {
    let receipt = receipt_path(path)
        .ok_or_else(|| format!("Request files must be named like name{REQUEST_SUFFIX}."))?;
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > MAX_REQUEST_BYTES {
        return Err("Requests must be files of at most 16 MiB.".into());
    }
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_REQUEST_BYTES {
        return Err("Request grew beyond 16 MiB.".into());
    }
    let value = parse(&bytes)?;
    Ok((value, receipt))
}

const DEFERRED: &str = "Desktop is shutting down; delivery deferred.";
fn publish_notice(path: &Path, bytes: &[u8]) -> Result<(), String> {
    use std::{
        io::Write,
        sync::atomic::{AtomicU64, Ordering},
    };
    static NEXT: AtomicU64 = AtomicU64::new(0);
    let temp = path.with_extension(format!(
        "notice-{}-{}.tmp",
        std::process::id(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    ));
    let result = (|| -> std::io::Result<()> {
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        drop(file);
        match fs::hard_link(&temp, path) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => Ok(()),
            Err(error) => Err(error),
        }
    })();
    let _ = fs::remove_file(temp);
    result.map_err(|error| error.to_string())
}

fn defer_request(path: &Path) -> Result<(), String> {
    defer_request_bounded(path, 10000)
}
fn defer_request_bounded(path: &Path, claim_limit: u32) -> Result<(), String> {
    let (value, receipt) = read_request(path)?;
    let id = value["id"].as_str().unwrap();
    if receipt.exists() {
        // Never replace a durable result with a transient shutdown outcome.
        return Ok(());
    }
    let mcp_id = id
        .strip_prefix("bg-")
        .is_some_and(|hash| hash.len() == 60 && hash.bytes().all(|b| b.is_ascii_hexdigit()));
    if mcp_id {
        if path.file_name().and_then(|name| name.to_str()) != Some(&format!("{id}{REQUEST_SUFFIX}"))
        {
            return Err(
                "MCP request filename and identity differ; deferral was not published.".into(),
            );
        }
        let mut latest = None;
        for index in 0..claim_limit {
            let claim_path = path.with_file_name(format!("{id}.attempt-{index}.json"));
            match fs::metadata(&claim_path) {
                Ok(meta) if !meta.is_file() || meta.len() > 1024 => {
                    return Err("Invalid MCP dispatch claim size.".into())
                }
                Ok(_) => (),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => break,
                Err(error) => return Err(error.to_string()),
            }
            let bytes = match fs::read(&claim_path) {
                Ok(bytes) => bytes,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => break,
                Err(error) => return Err(error.to_string()),
            };
            if bytes.len() > 1024 {
                return Err("Invalid MCP dispatch claim.".into());
            }
            let claim: serde_json::Value =
                serde_json::from_slice(&bytes).map_err(|_| "Invalid MCP dispatch claim.")?;
            if claim["id"] != id
                || claim["index"].as_u64() != Some(index as u64)
                || !claim["queuedAt"]
                    .as_u64()
                    .is_some_and(|n| n <= 9_007_199_254_740_991)
            {
                return Err("MCP dispatch claim does not match the request.".into());
            }
            latest = Some(claim_path.with_extension("json.error"));
        }
        if path
            .with_file_name(format!("{id}.attempt-{claim_limit}.json"))
            .exists()
        {
            return Err("MCP dispatch history exceeds the deferral safety bound; request remains unconfirmed.".into());
        }
        let marker =
            latest.ok_or("No validated MCP dispatch claim; request remains unconfirmed.")?;
        publish_notice(&marker, DEFERRED.as_bytes())
    } else {
        // Direct callers have no durable MCP attempt to retry. Refuse explicitly
        // without claiming success; they may resend after the application exits.
        publish_notice(
            &receipt,
            &serde_json::to_vec(&serde_json::json!({"id": id, "ok": false,
            "error": "Desktop is shutting down. Resend this request after it exits."}))
            .map_err(|e| e.to_string())?,
        )
    }
}

pub fn defer_during_shutdown(path: &Path) {
    if let Err(error) = defer_request(path) {
        eprintln!("Could not defer shutdown delivery: {error}");
    }
}

fn detach_pending(state: &Requests) -> Vec<PathBuf> {
    let mut pending = state.pending.lock().unwrap();
    let taken = state.taken.lock().unwrap();
    let mut receipts = state.receipts.lock().unwrap();
    std::mem::take(&mut *pending)
        .into_iter()
        .filter_map(|value| {
            let id = value["id"].as_str()?;
            if taken.contains(id) {
                return None;
            }
            let receipt = receipts.remove(id)?;
            let stem = receipt
                .file_name()?
                .to_str()?
                .strip_suffix(RECEIPT_SUFFIX)?;
            Some(receipt.with_file_name(format!("{stem}{REQUEST_SUFFIX}")))
        })
        .collect()
}

pub fn close_admission(app: &AppHandle) {
    for path in detach_pending(&app.state::<Requests>()) {
        defer_during_shutdown(&path);
    }
}

pub fn enqueue(app: &AppHandle, path: &Path) {
    #[cfg(windows)]
    if super::shutdown::active(app) {
        defer_during_shutdown(path);
        return;
    }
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
                let _ = write_receipt(
                    &receipt,
                    &serde_json::json!({"ok": false, "error": message}),
                );
            }
            eprintln!("{message}");
        }
    }
}

#[tauri::command]
pub fn requests_take(state: tauri::State<Requests>) -> Vec<serde_json::Value> {
    take_pending(&state)
}
fn take_pending(state: &Requests) -> Vec<serde_json::Value> {
    let mut pending = state.pending.lock().unwrap();
    let mut taken = state.taken.lock().unwrap();
    let values = std::mem::take(&mut *pending);
    for value in &values {
        if let Some(id) = value["id"].as_str() {
            taken.insert(id.into());
        }
    }
    values
}

#[tauri::command]
pub fn request_receipt(
    state: tauri::State<Requests>,
    id: String,
    receipt: serde_json::Value,
) -> Result<(), String> {
    store_receipt(&state, id, receipt)
}
fn store_receipt(
    state: &Requests,
    id: String,
    mut receipt: serde_json::Value,
) -> Result<(), String> {
    let path = state
        .receipts
        .lock()
        .unwrap()
        .get(&id)
        .cloned()
        .ok_or("No pending request has that id.")?;
    receipt["id"] = id.clone().into();
    let result = write_receipt(&path, &receipt);
    if result.is_ok() {
        {
            let mut receipts = state.receipts.lock().unwrap();
            if receipts.get(&id) == Some(&path) {
                receipts.remove(&id);
            }
        }
        state.taken.lock().unwrap().remove(&id);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Synthetic(std::path::PathBuf);
    impl Synthetic {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!(
                "lumen-shutdown-test-{}-{}",
                std::process::id(),
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap()
                    .as_nanos()
            ));
            fs::create_dir(&dir).unwrap();
            Self(dir)
        }
        fn request(&self, id: &str) -> PathBuf {
            let path = self.0.join(format!("{id}{REQUEST_SUFFIX}"));
            fs::write(&path, serde_json::json!({"version":1,"id":id,"kind":"create-set","set":{"title":"Synthetic"}}).to_string()).unwrap();
            path
        }
        fn claim(&self, id: &str, index: u32) -> PathBuf {
            let path = self.0.join(format!("{id}.attempt-{index}.json"));
            fs::write(
                &path,
                serde_json::json!({"id":id,"index":index,"queuedAt":1}).to_string(),
            )
            .unwrap();
            path
        }
    }
    impl Drop for Synthetic {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn shutdown_defers_latest_valid_attempt_without_terminal_receipt() {
        let fixture = Synthetic::new();
        let id = format!("bg-{}", "a".repeat(60));
        let path = fixture.request(&id);
        let older = fixture.claim(&id, 0);
        let latest = fixture.claim(&id, 1);
        defer_request(&path).unwrap();
        assert_eq!(
            fs::read_to_string(latest.with_extension("json.error")).unwrap(),
            DEFERRED
        );
        assert!(!older.with_extension("json.error").exists());
        assert!(!receipt_path(&path).unwrap().exists());
        defer_request(&path).unwrap();
        assert!(!fs::read_dir(&fixture.0).unwrap().any(|entry| entry
            .unwrap()
            .path()
            .extension()
            .is_some_and(|e| e == "tmp")));
    }

    #[test]
    fn shutdown_preserves_existing_terminal_receipts_and_refuses_generic_requests_explicitly() {
        let fixture = Synthetic::new();
        let path = fixture.request("generic-request");
        defer_request(&path).unwrap();
        let receipt = receipt_path(&path).unwrap();
        let refused: serde_json::Value =
            serde_json::from_slice(&fs::read(&receipt).unwrap()).unwrap();
        assert_eq!(refused["ok"], false);
        for ok in [true, false] {
            let bytes =
                serde_json::json!({"id":"generic-request","ok":ok,"kind":"existing-terminal"})
                    .to_string();
            fs::write(&receipt, &bytes).unwrap();
            defer_request(&path).unwrap();
            assert_eq!(fs::read_to_string(&receipt).unwrap(), bytes);
        }
    }

    #[test]
    fn shutdown_refuses_mismatched_missing_and_oversized_claims_without_notice_or_receipt() {
        let fixture = Synthetic::new();
        let id = format!("bg-{}", "b".repeat(60));
        let path = fixture.request(&id);
        assert!(defer_request(&path).is_err());
        let claim = fixture.claim(&id, 0);
        for bytes in [
            serde_json::json!({"id":"wrong","index":0,"queuedAt":1}).to_string(),
            "x".repeat(1025),
        ] {
            fs::write(&claim, bytes).unwrap();
            assert!(defer_request(&path).is_err());
            assert!(!claim.with_extension("json.error").exists());
        }
        assert!(!receipt_path(&path).unwrap().exists());
    }

    #[test]
    fn shutdown_claim_cap_fails_closed_instead_of_marking_an_older_attempt() {
        let fixture = Synthetic::new();
        let id = format!("bg-{}", "c".repeat(60));
        let path = fixture.request(&id);
        let older = fixture.claim(&id, 0);
        let newer = fixture.claim(&id, 1);
        assert!(defer_request_bounded(&path, 1).is_err());
        assert!(!older.with_extension("json.error").exists());
        assert!(!newer.with_extension("json.error").exists());
        assert!(!receipt_path(&path).unwrap().exists());
    }

    #[test]
    fn admission_detaches_only_not_taken_requests_including_duplicate_guard() {
        let state = Requests::default();
        state
            .pending
            .lock()
            .unwrap()
            .push(serde_json::json!({"id":"in-flight"}));
        state.receipts.lock().unwrap().insert(
            "in-flight".into(),
            PathBuf::from("in-flight.lumen-receipt.json"),
        );
        assert_eq!(take_pending(&state).len(), 1);
        state.pending.lock().unwrap().extend([
            serde_json::json!({"id":"in-flight"}),
            serde_json::json!({"id":"pending"}),
        ]);
        state.receipts.lock().unwrap().insert(
            "pending".into(),
            PathBuf::from("pending.lumen-receipt.json"),
        );
        assert_eq!(
            detach_pending(&state),
            vec![PathBuf::from("pending.lumen-request.json")]
        );
        assert!(state.pending.lock().unwrap().is_empty());
        assert!(state.receipts.lock().unwrap().contains_key("in-flight"));
        assert!(state.taken.lock().unwrap().contains("in-flight"));
    }

    #[test]
    fn failed_receipt_write_retains_delivery_mapping_and_taken_until_retry_succeeds() {
        let fixture = Synthetic::new();
        let state = Requests::default();
        let receipt = fixture.0.join("synthetic.lumen-receipt.json");
        fs::create_dir(&receipt).unwrap();
        state
            .receipts
            .lock()
            .unwrap()
            .insert("synthetic".into(), receipt.clone());
        state.taken.lock().unwrap().insert("synthetic".into());
        assert!(store_receipt(&state, "synthetic".into(), serde_json::json!({"ok":true})).is_err());
        assert_eq!(
            state.receipts.lock().unwrap().get("synthetic"),
            Some(&receipt)
        );
        assert!(state.taken.lock().unwrap().contains("synthetic"));
        fs::remove_dir(&receipt).unwrap();
        store_receipt(&state, "synthetic".into(), serde_json::json!({"ok":true})).unwrap();
        assert!(!state.receipts.lock().unwrap().contains_key("synthetic"));
        assert!(!state.taken.lock().unwrap().contains("synthetic"));
        assert_eq!(
            serde_json::from_slice::<serde_json::Value>(&fs::read(receipt).unwrap()).unwrap()["ok"],
            true
        );
    }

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
        assert!(parse(br#"{"version":1,"id":"a-1","kind":"update-set"}"#).is_ok());
        assert!(parse(br#"{"version":1,"id":"a-1","kind":"import-question-draft"}"#).is_ok());
        assert!(parse(br#"{"version":1,"id":"a-1","kind":"list-course-sources"}"#).is_ok());
        assert!(parse(br#"{"version":1,"id":"a-1","kind":"list-course-objectives"}"#).is_ok());
        assert!(parse(br#"{"version":1,"id":"a-1","kind":"list-course-question-drafts"}"#).is_ok());
        assert!(parse(br#"{"version":1,"id":"a-1","kind":"read-course-question-draft"}"#).is_ok());
        assert!(parse(br#"{"version":1,"id":"a-1","kind":"correct-question-draft"}"#).is_ok());
        assert!(parse(br#"{"version":1,"id":"a-1","kind":"read-source-revision"}"#).is_ok());
        assert!(parse(b"not json").is_err());
        assert!(parse(br#"{"version":2,"id":"a","kind":"list-sets"}"#).is_err());
        assert!(parse(br#"{"version":1,"id":"../x","kind":"list-sets"}"#).is_err());
        assert!(parse(br#"{"version":1,"id":"a","kind":"delete-everything"}"#).is_err());
    }
}
