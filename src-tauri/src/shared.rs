// Boards kept in step through a folder the learner's own service already copies, such as iCloud Drive or Dropbox.
// Each device writes only its own file for a board and reads the others', so two devices never write the same file.
// Pictures are stored once under the name of their contents. The page never supplies a path, and nothing is deleted.
use std::{fs, path::{Path, PathBuf}, time::UNIX_EPOCH};
use tauri::ipc::{InvokeBody, Request, Response};
#[cfg(not(feature = "proof"))]
use tauri_plugin_dialog::DialogExt;

const MOST: u64 = 64 * 1024 * 1024;
const NAME: &str = "Lumen boards";

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct Copy { board: String, device: String, size: u64, modified: u64 }

fn setting(app: &tauri::AppHandle) -> Result<PathBuf, String> { Ok(crate::preferences(app)?.with_file_name("boards-folder.txt")) }
fn chosen(app: &tauri::AppHandle) -> Option<PathBuf> {
    let text = fs::read_to_string(setting(app).ok()?).ok()?;
    let dir = PathBuf::from(text.trim());
    (!text.trim().is_empty() && dir.is_dir()).then_some(dir)
}
fn root(app: &tauri::AppHandle) -> Result<PathBuf, String> { chosen(app).map(|d| d.join(NAME)).ok_or_else(|| "The shared folder isn't there right now.".into()) }
fn good(name: &str) -> bool { (1..=80).contains(&name.len()) && name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-') }
fn hash(name: &str) -> bool { name.len() == 64 && name.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) }
fn header(request: &Request, name: &str) -> Result<String, String> { Ok(request.headers().get(name).and_then(|v| v.to_str().ok()).ok_or("Missing name")?.to_string()) }
fn body<'a>(request: &'a Request) -> Result<&'a [u8], String> {
    match request.body() { InvokeBody::Raw(b) if b.len() as u64 <= MOST => Ok(b), _ => Err("Expected a file up to 64 MB".into()) }
}
fn put(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or("No folder")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let temp = dir.join(format!(".{}.{}.lumen-tmp", path.file_name().unwrap_or_default().to_string_lossy(), std::process::id()));
    crate::write_whole(&temp, bytes)?;
    fs::rename(&temp, path).map_err(|e| { let _ = fs::remove_file(&temp); e.to_string() })
}
fn get(path: &Path) -> Result<Vec<u8>, String> {
    if fs::metadata(path).map_err(|e| e.to_string())?.len() > MOST { return Err("That file is larger than 64 MB.".into()); }
    fs::read(path).map_err(|e| e.to_string())
}
fn copies(root: &Path) -> Vec<Copy> {
    let mut all = Vec::new();
    for board in fs::read_dir(root).into_iter().flatten().flatten() {
        let name = board.file_name().to_string_lossy().into_owned();
        if !good(&name) || name == "files" { continue }
        for file in fs::read_dir(board.path()).into_iter().flatten().flatten() {
            let file_name = file.file_name().to_string_lossy().into_owned();
            let (Some(device), Ok(meta)) = (file_name.strip_suffix(".json").filter(|d| good(d)), file.metadata()) else { continue };
            let modified = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64);
            if meta.is_file() { all.push(Copy { board: name.clone(), device: device.into(), size: meta.len(), modified }); }
        }
    }
    all
}
#[tauri::command]
pub fn shared_get(app: tauri::AppHandle) -> Option<String> { chosen(&app).map(|p| p.to_string_lossy().into_owned()) }
#[tauri::command]
pub async fn shared_choose(app: tauri::AppHandle) -> Result<Option<String>, String> {
    #[cfg(feature = "proof")]
    let picked = std::env::var_os("LUMEN_PROOF_SHARED_DIR").map(PathBuf::from);
    #[cfg(not(feature = "proof"))]
    let picked = match app.dialog().file().blocking_pick_folder() { Some(f) => Some(f.into_path().map_err(|e| e.to_string())?), None => None };
    let Some(dir) = picked else { return Ok(None) };
    if !dir.is_dir() { return Err("That is not a folder".into()); }
    put(&setting(&app)?, dir.to_string_lossy().as_bytes())?;
    Ok(Some(dir.to_string_lossy().into_owned()))
}
/// Forgets the folder. The files in it stay.
#[tauri::command]
pub fn shared_clear(app: tauri::AppHandle) -> Result<(), String> {
    match fs::remove_file(setting(&app)?) { Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()), _ => Ok(()) }
}
#[tauri::command]
pub async fn shared_list(app: tauri::AppHandle) -> Result<Vec<Copy>, String> { Ok(copies(&root(&app)?)) }
#[tauri::command]
pub async fn shared_read(app: tauri::AppHandle, board: String, device: String) -> Result<Response, String> {
    if !good(&board) || !good(&device) { return Err("Unknown board".into()); }
    get(&root(&app)?.join(board).join(format!("{device}.json"))).map(Response::new)
}
#[tauri::command]
pub async fn shared_write(app: tauri::AppHandle, request: Request<'_>) -> Result<(), String> {
    let (board, device) = (header(&request, "x-lumen-board")?, header(&request, "x-lumen-device")?);
    if !good(&board) || !good(&device) || board == "files" { return Err("Unknown board".into()); }
    put(&root(&app)?.join(board).join(format!("{device}.json")), body(&request)?)
}
#[tauri::command]
pub async fn shared_picture(app: tauri::AppHandle, name: String) -> Result<Response, String> {
    if !hash(&name) { return Err("Unknown picture".into()); }
    get(&root(&app)?.join("files").join(name)).map(Response::new)
}
#[tauri::command]
pub async fn shared_put_picture(app: tauri::AppHandle, request: Request<'_>) -> Result<(), String> {
    let name = header(&request, "x-lumen-picture")?;
    if !hash(&name) { return Err("Unknown picture".into()); }
    let path = root(&app)?.join("files").join(name);
    if path.exists() { return Ok(()); }
    put(&path, body(&request)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lists_only_device_files_and_refuses_paths() {
        let root = std::env::temp_dir().join(format!("lumen-shared-test-{}", std::process::id())).join(NAME);
        put(&root.join("b-1").join("maca1234.json"), b"{}").unwrap();
        put(&root.join("b-1").join("maca1234.json"), b"{\"a\":1}").unwrap();
        put(&root.join("b-1").join("maca1234 (conflicted copy).json"), b"{}").unwrap();
        put(&root.join("files").join("x.json"), b"{}").unwrap();
        let all = copies(&root);
        assert_eq!(all.len(), 1);
        assert_eq!((all[0].board.as_str(), all[0].device.as_str(), all[0].size), ("b-1", "maca1234", 7));
        for bad in ["", "..", "../x", "a/b", "A", "a.b"] { assert!(!good(bad), "{bad}"); }
        assert!(hash(&"a".repeat(64)) && !hash("..") && !hash(&"g".repeat(64)));
        fs::remove_dir_all(root.parent().unwrap()).unwrap();
    }
}
