// Folder-backed lessons stay on disk. The desktop stores only the linked folder and last file.
use std::{
    fs::{self, File},
    io::{ErrorKind, Read},
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;

const MAX_LESSON_BYTES: u64 = 1024 * 1024;
const MAX_SCAN_BYTES: u64 = 16 * 1024 * 1024;

#[derive(Default)]
pub struct Reader(Mutex<()>);

#[derive(Clone, Default, serde::Serialize, serde::Deserialize)]
pub struct ReaderState {
    folder: Option<PathBuf>,
    last: Option<PathBuf>,
    // Folders the learner linked through the dialog or the launcher, each with its last lesson.
    #[serde(default)]
    recent: Vec<LinkedFolder>,
}

#[derive(Clone, serde::Serialize, serde::Deserialize)]
pub struct LinkedFolder {
    folder: PathBuf,
    last: Option<PathBuf>,
}

const MAX_RECENT: usize = 8;

impl ReaderState {
    // Keep the current folder and its last lesson at the front of the remembered list.
    fn remember(&mut self) {
        let Some(folder) = self.folder.clone() else { return };
        self.recent.retain(|entry| entry.folder != folder);
        self.recent.insert(0, LinkedFolder { folder, last: self.last.clone() });
        self.recent.truncate(MAX_RECENT);
    }
}

#[derive(serde::Serialize)]
pub struct Entry {
    path: PathBuf,
    name: String,
    directory: bool,
}

fn error(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn state_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(super::data_dir(app)?.join("reader.json"))
}

fn load(app: &AppHandle) -> Result<ReaderState, String> {
    match fs::read(state_path(app)?) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(error),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(ReaderState::default()),
        Err(e) => Err(error(e)),
    }
}

fn update(
    app: &AppHandle,
    change: impl FnOnce(&mut ReaderState) -> Result<(), String>,
) -> Result<ReaderState, String> {
    let reader = app.state::<Reader>();
    let _guard = reader.0.lock().unwrap();
    let mut state = load(app)?;
    change(&mut state)?;
    let path = state_path(app)?;
    fs::create_dir_all(
        path.parent()
            .ok_or("Reader preferences folder unavailable.")?,
    )
    .map_err(error)?;
    let temp = path.with_extension("tmp");
    fs::write(&temp, serde_json::to_vec(&state).map_err(error)?).map_err(error)?;
    fs::rename(temp, path).map_err(error)?;
    Ok(state)
}

fn resolve(folder: &Path, relative: &Path) -> Result<PathBuf, String> {
    if relative
        .components()
        .any(|c| !matches!(c, std::path::Component::Normal(_)))
    {
        return Err("Choose a path within the linked folder.".into());
    }
    let resolved = folder.join(relative).canonicalize().map_err(error)?;
    if !resolved.starts_with(folder) {
        return Err("That path points outside the linked folder.".into());
    }
    Ok(resolved)
}

fn is_markdown(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("md") || ext.eq_ignore_ascii_case("markdown"))
}

fn is_scan(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| name.ends_with(".pinyin.json"))
}

fn folder(state: &ReaderState) -> Result<&Path, String> {
    state
        .folder
        .as_deref()
        .ok_or_else(|| "Link a lesson folder first.".into())
}

fn read(folder: &Path, relative: &Path) -> Result<String, String> {
    let path = resolve(folder, relative)?;
    if !(is_markdown(relative) || is_scan(relative)) || !path.is_file() {
        return Err("Choose a Markdown lesson or a pinyin book section.".into());
    }
    let limit = if is_scan(relative) {
        MAX_SCAN_BYTES
    } else {
        MAX_LESSON_BYTES
    };
    let mut text = String::new();
    File::open(path)
        .map_err(error)?
        .take(limit + 1)
        .read_to_string(&mut text)
        .map_err(error)?;
    if text.len() as u64 > limit {
        return Err(format!(
            "Reader files of this type must be at most {} MiB.",
            limit / 1024 / 1024
        ));
    }
    Ok(text)
}

fn link(app: &AppHandle, dir: &Path) -> Result<ReaderState, String> {
    let dir = dir.canonicalize().map_err(error)?;
    if !dir.is_dir() {
        return Err("Choose a folder of Markdown lessons.".into());
    }
    update(app, |state| {
        if state.folder.as_ref() != Some(&dir) {
            state.remember();
            state.last = state
                .recent
                .iter()
                .find(|entry| entry.folder == dir)
                .and_then(|entry| entry.last.clone());
            state.folder = Some(dir);
        }
        state.remember();
        Ok(())
    })
}

// Only folders already linked by the learner can be switched to.
fn switch(app: &AppHandle, dir: &Path) -> Result<ReaderState, String> {
    update(app, |state| {
        let Some(entry) = state.recent.iter().find(|entry| entry.folder == dir).cloned() else {
            return Err("Link that folder first.".into());
        };
        if !entry.folder.is_dir() {
            return Err("That folder is no longer available. Link it again.".into());
        }
        state.remember();
        state.folder = Some(entry.folder);
        state.last = entry.last;
        state.remember();
        Ok(())
    })
}

fn select(app: &AppHandle, path: &Path) -> Result<ReaderState, String> {
    update(app, |state| {
        let root = folder(state)?;
        let absolute;
        let relative = if path.is_absolute() {
            absolute = path.canonicalize().map_err(error)?;
            absolute
                .strip_prefix(root)
                .map_err(|_| "The lesson is outside the linked folder.")?
        } else {
            path
        };
        if is_scan(relative) {
            let path = resolve(root, relative)?;
            let metadata = path.metadata().map_err(error)?;
            if !metadata.is_file() || metadata.len() > MAX_SCAN_BYTES {
                return Err("Choose a pinyin book section of at most 16 MiB.".into());
            }
        } else {
            read(root, relative)?;
        }
        state.last = Some(relative.into());
        state.remember();
        Ok(())
    })
}

#[tauri::command]
pub fn reader_state(app: AppHandle) -> Result<ReaderState, String> {
    load(&app)
}

#[tauri::command]
pub async fn reader_choose(app: AppHandle) -> Result<Option<ReaderState>, String> {
    let Some(dir) = app.dialog().file().blocking_pick_folder() else {
        return Ok(None);
    };
    link(&app, &dir.into_path().map_err(error)?).map(Some)
}

#[tauri::command]
pub fn reader_switch(app: AppHandle, folder: PathBuf) -> Result<ReaderState, String> {
    switch(&app, &folder)
}

#[tauri::command]
pub fn reader_forget(app: AppHandle, folder: PathBuf) -> Result<ReaderState, String> {
    update(&app, |state| {
        state.recent.retain(|entry| entry.folder != folder);
        Ok(())
    })
}

#[tauri::command]
pub async fn reader_list(app: AppHandle, directory: PathBuf) -> Result<Vec<Entry>, String> {
    // A linked folder may need macOS permission or be waiting on a file provider.
    // Keep the window responsive while the operating system handles either case.
    tauri::async_runtime::spawn_blocking(move || list(&app, &directory))
        .await
        .map_err(error)?
}

fn list(app: &AppHandle, directory: &Path) -> Result<Vec<Entry>, String> {
    let state = load(app)?;
    let root = folder(&state)?;
    let dir = resolve(root, directory)?;
    let mut entries = Vec::new();
    for entry in fs::read_dir(dir).map_err(error)? {
        let entry = entry.map_err(error)?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let path = directory.join(entry.file_name());
        let Ok(resolved) = resolve(root, &path) else {
            continue;
        };
        let directory = resolved.is_dir();
        if directory || ((is_markdown(&path) || is_scan(&path)) && resolved.is_file()) {
            entries.push(Entry {
                path,
                name,
                directory,
            });
        }
    }
    entries.sort_by(|a, b| {
        b.directory
            .cmp(&a.directory)
            .then_with(|| a.name.cmp(&b.name))
    });
    Ok(entries)
}

// Names and modification times of study files in a folder the learner linked. Never reads contents.
const MAX_SCAN_ENTRIES: usize = 500;
const MAX_STUDY_FILE_BYTES: u64 = 5 * 1024 * 1024;

#[derive(Debug, serde::Serialize)]
pub struct ScanEntry {
    name: String,
    // Milliseconds since the Unix epoch, comparable with Date.now().
    modified: u64,
}

fn is_study_file(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.ends_with(".sheet.json") || lower.ends_with(".md") || lower.ends_with(".markdown")
}

// The folder must already be linked (current or remembered). Nothing is switched or saved.
fn linked_folder(state: &ReaderState, folder: &Path) -> Result<PathBuf, String> {
    let known = state.folder.as_deref() == Some(folder)
        || state.recent.iter().any(|entry| entry.folder == folder);
    if !known {
        return Err("Link that folder first.".into());
    }
    folder.canonicalize().map_err(error)
}

fn scan(root: &Path) -> Result<Vec<ScanEntry>, String> {
    let mut found = Vec::new();
    for entry in fs::read_dir(root).map_err(error)? {
        let entry = entry.map_err(error)?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || !is_study_file(&name) {
            continue;
        }
        // Metadata only, following links so a link to a folder or a missing target is skipped.
        let Ok(metadata) = fs::metadata(entry.path()) else { continue };
        if !metadata.is_file() || metadata.len() > MAX_STUDY_FILE_BYTES {
            continue;
        }
        let modified = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
            .map_or(0, |elapsed| elapsed.as_millis() as u64);
        found.push(ScanEntry { name, modified });
    }
    found.sort_by(|a, b| b.modified.cmp(&a.modified).then_with(|| a.name.cmp(&b.name)));
    found.truncate(MAX_SCAN_ENTRIES);
    Ok(found)
}

fn read_study_file(root: &Path, name: &str) -> Result<String, String> {
    let relative = Path::new(name);
    if relative.components().count() != 1 || !is_study_file(name) {
        return Err("Choose a study file in the linked folder.".into());
    }
    let path = resolve(root, relative)?;
    let mut bytes = Vec::new();
    File::open(&path)
        .map_err(error)?
        .take(MAX_STUDY_FILE_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(error)?;
    if bytes.len() as u64 > MAX_STUDY_FILE_BYTES {
        return Err("Study files must be under 5 MB.".into());
    }
    String::from_utf8(bytes).map_err(|_| "This study file is not UTF-8 text.".into())
}

#[tauri::command]
pub async fn reader_scan(app: AppHandle, folder: PathBuf) -> Result<Vec<ScanEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || scan(&linked_folder(&load(&app)?, &folder)?))
        .await
        .map_err(error)?
}

// Called only after the learner presses Import on one file.
#[tauri::command]
pub async fn reader_scan_read(app: AppHandle, folder: PathBuf, name: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        read_study_file(&linked_folder(&load(&app)?, &folder)?, &name)
    })
    .await
    .map_err(error)?
}

#[cfg(test)]
mod scan_tests {
    use super::*;

    fn temp(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("lumen-scan-{label}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn lists_only_study_file_names_and_times() {
        let dir = temp("list");
        for name in ["a.sheet.json", "b.md", "C.MARKDOWN", "notes.pdf", "x.pinyin.json", ".hidden.md", "plain.json"] {
            fs::write(dir.join(name), "synthetic").unwrap();
        }
        fs::create_dir(dir.join("folder.md")).unwrap();
        let mut names: Vec<_> = scan(&dir).unwrap().into_iter().map(|e| e.name).collect();
        names.sort();
        assert_eq!(names, ["C.MARKDOWN", "a.sheet.json", "b.md"]);
        assert!(scan(&dir).unwrap().iter().all(|e| e.modified > 0));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn only_a_linked_folder_can_be_scanned() {
        let dir = temp("linked");
        let state = ReaderState { recent: vec![LinkedFolder { folder: dir.clone(), last: None }], ..Default::default() };
        assert!(linked_folder(&state, &dir).is_ok());
        assert!(linked_folder(&state, &dir.join("..")).is_err());
        assert!(linked_folder(&ReaderState::default(), &dir).is_err());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn import_reads_one_named_study_file() {
        let dir = temp("read");
        fs::write(dir.join("lesson.md"), "# Lesson").unwrap();
        fs::write(dir.join("secret.txt"), "no").unwrap();
        let root = dir.canonicalize().unwrap();
        assert_eq!(read_study_file(&root, "lesson.md").unwrap(), "# Lesson");
        assert!(read_study_file(&root, "secret.txt").is_err());
        assert!(read_study_file(&root, "../lesson.md").is_err());
        assert!(read_study_file(&root, "sub/lesson.md").is_err());
        fs::remove_dir_all(dir).unwrap();
    }
}

#[tauri::command]
pub fn reader_open(app: AppHandle, path: PathBuf) -> Result<ReaderState, String> {
    if path.is_absolute() {
        return Err("Choose a path within the linked folder.".into());
    }
    select(&app, &path)
}

#[tauri::command]
pub async fn reader_read(app: AppHandle, path: PathBuf) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || read(folder(&load(&app)?)?, &path))
        .await
        .map_err(error)?
}

pub fn background_arguments(args: &[String]) -> bool {
    matches!(args, [command, _path] if command == "request-background")
}

pub fn arguments(app: &AppHandle, args: &[String], cwd: &Path) {
    let [command, path] = args else { return };
    let path = cwd.join(path);
    if command == "request" || command == "request-background" {
        super::requests::enqueue(app, &path);
        return;
    }
    let result = match command.as_str() {
        "link" => link(app, &path),
        "open" => select(app, &path),
        _ => return,
    };
    match result {
        Ok(_) => {
            let _ = app.emit("lumen:reader", ());
        }
        Err(message) => {
            let _ = app.emit("lumen:reader-error", &message);
            eprintln!("{message}");
        }
    }
}

#[cfg(test)]
mod argument_tests {
    use super::background_arguments;

    #[test]
    fn only_an_explicit_background_request_suppresses_activation() {
        let args = |values: &[&str]| values.iter().map(|value| value.to_string()).collect::<Vec<_>>();
        assert!(background_arguments(&args(&["request-background", "job.lumen-request.json"])));
        for foreground in [vec![], vec!["open", "lesson.md"], vec!["link", "lessons"],
            vec!["request", "job.lumen-request.json"], vec!["request-background"],
            vec!["request-background", "job.lumen-request.json", "extra"]] {
            assert!(!background_arguments(&args(&foreground)));
        }
    }
}

// Read a Markdown lesson by absolute path without changing the reader's last file.
pub fn read_linked(app: &AppHandle, path: &Path) -> Result<(PathBuf, String), String> {
    let state = load(app)?;
    let root = folder(&state)?;
    let absolute = path.canonicalize().map_err(error)?;
    let relative = absolute
        .strip_prefix(root)
        .map_err(|_| "The lesson is outside the folder linked in Lumen.")?
        .to_path_buf();
    if !is_markdown(&relative) {
        return Err("Choose a Markdown lesson.".into());
    }
    let text = read(root, &relative)?;
    Ok((relative, text))
}

// Preserve the general capture path for documents outside the linked folder.
pub fn open_document(app: &AppHandle, path: &Path) -> Result<bool, String> {
    if !is_markdown(path) {
        return Ok(false);
    }
    let state = load(app)?;
    let Some(root) = state.folder else {
        return Ok(false);
    };
    if !path
        .canonicalize()
        .is_ok_and(|path| path.starts_with(&root))
    {
        return Ok(false);
    }
    select(app, path)?;
    let _ = app.emit("lumen:reader", ());
    Ok(true)
}
