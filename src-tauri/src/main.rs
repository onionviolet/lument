#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use std::{fs, sync::Mutex};
use tauri::{Emitter, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_opener::OpenerExt;
mod agents;
mod ocr;
mod reader;
mod requests;
mod shared;
#[cfg(windows)]
mod shutdown;

const SHORTCUT: &str = "CommandOrControl+Shift+Space";
#[derive(Clone, serde::Serialize, serde::Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct Info {
    global_capture: bool,
    shortcut_available: bool,
}
#[derive(Default)]
struct Desktop {
    info: Mutex<Info>,
    pending: Mutex<Vec<String>>,
    ready: Mutex<bool>,
}
fn data_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    #[cfg(feature = "proof")]
    if let Some(dir) = std::env::var_os("LUMEN_PROOF_DIR") {
        return Ok(std::path::PathBuf::from(dir));
    }
    app.path().app_data_dir().map_err(|e| e.to_string())
}
/// Writes a new file and waits until the disk has it, so that renaming it over an older backup can't leave a half-written one.
fn write_whole(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let written = fs::File::create(path).and_then(|mut file| {
        file.write_all(bytes)?;
        file.sync_all()
    });
    written.map_err(|e| {
        let _ = fs::remove_file(path);
        e.to_string()
    })
}
#[tauri::command]
async fn save_download(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<bool, String> {
    let encoded = request
        .headers()
        .get("x-lumen-name")
        .and_then(|v| v.to_str().ok())
        .ok_or("Missing filename")?;
    let decoded = percent_encoding::percent_decode_str(encoded)
        .decode_utf8()
        .map_err(|e| e.to_string())?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected binary download data".into());
    };
    let name = std::path::Path::new(decoded.as_ref())
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    let Some(file) = app.dialog().file().set_file_name(name).blocking_save_file() else {
        return Ok(false);
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    // Write alongside the destination and rename, leaving a prior backup intact on failure.
    let temp = path.with_extension(format!("{}.lumen-tmp", std::process::id()));
    write_whole(&temp, bytes)?;
    fs::rename(&temp, path).map_err(|e| e.to_string())?;
    Ok(true)
}
// ---- Automatic backups into a folder the learner chose ----
// The folder is stored beside the desktop preferences. The renderer never supplies a path:
// it can only ask to write a new `*.lumen.zip` into the chosen folder. Files are written
// to a temporary name and renamed, an existing file is never overwritten, and nothing is
// ever deleted.
fn backup_folder_file(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    Ok(preferences(app)?.with_file_name("backup-folder.txt"))
}
fn read_backup_folder(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    let text = fs::read_to_string(backup_folder_file(app).ok()?).ok()?;
    let dir = std::path::PathBuf::from(text.trim());
    (!text.trim().is_empty() && dir.is_dir()).then_some(dir)
}
#[tauri::command]
fn backup_folder_get(app: tauri::AppHandle) -> Option<String> {
    read_backup_folder(&app).map(|p| p.to_string_lossy().into_owned())
}
#[tauri::command]
async fn backup_folder_choose(app: tauri::AppHandle) -> Result<Option<String>, String> {
    #[cfg(feature = "proof")]
    let picked = std::env::var_os("LUMEN_PROOF_BACKUP_DIR").map(std::path::PathBuf::from);
    #[cfg(not(feature = "proof"))]
    let picked = match app.dialog().file().blocking_pick_folder() {
        Some(f) => Some(f.into_path().map_err(|e| e.to_string())?),
        None => None,
    };
    let Some(dir) = picked else { return Ok(None) };
    if !dir.is_dir() {
        return Err("That is not a folder".into());
    }
    let file = backup_folder_file(&app)?;
    let temp = file.with_extension("tmp");
    fs::write(&temp, dir.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
    fs::rename(&temp, &file).map_err(|e| e.to_string())?;
    Ok(Some(dir.to_string_lossy().into_owned()))
}
#[tauri::command]
fn backup_folder_clear(app: tauri::AppHandle) -> Result<(), String> {
    // Forgets the setting only; backups already in the folder are left alone.
    match fs::remove_file(backup_folder_file(&app)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}
#[tauri::command]
async fn backup_to_folder(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<String, String> {
    let dir = read_backup_folder(&app).ok_or("No backup folder is set")?;
    let encoded = request
        .headers()
        .get("x-lumen-name")
        .and_then(|v| v.to_str().ok())
        .ok_or("Missing filename")?;
    let decoded = percent_encoding::percent_decode_str(encoded)
        .decode_utf8()
        .map_err(|e| e.to_string())?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected binary backup data".into());
    };
    let name = std::path::Path::new(decoded.as_ref())
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    if !name.ends_with(".lumen.zip") || name.starts_with('.') {
        return Err("Backup files must be named like name.lumen.zip".into());
    }
    let path = dir.join(&name);
    if path.exists() {
        return Err("A backup with that name already exists; it was not replaced".into());
    }
    let temp = dir.join(format!(".{name}.{}.lumen-tmp", std::process::id()));
    write_whole(&temp, bytes)?;
    fs::rename(&temp, &path).map_err(|e| {
        let _ = fs::remove_file(&temp);
        e.to_string()
    })?;
    Ok(name)
}
#[tauri::command]
fn migration_backup(app: tauri::AppHandle) -> Result<tauri::ipc::Response, String> {
    let path = data_dir(&app)?.join("electron-transfer.lumen.zip");
    if !path.exists() {
        return Ok(tauri::ipc::Response::new(Vec::<u8>::new()));
    }
    fs::read(path)
        .map(tauri::ipc::Response::new)
        .map_err(|e| e.to_string())
}
#[tauri::command]
fn migration_navigation(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = data_dir(&app)?.join("electron-navigation.json");
    if !path.exists() {
        return Ok(None);
    }
    fs::read_to_string(path)
        .map(Some)
        .map_err(|e| e.to_string())
}
#[tauri::command]
fn migration_complete(app: tauri::AppHandle) -> Result<(), String> {
    let dir = data_dir(&app)?;
    let navigation = dir.join("electron-navigation.json");
    if navigation.exists() {
        fs::rename(&navigation, dir.join("electron-navigation.imported.json"))
            .map_err(|e| e.to_string())?;
    }
    fs::rename(
        dir.join("electron-transfer.lumen.zip"),
        dir.join("electron-transfer.imported.lumen.zip"),
    )
    .map_err(|e| e.to_string())
}
fn preferences(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = data_dir(app)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("desktop-preferences.json"))
}
fn show_main_window(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}
fn capture(app: &tauri::AppHandle) {
    show_main_window(app);
    let _ = app.emit("lumen:capture", ());
}
#[tauri::command]
async fn desktop_quit(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(windows)]
    {
        // Dispatch from the asynchronous command executor. A synchronous IPC
        // handler can otherwise close its own controller inside WebMessageReceived.
        let shutdown_app = app.clone();
        app.run_on_main_thread(move || shutdown::begin(&shutdown_app))
            .map_err(|error| error.to_string())?;
    }
    #[cfg(not(windows))]
    app.exit(0);
    Ok(())
}
/// Bytes free on the disk that holds the library, or nothing when the system won't say.
#[tauri::command]
fn free_space(app: tauri::AppHandle) -> Option<u64> {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStrExt;
        let mut dir = data_dir(&app).ok()?;
        while !dir.exists() {
            dir = dir.parent()?.to_path_buf();
        }
        let path = std::ffi::CString::new(dir.as_os_str().as_bytes()).ok()?;
        let mut stats: libc::statvfs = unsafe { std::mem::zeroed() };
        if unsafe { libc::statvfs(path.as_ptr(), &mut stats) } != 0 {
            return None;
        }
        Some(stats.f_bavail as u64 * stats.f_frsize as u64)
    }
    #[cfg(not(unix))]
    {
        let _ = app;
        None
    }
}
#[tauri::command]
fn desktop_info(state: tauri::State<Desktop>) -> Info {
    state.info.lock().unwrap().clone()
}
#[tauri::command]
fn global_capture(app: tauri::AppHandle, enabled: bool) -> Result<Info, String> {
    let state = app.state::<Desktop>();
    let old = state.info.lock().unwrap().clone();
    if old.shortcut_available {
        app.global_shortcut()
            .unregister(SHORTCUT)
            .map_err(|e| e.to_string())?;
    }
    let available = enabled && app.global_shortcut().register(SHORTCUT).is_ok();
    let next = Info {
        global_capture: enabled,
        shortcut_available: available,
    };
    let path = preferences(&app)?;
    let save = fs::write(
        path.with_extension("tmp"),
        serde_json::to_vec(&next).unwrap(),
    )
    .and_then(|_| fs::rename(path.with_extension("tmp"), &path));
    if let Err(e) = save {
        if available {
            let _ = app.global_shortcut().unregister(SHORTCUT);
        }
        if old.shortcut_available {
            let _ = app.global_shortcut().register(SHORTCUT);
        }
        return Err(e.to_string());
    }
    *state.info.lock().unwrap() = next.clone();
    Ok(next)
}
#[tauri::command]
fn reveal_data(app: tauri::AppHandle) -> Result<(), String> {
    app.opener()
        .open_path(
            app.path()
                .app_data_dir()
                .map_err(|e| e.to_string())?
                .to_string_lossy(),
            None::<&str>,
        )
        .map_err(|e| e.to_string())
}
fn deliver(app: &tauri::AppHandle, path: &str) -> Result<(), String> {
    let path = std::path::Path::new(path);
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;
    if !meta.is_file() || meta.len() > 20 * 1024 * 1024 {
        return Err("Choose a file up to 20 MB.".into());
    }
    let bytes = fs::read(path).map_err(|e| e.to_string())?;
    app.emit("lumen:file", serde_json::json!({"name": path.file_name().unwrap_or_default().to_string_lossy(), "bytes": bytes})).map_err(|e| e.to_string())
}
fn accept_document(app: &tauri::AppHandle, path: &std::path::Path) -> Result<(), String> {
    if reader::open_document(app, path)? {
        return Ok(());
    }
    let desktop = app.state::<Desktop>();
    let ready = desktop.ready.lock().unwrap();
    if *ready {
        deliver(app, &path.to_string_lossy())?;
    } else {
        desktop
            .pending
            .lock()
            .unwrap()
            .push(path.to_string_lossy().into_owned());
    }
    Ok(())
}
fn open_document(app: &tauri::AppHandle) {
    let app = app.clone();
    app.clone().dialog().file().pick_file(move |file| {
        if let Some(file) = file {
            match file.into_path() {
                Ok(path) => {
                    if let Err(e) = accept_document(&app, &path) {
                        let _ = app.emit("lumen:error", e);
                    }
                }
                Err(e) => {
                    let _ = app.emit("lumen:error", e.to_string());
                }
            }
        }
    });
}
#[tauri::command]
fn desktop_ready(app: tauri::AppHandle) -> Result<(), String> {
    let state = app.state::<Desktop>();
    *state.ready.lock().unwrap() = true;
    let paths = std::mem::take(&mut *state.pending.lock().unwrap());
    for path in paths {
        deliver(&app, &path)?;
    }
    Ok(())
}
#[tauri::command]
fn external_url(app: tauri::AppHandle, url: String) -> Result<(), String> {
    let parsed = url::Url::parse(&url).map_err(|e| e.to_string())?;
    if !["https", "http"].contains(&parsed.scheme())
        || !parsed.username().is_empty()
        || parsed.password().is_some()
    {
        return Err("External URL denied.".into());
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| e.to_string())
}
#[cfg(feature = "proof")]
mod proof;
fn main() {
    let context = tauri::generate_context!();
    #[cfg(feature = "proof")]
    if let Err(message) = proof::validate(&context.config().identifier) {
        eprintln!("{message}");
        std::process::exit(2);
    }
    #[cfg(all(windows, feature = "proof"))]
    let context = {
        let mut context = context;
        if std::env::var_os("LUMEN_PROOF_SINGLE_INSTANCE").is_some() {
            // The Windows plugin forwards by bundle identifier, regardless of
            // the executable path or WebView data directory. Two proof runs
            // must never deliver synthetic requests into each other's workers.
            use std::hash::{DefaultHasher, Hash, Hasher};
            let mut profile = DefaultHasher::new();
            proof::directory()
                .expect("validated proof directory")
                .hash(&mut profile);
            context
                .config_mut()
                .identifier
                .push_str(&format!(".p{:016x}", profile.finish()));
        }
        context
    };
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder.manage(shutdown::Shutdown::default());
    let single_instance = tauri_plugin_single_instance::init(|app, args, cwd| {
        let app = app.clone();
        let handle = app.clone();
        let _ = handle.run_on_main_thread(move || {
            #[cfg(windows)]
            if shutdown::active(&app) {
                if let [command, path] = args.get(1..).unwrap_or_default() {
                    if command == "request" || command == "request-background" {
                        requests::defer_during_shutdown(&std::path::Path::new(&cwd).join(path));
                    }
                }
                return;
            }
            if !reader::background_arguments(args.get(1..).unwrap_or_default()) {
                show_main_window(&app);
            }
            reader::arguments(
                &app,
                args.get(1..).unwrap_or_default(),
                std::path::Path::new(&cwd),
            );
        });
    });
    // Proofs normally run independently. The reader proof exercises argument forwarding
    // using a separate bundle identifier.
    #[cfg(feature = "proof")]
    let builder = if std::env::var_os("LUMEN_PROOF_SINGLE_INSTANCE").is_some() {
        builder.plugin(single_instance)
    } else {
        builder
    };
    #[cfg(not(feature = "proof"))]
    let builder = builder.plugin(single_instance);
    let builder = builder
        .manage(Desktop::default())
        .manage(reader::Reader::default())
        .manage(requests::Requests::default())
        .manage(agents::Helpers::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _, event| {
                    if event.state() == ShortcutState::Pressed {
                        capture(app);
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            desktop_quit,
            desktop_info,
            free_space,
            global_capture,
            reveal_data,
            desktop_ready,
            external_url,
            save_download,
            backup_folder_get,
            backup_folder_choose,
            backup_folder_clear,
            backup_to_folder,
            migration_backup,
            migration_navigation,
            migration_complete,
            reader::reader_state,
            reader::reader_choose,
            reader::reader_switch,
            reader::reader_forget,
            reader::reader_list,
            reader::reader_scan,
            reader::reader_scan_read,
            reader::reader_open,
            reader::reader_read,
            requests::requests_take,
            requests::request_receipt,
            agents::helpers_find,
            agents::helper_ask,
            agents::helper_stop,
            ocr::read_picture,
            shared::shared_get,
            shared::shared_choose,
            shared::shared_clear,
            shared::shared_list,
            shared::shared_read,
            shared::shared_write,
            shared::shared_picture,
            shared::shared_put_picture
        ])
        .on_page_load(|app, payload| {
            if payload.event() == tauri::webview::PageLoadEvent::Started {
                *app.state::<Desktop>().ready.lock().unwrap() = false;
            }
        })
        .setup(|app| {
            #[cfg(feature = "proof")]
            let background_proof = std::env::var_os("LUMEN_PROOF_BACKGROUND").is_some();
            #[cfg(not(feature = "proof"))]
            let background_proof = false;
            #[cfg(target_os = "macos")]
            if background_proof {
                app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            }
            let handle = app.handle();
            let args: Vec<_> = std::env::args().skip(1).collect();
            let background = background_proof || reader::background_arguments(&args);
            if let Ok(cwd) = std::env::current_dir() {
                reader::arguments(handle, &args, &cwd);
            }
            let config = &app.config().app.windows[0];
            let opener = handle.clone();
            let window =
                tauri::WebviewWindowBuilder::from_config(app, config)?.on_navigation(move |url| {
                    let local = (url.scheme() == "tauri" && url.host_str() == Some("localhost"))
                        || (["http", "https"].contains(&url.scheme())
                            && url.host_str() == Some("tauri.localhost"))
                        || (cfg!(debug_assertions)
                            && url.as_str().starts_with("http://127.0.0.1:5173/"));
                    if !local && ["http", "https"].contains(&url.scheme()) {
                        let _ = opener.opener().open_url(url.as_str(), None::<&str>);
                    }
                    local
                });
            #[cfg(all(feature = "proof", target_os = "macos"))]
            let window = window.data_store_identifier(proof::store_identifier());
            let window = if background { window.visible(false).focused(false) } else { window };
            window.build()?;
            let prefs = preferences(handle)
                .ok()
                .and_then(|p| fs::read(p).ok())
                .and_then(|b| serde_json::from_slice::<Info>(&b).ok())
                .unwrap_or_default();
            let available =
                prefs.global_capture && handle.global_shortcut().register(SHORTCUT).is_ok();
            *app.state::<Desktop>().info.lock().unwrap() = Info {
                global_capture: prefs.global_capture,
                shortcut_available: available,
            };
            use tauri::menu::{Menu, MenuItem, Submenu};
            let menu = Menu::default(app.handle())?;
            // Closing the window quits Lumen, so the usual key closes the tab and the window takes Shift too.
            let close_tab = MenuItem::with_id(app, "close-tab", "Close tab", true, Some("CmdOrCtrl+W"))?;
            let close_window = MenuItem::with_id(app, "close-window", "Close window", true, Some("CmdOrCtrl+Shift+W"))?;
            for part in menu.items()? {
                let Some(part) = part.as_submenu() else { continue };
                for item in part.items()? {
                    if item.as_predefined_menuitem().and_then(|i| i.text().ok()).is_some_and(|t| t.replace('&', "").starts_with("Close")) {
                        part.remove(&item)?;
                    }
                }
                if part.text()? == "File" {
                    part.prepend_items(&[&close_tab, &close_window])?;
                }
            }
            let capture_item = MenuItem::with_id(
                app,
                "capture",
                "Quick capture",
                true,
                Some("CmdOrCtrl+Shift+C"),
            )?;
            let open_item = MenuItem::with_id(
                app,
                "open",
                "Open document or photo…",
                true,
                Some("CmdOrCtrl+O"),
            )?;
            let file = Submenu::with_items(app, "Capture", true, &[&capture_item, &open_item])?;
            menu.append(&file)?;
            app.set_menu(menu)?;
            #[cfg(feature = "proof")]
            proof::setup(app)?;
            Ok(())
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "capture" => capture(app),
            "open" => open_document(app),
            "close-tab" => { let _ = app.emit("lumen:close-tab", ()); }
            "close-window" => { if let Some(w) = app.get_webview_window("main") { let _ = w.close(); } }
            _ => {}
        });
    builder
        .build(context)
        .expect("Could not start Lumen")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested {
                code: None, api, ..
            } = &event
            {
                api.prevent_exit();
                #[cfg(windows)]
                let shutting_down = shutdown::active(app);
                #[cfg(not(windows))]
                let shutting_down = false;
                if !shutting_down { let _ = app.emit("lumen:quit-request", ()); }
            }
            #[cfg(windows)]
            if let tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::Destroyed, .. } = &event {
                shutdown::window_destroyed(app, label);
            }
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            if let tauri::RunEvent::Opened { urls } = &event {
                show_main_window(app);
                for url in urls {
                    if let Ok(path) = url.to_file_path() {
                        if let Err(e) = accept_document(app, &path) {
                            let _ = app.emit("lumen:error", e);
                        }
                    }
                }
            }
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = &event {
                show_main_window(app);
            }
        });
}
