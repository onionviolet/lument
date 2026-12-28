// Asks the learner's own Claude Code, ChatGPT app or Gemini CLI one question and returns its text.
// The page names a helper and hands over two texts. It cannot name a program, a flag, a file or a folder.
// Each helper runs with its tools off, in a new empty folder, and signs in the way the learner set it up.
// Keys that would bill an API account instead of the learner's plan are left out.
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tauri::ipc::Channel;

const LONGEST: Duration = Duration::from_secs(150);
const MOST_IN: usize = 200_000;
const MOST_OUT: usize = 400_000;

#[derive(Clone, Copy, PartialEq, Eq, Debug, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Helper {
    Claude,
    Chatgpt,
    Gemini,
}
#[derive(serde::Serialize)]
pub struct Found {
    helper: Helper,
    found: bool,
}
struct Running {
    group: u32,
    stopped: Arc<AtomicBool>,
}
#[derive(Default)]
pub struct Helpers(Mutex<HashMap<String, Running>>);

fn home() -> Option<PathBuf> {
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from)
}
/// The usual places each helper is installed. A Mac app does not get the Terminal's search path.
fn places(helper: Helper, home: &Path) -> Vec<PathBuf> {
    let name = match helper {
        Helper::Claude => "claude",
        Helper::Chatgpt => "codex",
        Helper::Gemini => "gemini",
    };
    let mut all = Vec::new();
    if helper == Helper::Chatgpt {
        for apps in [PathBuf::from("/Applications"), home.join("Applications")] {
            all.push(apps.join("ChatGPT.app/Contents/Resources/codex-cli/bin/codex"));
        }
    }
    let file = if cfg!(windows) { format!("{name}.exe") } else { name.to_string() };
    for dir in [home.join(".local/bin"), home.join(".claude/local"), "/opt/homebrew/bin".into(), "/usr/local/bin".into(), home.join(".npm-global/bin")] {
        all.push(dir.join(&file));
    }
    all
}
fn program(helper: Helper) -> Option<PathBuf> {
    places(helper, &home()?).into_iter().find(|p| p.is_file())
}

fn arguments(helper: Helper, rules: &str, folder: &Path) -> Vec<String> {
    let words = |list: &[&str]| list.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    match helper {
        Helper::Claude => words(&[
            "-p", "--output-format", "stream-json", "--include-partial-messages", "--verbose",
            "--tools", "", "--strict-mcp-config", "--mcp-config", r#"{"mcpServers":{}}"#,
            "--setting-sources", "", "--no-session-persistence", "--disable-slash-commands",
            "--model", "sonnet", "--system-prompt", rules,
        ]),
        Helper::Chatgpt => {
            let mut all = words(&[
                "exec", "--json", "--ephemeral", "--ignore-user-config", "--ignore-rules", "--skip-git-repo-check",
                "-s", "read-only", "--web-search", "disabled", "--no-subagents", "--no-read-memories", "--effort", "low",
                "-c", r#"approval_policy="never""#, "-C",
            ]);
            all.push(folder.to_string_lossy().into_owned());
            for tool in ["shell_tool", "unified_exec", "apps", "plugins", "hooks", "browser_use", "browser_use_external",
                "browser_use_full_cdp_access", "computer_use", "image_generation", "multi_agent", "memories", "view_image",
                "unified_exec_tty", "goals"] {
                all.extend(words(&["--disable", tool]));
            }
            all.push("-".into());
            all
        }
        Helper::Gemini => {
            let mut all = words(&["--prompt", "Answer the request above.", "--output-format", "json", "--approval-mode", "plan", "--skip-trust", "--extensions", "none", "--admin-policy"]);
            all.push(no_tools(folder).to_string_lossy().into_owned());
            all
        }
    }
}
/// Gemini takes its rules about tools from a file. It stands beside the empty folder, and outranks rules the learner saved for other work.
const NO_TOOLS: &str = "[[rule]]\ntoolName = \"*\"\ndecision = \"deny\"\npriority = 999\n";
fn no_tools(folder: &Path) -> PathBuf {
    folder.with_extension("toml")
}
/// What is typed to the helper. Claude takes the rules apart from the text; the others get both in one.
fn typed(helper: Helper, rules: &str, words: &str) -> String {
    if helper == Helper::Claude { words.to_string() } else { format!("{rules}\n\nDo not use any tools. Everything you need is below.\n\n{words}") }
}
fn private(name: &str) -> bool {
    ["ANTHROPIC_", "CLAUDE", "OPENAI_", "CODEX_", "GEMINI_", "GOOGLE_"].iter().any(|start| name.starts_with(start))
}

/// The answer as it comes in, read from each helper's own line format.
#[derive(Default)]
struct Answer {
    soon: String,
    done: Option<String>,
    failed: Option<String>,
    raw: String,
}
impl Answer {
    /// Takes in one line. True when there is more to show.
    fn take(&mut self, helper: Helper, line: &str) -> bool {
        if helper == Helper::Gemini {
            self.raw.push_str(line);
            self.raw.push('\n');
            return false;
        }
        let Ok(v) = serde_json::from_str::<serde_json::Value>(line) else { return false };
        let kind = v["type"].as_str().unwrap_or_default();
        match (helper, kind) {
            (Helper::Claude, "stream_event") => {
                let Some(text) = v["event"]["delta"]["text"].as_str() else { return false };
                self.soon.push_str(text);
                return true;
            }
            (Helper::Claude, "result") => {
                let text = v["result"].as_str().unwrap_or_default().to_string();
                if v["is_error"].as_bool() == Some(true) || v["subtype"].as_str() != Some("success") { self.failed = Some(text) } else { self.done = Some(text) }
            }
            (Helper::Chatgpt, "item.completed") if v["item"]["type"] == "agent_message" => {
                self.soon = v["item"]["text"].as_str().unwrap_or_default().to_string();
                self.done = Some(self.soon.clone());
                return true;
            }
            (Helper::Chatgpt, "turn.failed") => self.failed = Some(v["error"]["message"].as_str().unwrap_or_default().to_string()),
            (Helper::Chatgpt, "error") => self.failed = Some(v["message"].as_str().unwrap_or_default().to_string()),
            _ => {}
        }
        false
    }
    fn finish(mut self, helper: Helper, ok: bool, said: &str) -> Result<String, String> {
        if helper == Helper::Gemini {
            let v = self.raw.find('{').and_then(|i| serde_json::from_str::<serde_json::Value>(self.raw[i..].trim()).ok());
            self.done = v.as_ref().and_then(|v| v["response"].as_str()).map(str::to_string);
            self.failed = v.as_ref().and_then(|v| v["error"]["message"].as_str()).map(str::to_string);
        }
        match self.done.filter(|text| !text.trim().is_empty()) {
            Some(text) if ok || self.failed.is_none() => Ok(text),
            _ => Err(reason(helper, self.failed.as_deref().filter(|s| !s.is_empty()).unwrap_or(said))),
        }
    }
}
/// Says what went wrong in words that lead somewhere. Signing in always happens in the helper itself.
fn reason(helper: Helper, said: &str) -> String {
    let low = said.to_lowercase();
    let signed_out = ["not logged in", "/login", "log in", "login", "sign in", "unauthorized", "401", "auth method", "authentication"].iter().any(|s| low.contains(s));
    if signed_out {
        return match helper {
            Helper::Claude => "Claude Code isn't signed in here. Open Terminal, run claude, and sign in there.",
            Helper::Chatgpt => "The ChatGPT app isn't signed in here. Open it and sign in there.",
            Helper::Gemini => "Gemini CLI isn't signed in here. Open Terminal, run gemini, and sign in there.",
        }
        .into();
    }
    if low.contains("usage limit") || low.contains("rate limit") || low.contains("quota") || low.contains("429") {
        return "Your plan's limit is used up for now. Try again later, or ask another helper.".into();
    }
    let short: String = said.trim().chars().take(300).collect();
    if short.is_empty() { "It stopped without an answer.".into() } else { format!("It stopped: {short}") }
}

#[cfg(unix)]
fn end(group: u32) {
    // The helper leads its own process group, so whatever it started ends with it.
    unsafe { libc::killpg(group as i32, libc::SIGKILL) };
}
#[cfg(not(unix))]
fn end(group: u32) {
    let _ = Command::new("taskkill").args(["/T", "/F", "/PID", &group.to_string()]).status();
}

#[tauri::command]
pub fn helpers_find() -> Vec<Found> {
    [Helper::Claude, Helper::Chatgpt, Helper::Gemini].map(|helper| Found { helper, found: program(helper).is_some() }).into()
}
#[tauri::command]
pub fn helper_stop(helpers: tauri::State<Helpers>, id: String) {
    if let Some(run) = helpers.0.lock().unwrap().get(&id) {
        run.stopped.store(true, Ordering::SeqCst);
        end(run.group);
    }
}
#[tauri::command]
pub async fn helper_ask(app: tauri::AppHandle, id: String, helper: Helper, rules: String, words: String, on_event: Channel<String>) -> Result<String, String> {
    if !crate::requests::valid_id(&id) || rules.len() + words.len() > MOST_IN {
        return Err("That is too much to send at once. Point at a smaller part.".into());
    }
    let program = program(helper).ok_or("This helper is no longer installed here.")?;
    tauri::async_runtime::spawn_blocking(move || {
        use tauri::Manager;
        let helpers = app.state::<Helpers>();
        let folder = std::env::temp_dir().join(format!("lumen-helper-{id}"));
        std::fs::create_dir(&folder).map_err(|e| e.to_string())?;
        if helper == Helper::Gemini { std::fs::write(no_tools(&folder), NO_TOOLS).map_err(|e| e.to_string())?; }
        let result = run(&program, helper, &rules, &words, &folder, &id, &helpers, |text| { let _ = on_event.send(text.to_string()); });
        helpers.0.lock().unwrap().remove(&id);
        let _ = std::fs::remove_dir_all(&folder);
        let _ = std::fs::remove_file(no_tools(&folder));
        result
    })
    .await
    .map_err(|e| e.to_string())?
}
#[allow(clippy::too_many_arguments)]
fn run(program: &Path, helper: Helper, rules: &str, words: &str, folder: &Path, id: &str, helpers: &Helpers, mut show: impl FnMut(&str)) -> Result<String, String> {
    let mut command = Command::new(program);
    command.args(arguments(helper, rules, folder)).current_dir(folder).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    for (name, _) in std::env::vars_os() {
        if private(&name.to_string_lossy()) { command.env_remove(&name); }
    }
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
        if let Some(home) = home() {
            command.env("PATH", format!("{}/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin", home.display()));
        }
    }
    let mut child = command.spawn().map_err(|e| format!("It could not be started: {e}"))?;
    let (group, stopped, late) = (child.id(), Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(false)));
    helpers.0.lock().unwrap().insert(id.to_string(), Running { group, stopped: stopped.clone() });
    let (mut stdin, stdout, mut stderr) = (child.stdin.take().unwrap(), child.stdout.take().unwrap(), child.stderr.take().unwrap());
    let input = typed(helper, rules, words);
    std::thread::spawn(move || { let _ = stdin.write_all(input.as_bytes()); });
    let complaints = std::thread::spawn(move || { let mut text = Vec::new(); let _ = stderr.by_ref().take(20_000).read_to_end(&mut text); let _ = std::io::copy(&mut stderr, &mut std::io::sink()); String::from_utf8_lossy(&text).into_owned() });
    let (finished, waiting) = std::sync::mpsc::channel::<()>();
    let too_late = late.clone();
    let clock = std::thread::spawn(move || if waiting.recv_timeout(LONGEST) == Err(std::sync::mpsc::RecvTimeoutError::Timeout) { too_late.store(true, Ordering::SeqCst); end(group); });
    let (mut answer, mut size) = (Answer::default(), 0);
    for line in BufReader::new(stdout).lines() {
        let Ok(line) = line else { break };
        size += line.len();
        if size > MOST_OUT * 10 || answer.soon.len() > MOST_OUT { end(group); break; }
        if answer.take(helper, &line) { show(&answer.soon); }
    }
    let ok = child.wait().map(|s| s.success()).unwrap_or(false);
    drop(finished);
    let _ = clock.join();
    if stopped.load(Ordering::SeqCst) { return Err("Stopped.".into()); }
    if late.load(Ordering::SeqCst) { return Err("It took longer than two and a half minutes, so it was stopped.".into()); }
    answer.finish(helper, ok, &complaints.join().unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn read(helper: Helper, lines: &[&str], ok: bool, said: &str) -> Result<String, String> {
        let mut a = Answer::default();
        for l in lines { a.take(helper, l); }
        a.finish(helper, ok, said)
    }
    #[test]
    fn reads_each_helpers_answer() {
        let claude = [r#"{"type":"system","subtype":"init"}"#, r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"He"}}}"#, r#"{"type":"result","subtype":"success","is_error":false,"result":"Hello"}"#];
        assert_eq!(read(Helper::Claude, &claude, true, ""), Ok("Hello".into()));
        let codex = [r#"{"type":"item.completed","item":{"type":"error","message":"Code Mode is unavailable"}}"#, r#"{"type":"item.completed","item":{"type":"agent_message","text":"Hi"}}"#, r#"{"type":"turn.completed"}"#];
        assert_eq!(read(Helper::Chatgpt, &codex, true, ""), Ok("Hi".into()));
        assert_eq!(read(Helper::Gemini, &["Loaded cached credentials.", "{", r#""response": "Hey""#, "}"], true, ""), Ok("Hey".into()));
    }
    #[test]
    fn says_where_to_sign_in() {
        let out = r#"{"type":"result","subtype":"success","is_error":true,"result":"Not logged in · Please run /login"}"#;
        assert!(read(Helper::Claude, &[out], false, "").unwrap_err().contains("run claude, and sign in there"));
        assert!(read(Helper::Gemini, &[], false, "Please set an Auth method").unwrap_err().contains("Gemini CLI isn't signed in"));
        assert_eq!(read(Helper::Chatgpt, &[], false, "").unwrap_err(), "It stopped without an answer.");
        assert!(read(Helper::Chatgpt, &[r#"{"type":"turn.failed","error":{"message":"You've hit your usage limit."}}"#], false, "").unwrap_err().contains("limit is used up"));
    }
    #[test]
    fn keeps_tools_off_and_keys_out() {
        let claude = arguments(Helper::Claude, "rules", Path::new("/tmp/x"));
        let tools = claude.iter().position(|a| a == "--tools").unwrap();
        assert_eq!(claude[tools + 1], "");
        assert!(arguments(Helper::Chatgpt, "", Path::new("/tmp/x")).windows(2).any(|w| w == ["--disable", "shell_tool"]));
        let gemini = arguments(Helper::Gemini, "", Path::new("/tmp/lumen-helper-x"));
        assert_eq!(gemini[gemini.len() - 2..], ["--admin-policy", "/tmp/lumen-helper-x.toml"]);
        assert!(NO_TOOLS.contains("toolName = \"*\"") && NO_TOOLS.contains("deny"));
        assert!(private("ANTHROPIC_API_KEY") && private("CLAUDECODE") && private("OPENAI_API_KEY") && !private("HOME") && !private("PATH"));
    }
    #[cfg(unix)]
    #[test]
    fn sends_the_text_by_stdin_and_can_be_stopped() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("lumen-agents-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let script = |name: &str, body: &str| { let p = dir.join(name); std::fs::write(&p, format!("#!/bin/sh\n{body}\n")).unwrap(); std::fs::set_permissions(&p, std::fs::Permissions::from_mode(0o755)).unwrap(); p };
        let echo = script("echo", r#"text=$(cat); printf '{"type":"result","subtype":"success","is_error":false,"result":"%s in %s with %s"}\n' "$text" "$(ls | wc -l | tr -d ' ')" "${ANTHROPIC_API_KEY:-no key}""#);
        let empty = dir.join("empty");
        std::fs::create_dir_all(&empty).unwrap();
        let helpers = Helpers::default();
        assert_eq!(run(&echo, Helper::Claude, "r", "words", &empty, "a", &helpers, |_| {}), Ok("words in 0 with no key".into()));
        let slow = script("slow", "sleep 60 & sleep 60");
        let began = std::time::Instant::now();
        std::thread::scope(|s| {
            let run = s.spawn(|| run(&slow, Helper::Claude, "r", "w", &empty, "b", &helpers, |_| {}));
            while !helpers.0.lock().unwrap().contains_key("b") { std::thread::sleep(Duration::from_millis(5)); }
            let guard = helpers.0.lock().unwrap();
            guard["b"].stopped.store(true, Ordering::SeqCst);
            end(guard["b"].group);
            drop(guard);
            assert_eq!(run.join().unwrap(), Err("Stopped.".into()));
        });
        assert!(began.elapsed() < Duration::from_secs(10));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
