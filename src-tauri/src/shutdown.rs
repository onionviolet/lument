// WebView2 closure is asynchronous at the browser-process level. Keep the STA
// message loop and environment alive until BrowserProcessExited confirms that
// the profile's processes/resources are released, then permit native app exit.
// https://learn.microsoft.com/microsoft-edge/webview2/reference/win32/icorewebview2environment5
use std::{
    cell::RefCell,
    collections::{HashMap, HashSet},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Mutex,
    },
    time::Duration,
};
use tauri::Manager;
use webview2_com::{
    BrowserProcessExitedEventHandler, Microsoft::Web::WebView2::Win32::ICoreWebView2Environment5,
};
use windows::core::Interface;
use windows::Win32::{
    Foundation::{CloseHandle, HANDLE, WAIT_OBJECT_0},
    System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE},
};

#[derive(Default)]
pub struct Shutdown {
    started: AtomicBool,
    finished: AtomicBool,
    failed: AtomicBool,
    disposing: AtomicBool,
    browsers: AtomicUsize,
    windows: Mutex<HashSet<String>>,
    browser_pids: Mutex<HashMap<String, u32>>,
    releases: Mutex<HashMap<String, String>>,
}
thread_local! {
    // COM owners stay on the UI thread. The event handler never captures its
    // environment, avoiding an environment -> handler -> environment cycle.
    static WATCHERS: RefCell<HashMap<String, (ICoreWebView2Environment5, i64)>> = RefCell::new(HashMap::new());
}

pub fn active(app: &tauri::AppHandle) -> bool {
    app.state::<Shutdown>().started.load(Ordering::SeqCst)
}

fn exit(app: &tauri::AppHandle, code: i32, timed_out: bool) {
    #[cfg(feature = "proof")]
    {
        use std::io::Write;
        let state = app.state::<Shutdown>();
        let record = serde_json::json!({
            "pid": std::process::id(),
            "exitCode": code,
            "pendingBrowsers": state.browsers.load(Ordering::SeqCst),
            "pendingWindows": state.windows.lock().unwrap().len(),
            "timedOut": timed_out,
        });
        let persisted = (|| -> Result<(), Box<dyn std::error::Error>> {
            let directory = crate::proof::directory()?;
            std::fs::write(
                directory.join(format!(
                    "shutdown-browser-state-{}.json",
                    std::process::id()
                )),
                serde_json::to_vec_pretty(
                    &serde_json::json!({"pid":std::process::id(), "browserPids":*state.browser_pids.lock().unwrap(),
                    "releaseSources":*state.releases.lock().unwrap(), "timedOut":timed_out}),
                )?,
            )?;
            let path = directory.join(format!("shutdown-{}.json", std::process::id()));
            let temp = path.with_extension("json.tmp");
            let mut file = std::fs::File::create(&temp)?;
            file.write_all(&serde_json::to_vec_pretty(&record)?)?;
            file.sync_all()?;
            drop(file);
            std::fs::rename(temp, path)?;
            Ok(())
        })();
        if let Err(error) = persisted {
            eprintln!("Could not persist proof shutdown telemetry: {error}");
        }
    }
    #[cfg(not(feature = "proof"))]
    let _ = timed_out;
    app.exit(code);
}

fn finish_if_ready(app: &tauri::AppHandle) {
    let state = app.state::<Shutdown>();
    let ready = state.disposing.load(Ordering::SeqCst)
        && state.browsers.load(Ordering::SeqCst) == 0
        && state.windows.lock().unwrap().is_empty();
    if ready && !state.finished.swap(true, Ordering::SeqCst) {
        exit(
            app,
            if state.failed.load(Ordering::SeqCst) {
                1
            } else {
                0
            },
            false,
        );
    }
}

pub fn window_destroyed(app: &tauri::AppHandle, label: &str) {
    if active(app) {
        app.state::<Shutdown>()
            .windows
            .lock()
            .unwrap()
            .remove(label);
        finish_if_ready(app);
    }
}

pub fn begin(app: &tauri::AppHandle) {
    let state = app.state::<Shutdown>();
    if state.started.swap(true, Ordering::SeqCst) {
        return;
    }
    crate::requests::close_admission(app);
    #[cfg(feature = "proof")]
    if hold_for_retry(app) {
        return;
    }
    dispose(app);
}

#[cfg(feature = "proof")]
fn hold_for_retry(app: &tauri::AppHandle) -> bool {
    let Ok(directory) = crate::proof::directory() else {
        return false;
    };
    if std::fs::remove_file(directory.join("hold-shutdown-for-retry")).is_err() {
        return false;
    }
    let release = directory.join("release-shutdown-for-retry");
    let _ = std::fs::remove_file(&release);
    let marker =
        serde_json::json!({"pid":std::process::id(),"admissionClosed":true,"waitLimitMs":15000});
    if let Err(error) = std::fs::write(
        directory.join("shutdown-admission-closed.json"),
        marker.to_string(),
    ) {
        eprintln!("Could not publish proof admission barrier: {error}");
        return false;
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        let started = std::time::Instant::now();
        while started.elapsed() < Duration::from_secs(15) && !release.exists() {
            std::thread::sleep(Duration::from_millis(25));
        }
        let _ = std::fs::remove_file(release);
        let target = handle.clone();
        if let Err(error) = handle.run_on_main_thread(move || dispose(&target)) {
            eprintln!("Could not resume proof shutdown: {error}");
        }
    });
    true
}

fn dispose(app: &tauri::AppHandle) {
    let state = app.state::<Shutdown>();
    let windows = app.webview_windows();
    *state.windows.lock().unwrap() = windows.keys().cloned().collect();
    state.browsers.store(windows.len(), Ordering::SeqCst);
    state.disposing.store(true, Ordering::SeqCst);
    // The proof-only admission hold does not consume the real teardown budget.
    let timeout_app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(30));
        let state = timeout_app.state::<Shutdown>();
        if !state.finished.swap(true, Ordering::SeqCst) {
            eprintln!("WebView2 shutdown timed out: {} browser releases and {} windows remain. Browser PIDs: {:?}. The profile was retained; no external process was terminated.",
                state.browsers.load(Ordering::SeqCst), state.windows.lock().unwrap().len(), state.browser_pids.lock().unwrap());
            exit(&timeout_app, 1, true);
        }
    });
    if windows.is_empty() {
        finish_if_ready(app);
        return;
    }

    for (label, window) in windows {
        let app = app.clone();
        let failure = app.clone();
        if let Err(error) = window.with_webview(move |platform| {
            let watching = (|| -> windows::core::Result<()> {
                let controller = platform.controller();
                let mut browser_pid = 0;
                unsafe {
                    controller
                        .CoreWebView2()?
                        .BrowserProcessId(&mut browser_pid)?;
                }
                app.state::<Shutdown>().browser_pids.lock().unwrap().insert(label.clone(), browser_pid);
                // Hold a synchronization handle BEFORE Close. Its signaled state
                // proves this exact process exited, even if the COM event is lost;
                // a recycled PID can never satisfy this handle.
                let environment: ICoreWebView2Environment5 = platform.environment().cast()?;
                let callback_app = app.clone();
                let callback_label = label.clone();
                let handler = BrowserProcessExitedEventHandler::create(Box::new(move |_, args| {
                    let Some(args) = args else {
                        return Ok(());
                    };
                    let mut exited_pid = 0;
                    unsafe {
                        args.BrowserProcessId(&mut exited_pid)?;
                    }
                    if exited_pid != browser_pid {
                        return Ok(());
                    }
                    browser_released(&callback_app, &callback_label, "COM-event");
                    Ok(())
                }));
                let mut token = 0;
                unsafe {
                    environment.add_BrowserProcessExited(&handler, &mut token)?;
                }
                WATCHERS.with(|watchers| {
                    watchers
                        .borrow_mut()
                        .insert(label.clone(), (environment, token));
                });
                match unsafe { OpenProcess(PROCESS_SYNCHRONIZE, false, browser_pid) } {
                    Ok(process) => {
                        let raw = process.0 as usize;
                        let process_app = app.clone(); let process_label = label.clone();
                        std::thread::spawn(move || {
                            let process = HANDLE(raw as *mut core::ffi::c_void);
                            let exited = unsafe { WaitForSingleObject(process, 30000) } == WAIT_OBJECT_0;
                            let _ = unsafe { CloseHandle(process) };
                            if exited {
                                let target = process_app.clone();
                                let _ = process_app.run_on_main_thread(move || browser_released(&target, &process_label, "process-handle"));
                            }
                        });
                    }
                    Err(error) => eprintln!("Could not observe exact WebView2 process {browser_pid}; relying on COM exit event: {error}"),
                }
                Ok(())
            })();
            if let Err(error) = watching {
                // No observer means no verified graceful exit. Still dispose
                // the owned window, but leave the bounded failure timer active.
                eprintln!("Could not observe WebView2 browser shutdown: {error}");
                app.state::<Shutdown>().failed.store(true, Ordering::SeqCst);
            }
            if let Err(error) = unsafe { platform.controller().Close() } {
                eprintln!("WebView2 controller close failed: {error}");
                app.state::<Shutdown>().failed.store(true, Ordering::SeqCst);
            }
            // Destroy bypasses the already-approved JS close gate. It queues
            // native destruction, releasing Wry's controller/webview COM owners
            // after this platform callback has returned.
            if let Some(window) = app.get_webview_window(&label) {
                if let Err(error) = window.destroy() {
                    eprintln!("Could not destroy closed WebView2 window: {error}");
                    app.state::<Shutdown>().failed.store(true, Ordering::SeqCst);
                }
            }
        }) {
            eprintln!("Could not dispatch WebView2 shutdown: {error}");
            failure
                .state::<Shutdown>()
                .failed
                .store(true, Ordering::SeqCst);
        }
    }
}

fn mark_release(state: &Shutdown, label: &str, source: &str) -> bool {
    let mut released = state.releases.lock().unwrap();
    if released.contains_key(label) {
        return false;
    }
    released.insert(label.into(), source.into());
    state.browsers.fetch_sub(1, Ordering::SeqCst);
    true
}

// Both observers converge on the STA. Environment/event-token ownership stays
// here, and native window destruction must also finish before app exit.
fn browser_released(app: &tauri::AppHandle, label: &str, source: &str) {
    let watcher = WATCHERS.with(|watchers| watchers.borrow_mut().remove(label));
    if let Some((environment, token)) = watcher {
        if let Err(error) = unsafe { environment.remove_BrowserProcessExited(token) } {
            eprintln!("Could not remove WebView2 shutdown observer: {error}");
            app.state::<Shutdown>().failed.store(true, Ordering::SeqCst);
        }
        drop(environment);
    }
    if mark_release(&app.state::<Shutdown>(), label, source) {
        finish_if_ready(app);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn event_and_process_handle_release_each_browser_exactly_once() {
        let state = Shutdown::default();
        state.browsers.store(2, Ordering::SeqCst);
        assert!(mark_release(&state, "first", "process-handle"));
        assert!(!mark_release(&state, "first", "COM-event"));
        assert_eq!(state.browsers.load(Ordering::SeqCst), 1);
        assert!(mark_release(&state, "second", "COM-event"));
        assert!(!mark_release(&state, "second", "process-handle"));
        assert_eq!(state.browsers.load(Ordering::SeqCst), 0);
    }
}
