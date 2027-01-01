// OmniGlass Desktop: tails the game's own Game.log and sends the new lines to the window.
// It only READS that one file. No game memory access, no input sending, no game-file edits,
// and its only network access is omniglass.org: public game data, your profile once linked, and the OmniGlass website window.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod walletocr;
mod bridge;
mod fieldnotes;
mod keybinds;
mod logscan;
mod p4k;
mod sink;
mod tailer;
mod onecopy;
mod winfocus;

use serde::Serialize;
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};
use tailer::Tailer;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::{NewWindowResponse, PageLoadEvent, WebviewBuilder},
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize, State, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const DEFAULT_LOG: &str = r"C:\Program Files\Roberts Space Industries\StarCitizen\LIVE\Game.log";
const POLL_MS: u64 = 500;
const CHUNK_LINES: usize = 4000; // lines per event sent to the window

struct Tail {
    path: Arc<Mutex<PathBuf>>,
    started: AtomicBool,
    rewind: Arc<AtomicBool>,
}

#[derive(Serialize, Clone)]
struct LogLines {
    lines: Vec<String>,
    reset: bool,
}

#[derive(Serialize, Clone)]
struct TailStatus {
    path: String,
    found: bool,
}

fn run_tail(app: AppHandle, path: Arc<Mutex<PathBuf>>, rewind: Arc<AtomicBool>) {
    let mut tailer = Tailer::new();
    let mut last_path: Option<PathBuf> = None;
    let mut last_found: Option<bool> = None;

    loop {
        thread::sleep(Duration::from_millis(POLL_MS));

        let want = match path.lock() {
            Ok(p) => p.clone(),
            Err(_) => continue,
        };
        if last_path.as_ref() != Some(&want) {
            last_path = Some(want.clone());
            last_found = None;
        }
        if rewind.swap(false, Ordering::SeqCst) {
            tailer.rewind();
            last_found = None;
        }

        let poll = tailer.poll(&want);

        if last_found != Some(poll.found) {
            last_found = Some(poll.found);
            let _ = app.emit(
                "tail-status",
                TailStatus {
                    path: want.display().to_string(),
                    found: poll.found,
                },
            );
        }

        let mut lines = poll.lines;
        if lines.is_empty() {
            if poll.reset {
                let _ = app.emit("log-lines", LogLines { lines, reset: true });
            }
            continue;
        }
        let mut first = true;
        while !lines.is_empty() {
            let n = lines.len().min(CHUNK_LINES);
            let chunk: Vec<String> = lines.drain(..n).collect();
            let _ = app.emit(
                "log-lines",
                LogLines {
                    lines: chunk,
                    reset: poll.reset && first,
                },
            );
            first = false;
        }
    }
}

/// Called by the window once its listeners exist. The first call starts the reader;
/// later calls (a window reload) make it send the whole log again.
#[tauri::command]
fn start_tail(app: AppHandle, tail: State<'_, Tail>) {
    if tail.started.swap(true, Ordering::SeqCst) {
        tail.rewind.store(true, Ordering::SeqCst);
        return;
    }
    let path = tail.path.clone();
    let rewind = tail.rewind.clone();
    thread::spawn(move || run_tail(app, path, rewind));
}

#[tauri::command]
fn set_log_path(tail: State<'_, Tail>, path: String) -> Result<(), String> {
    let p = PathBuf::from(path.trim());
    if p.file_name().is_none() {
        return Err("That is not a file path.".to_string());
    }
    let mut guard = tail.path.lock().map_err(|_| "Internal error.".to_string())?;
    *guard = p;
    Ok(())
}

#[tauri::command]
fn get_log_path(tail: State<'_, Tail>) -> String {
    tail.path
        .lock()
        .map(|p| p.display().to_string())
        .unwrap_or_default()
}

// ---- profile link: the app's only network access, and a small place to keep its settings ----
const API_BASE: &str = "https://omniglass.org/api/companion/";
const STORE_FILES: [&str; 12] = ["scmdb.json", "link.json", "queue.json", "factions.json", "reputation.json", "app-blueprints.json", "settings.json", "data-meta.json", "watch.json", "mining.json", "owned.json", "weapons.json"];
const DATA_URL: &str = "https://omniglass.org/api/companion/data";
const IMPORT_FILES: [&str; 3] = ["factions.json", "app-blueprints.json", "weapons.json"];
const MAX_STORE_BYTES: usize = 4_000_000;

#[derive(Serialize)]
struct HttpReply {
    status: u16,
    body: String,
}

/// POST JSON to our own website's companion API and return the status and body. The address is fixed to
/// omniglass.org/api/companion/, so the window cannot use this to reach anything else.
#[tauri::command]
async fn http_post(url: String, bearer: Option<String>, body: String) -> Result<HttpReply, String> {
    if !url.starts_with(API_BASE) || url.contains(char::is_whitespace) {
        return Err("Address not allowed.".to_string());
    }
    if let Some(b) = &bearer {
        let ok = b.starts_with("ogd_")
            && b.len() <= 100
            && b.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
        if !ok {
            return Err("Bad token.".to_string());
        }
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut req = ureq::post(&url)
            .timeout(Duration::from_secs(20))
            .set("Content-Type", "application/json");
        if let Some(b) = bearer {
            req = req.set("Authorization", &format!("Bearer {}", b));
        }
        match req.send_string(&body) {
            Ok(r) => {
                let status = r.status();
                Ok(HttpReply { status, body: r.into_string().unwrap_or_default() })
            }
            Err(ureq::Error::Status(code, r)) => Ok(HttpReply { status: code, body: r.into_string().unwrap_or_default() }),
            Err(e) => Err(e.to_string()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// GET one of the site's public game-data files (the manifest or one file, for one channel). The address is fixed to
/// omniglass.org/api/companion/data, so the window cannot use this to reach anything else. No sign-in or user data is sent.
#[tauri::command]
async fn http_get(url: String) -> Result<HttpReply, String> {
    let rest = url.strip_prefix(DATA_URL).unwrap_or("!");
    let ok = (rest.is_empty() || rest.starts_with('?'))
        && url.len() <= 200
        && url.chars().all(|c| c.is_ascii_alphanumeric() || ":/.?=&-_".contains(c));
    if !ok {
        return Err("Address not allowed.".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || match ureq::get(&url).timeout(Duration::from_secs(30)).call() {
        Ok(r) => {
            let status = r.status();
            Ok(HttpReply { status, body: r.into_string().unwrap_or_default() })
        }
        Err(ureq::Error::Status(code, r)) => Ok(HttpReply { status: code, body: r.into_string().unwrap_or_default() }),
        Err(e) => Err(e.to_string()),
    })
    .await
    .map_err(|e| e.to_string())?
}

fn store_path(app: &AppHandle, name: &str) -> Result<PathBuf, String> {
    if !STORE_FILES.contains(&name) {
        return Err("Unknown file.".to_string());
    }
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(name))
}

#[tauri::command]
fn read_store(app: AppHandle, name: String) -> Result<Option<String>, String> {
    let path = store_path(&app, &name)?;
    match std::fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn write_store(app: AppHandle, name: String, text: String) -> Result<(), String> {
    if text.len() > MAX_STORE_BYTES {
        return Err("Too large.".to_string());
    }
    let path = store_path(&app, &name)?;
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, text).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

/// True only in a dev build (npm run dev). The tools for working on the game data itself (importing the extractor's files, checking that
/// Data.p4k can be read) exist only there: the installed app gets its data from the website and never shows them.
const DEV_BUILD: bool = cfg!(debug_assertions);
/// The window asks once at start whether to show the dev-only tools.
#[tauri::command]
fn dev_build() -> bool { DEV_BUILD }
/// This build's version (from tauri.conf.json), for the name "OmniGlass OS [0.2.2]".
#[tauri::command]
fn app_version(app: AppHandle) -> String { app.package_info().version.to_string() }
/// The name shown in the title and the tray: "OmniGlass OS [0.2.2]", or "OmniGlass OS [0.2.2 dev]" for a dev build.
fn app_name(app: &AppHandle) -> String { format!("OmniGlass OS [{}{}]", app.package_info().version, if DEV_BUILD { " dev" } else { "" }) }

/// New versions come from the GitHub releases (Belpire-Carnival/omniglass-releases, latest.json). Every installer is signed with our updater
/// key and the app checks that signature against the public key in tauri.conf.json before it runs anything. Dev builds never update.
#[derive(Serialize)]
struct AppUpdate { current: String, latest: Option<String>, notes: Option<String> }
#[tauri::command]
async fn app_update_check(app: AppHandle, window: tauri::Webview) -> Result<AppUpdate, String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    if DEV_BUILD { return Err("The dev build does not update itself.".into()); }
    use tauri_plugin_updater::UpdaterExt;
    let found = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|_| "Could not reach GitHub to check for a new version. Try again later.".to_string())?;
    Ok(AppUpdate { current: app.package_info().version.to_string(), latest: found.as_ref().map(|u| u.version.clone()), notes: found.and_then(|u| u.body) })
}
/// Download the newest release, check its signature and install it over this version. On Windows the installer takes over and OmniGlass
/// closes; it starts again when the install is done. Progress goes to the main window as "app-update-progress" (0 to 100).
#[tauri::command]
async fn app_update_install(app: AppHandle, window: tauri::Webview) -> Result<(), String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    if DEV_BUILD { return Err("The dev build does not update itself.".into()); }
    use tauri_plugin_updater::UpdaterExt;
    let Some(update) = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|_| "Could not reach GitHub. Try again later.".to_string())? else {
        return Err("This is already the newest version.".into());
    };
    let a = app.clone();
    let mut got: u64 = 0;
    update.download_and_install(move |n, total| {
        got += n as u64;
        if let Some(t) = total { let _ = a.emit_to("main", "app-update-progress", (got.saturating_mul(100) / t.max(1)).min(100)); }
    }, || {}).await.map_err(|e| format!("The update could not be installed: {e}"))?;
    app.restart()
}

/// Copy one of the extractor's data files (factions.json, app-blueprints.json, weapons.json) from a folder the player names into the
/// app's own store. Only those three file names are ever read from that folder.
#[tauri::command]
fn import_data(app: AppHandle, dir: String, file: String) -> Result<(), String> {
    if !DEV_BUILD { return Err("Only in the dev build.".to_string()); }
    if !IMPORT_FILES.contains(&file.as_str()) {
        return Err("Unknown file.".to_string());
    }
    let src = PathBuf::from(dir.trim()).join(&file);
    let meta = std::fs::metadata(&src).map_err(|_| format!("{} was not found in that folder.", file))?;
    if meta.len() as usize > MAX_STORE_BYTES {
        return Err("That file is too large.".to_string());
    }
    let text = std::fs::read_to_string(&src).map_err(|e| e.to_string())?;
    write_store(app, file, text)
}

const OVERLAY_W: f64 = 380.0;
const OVERLAY_H: f64 = 460.0;

/// The end of the RSI Launcher's log (about 2 MB), so the app can see which install you launched and each channel's folder and version.
/// Reads one fixed file, nothing else. Only the app window may ask.
#[tauri::command]
fn read_launcher_log(window: tauri::Webview) -> Result<String, String> {
    use std::io::{Read, Seek, SeekFrom};
    if window.label() != "main" { return Err("not allowed".into()); }
    let base = std::env::var_os("APPDATA").ok_or("no APPDATA folder")?;
    let path = std::path::PathBuf::from(base).join("rsilauncher").join("logs").join("log.log");
    let mut f = std::fs::File::open(&path).map_err(|e| e.to_string())?;
    let len = f.metadata().map_err(|e| e.to_string())?.len();
    let want: u64 = 2_000_000;
    if len > want { f.seek(SeekFrom::Start(len - want)).map_err(|e| e.to_string())?; }
    let mut buf = Vec::new();
    f.take(want).read_to_end(&mut buf).map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

/// The optional scmdb live sync: a listener on 127.0.0.1 only, off until the user switches it on in the app window.
struct SinkState(Mutex<Option<Arc<AtomicBool>>>);

#[tauri::command]
fn scmdb_listen(app: AppHandle, window: tauri::Webview, state: State<'_, SinkState>, port: u16, token: String) -> Result<(), String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    if port < 1024 { return Err("Pick a port of 1024 or higher.".into()); }
    if !sink::token_ok(&token) { return Err("The sync token is not valid.".into()); }
    let mut guard = state.0.lock().map_err(|_| "Internal error.".to_string())?;
    if let Some(old) = guard.take() { old.store(true, Ordering::SeqCst); thread::sleep(Duration::from_millis(250)); }
    let listener = sink::bind(port).map_err(|e| format!("Could not listen on 127.0.0.1:{port} ({e}). Another program may be using that port."))?;
    let stop = Arc::new(AtomicBool::new(false));
    *guard = Some(stop.clone());
    let cb: Arc<dyn Fn(String) + Send + Sync> = Arc::new(move |body| { let _ = app.emit_to("main", "scmdb-event", body); });
    thread::spawn(move || sink::serve(listener, token, stop, cb));
    Ok(())
}

#[tauri::command]
fn scmdb_stop(window: tauri::Webview, state: State<'_, SinkState>) -> Result<(), String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    if let Some(old) = state.0.lock().map_err(|_| "Internal error.".to_string())?.take() { old.store(true, Ordering::SeqCst); }
    Ok(())
}

/// A profile code from the website: 8 letters or digits, optionally split 4-4 with a dash.
fn link_code_ok(code: &str) -> bool {
    let b = code.as_bytes();
    let alnum = |c: &u8| c.is_ascii_uppercase() || c.is_ascii_digit();
    (b.len() == 8 && b.iter().all(alnum)) || (b.len() == 9 && b[4] == b'-' && b[..4].iter().all(alnum) && b[5..].iter().all(alnum))
}

/// The local bridge (see bridge.rs). The running server's stop flag and its list of connected pages.
struct BridgeState(Mutex<Option<(Arc<AtomicBool>, Arc<bridge::Hub>)>>);

/// What a connected page may say. Only these five messages do anything; everything else gets an error back and nothing happens.
///   {"t":"hello"}                          -> who this is, and the current snapshot
///   {"t":"get"}                            -> the current snapshot
///   {"t":"watch","op":"add"|"remove","key":"<lowercase letters and digits>"}  -> asks the app window to pin or unpin that blueprint
///   {"t":"link","code":"ABCD-2345"}       -> a one-time profile code from the signed-in website, so one pairing links both
///   {"t":"supply","list":{...}}           -> Supply Run: the page's shopping list (still to buy, by shop), shown in the app and overlay
/// The app window checks the key against its own blueprint list before it changes anything.
fn bridge_reply(app: &AppHandle, text: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(text).ok()?;
    let snap = || -> serde_json::Value {
        let s = app.state::<Snapshot>().0.lock().map(|s| s.clone()).unwrap_or_default();
        serde_json::from_str(&s).unwrap_or(serde_json::Value::Null)
    };
    let out = match v.get("t")?.as_str()? {
        "hello" => serde_json::json!({ "t": "hello", "v": 1, "app": "omniglass-desktop", "version": env!("CARGO_PKG_VERSION"), "snapshot": snap() }),
        "get" => serde_json::json!({ "t": "snapshot", "data": snap() }),
        "watch" => {
            let op = v.get("op").and_then(|x| x.as_str()).unwrap_or("");
            let key = v.get("key").and_then(|x| x.as_str()).unwrap_or("");
            let key_ok = !key.is_empty() && key.len() <= 100 && key.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
            if (op != "add" && op != "remove") || !key_ok { return Some(serde_json::json!({ "t": "error", "error": "bad request" }).to_string()); }
            let _ = app.emit_to("main", "bridge-request", serde_json::json!({ "op": op, "key": key }).to_string());
            serde_json::json!({ "t": "ack", "ok": true })
        }
        "supply" => {
            // Supply Run: the page hands over its shopping list (still to buy, by shop). The app window cleans and shows it;
            // this side only checks that it is a JSON object of a sane size.
            let list = match v.get("list") { Some(l) if l.is_object() => l.clone(), _ => return Some(serde_json::json!({ "t": "error", "error": "bad request" }).to_string()) };
            if list.to_string().len() > 15_500 { return Some(serde_json::json!({ "t": "error", "error": "too large" }).to_string()); }
            let _ = app.emit_to("main", "bridge-request", serde_json::json!({ "op": "supply", "list": list }).to_string());
            serde_json::json!({ "t": "ack", "ok": true })
        }
        "link" => {
            // The signed-in website hands over a one-time profile code (the same code a person could type in this window).
            // The app window decides whether to use it; this side only checks its shape.
            let code = v.get("code").and_then(|x| x.as_str()).unwrap_or("");
            if !link_code_ok(code) { return Some(serde_json::json!({ "t": "error", "error": "bad request" }).to_string()); }
            let _ = app.emit_to("main", "bridge-request", serde_json::json!({ "op": "link", "code": code }).to_string());
            serde_json::json!({ "t": "ack", "ok": true })
        }
        _ => serde_json::json!({ "t": "error", "error": "unknown message" }),
    };
    Some(out.to_string())
}

/// Switch the local bridge on or off. Returns whether it is listening. Only the app window may ask.
#[tauri::command]
fn bridge_set(app: AppHandle, webview: tauri::Webview, state: State<'_, BridgeState>, on: bool, code: Option<String>, secret: Option<String>) -> Result<bool, String> {
    if webview.label() != "main" { return Err("not allowed".into()); }
    let mut guard = state.0.lock().map_err(|_| "Internal error.".to_string())?;
    if let Some((stop, _)) = guard.take() { stop.store(true, Ordering::SeqCst); thread::sleep(Duration::from_millis(300)); }
    if !on { return Ok(false); }
    let auth = Arc::new(bridge::Auth::new(code.as_deref().unwrap_or(""), secret.as_deref().unwrap_or(""))?);
    let listener = bridge::bind(bridge::PORT).map_err(|e| format!("Could not listen on 127.0.0.1:{} ({e}). Another program may be using that port.", bridge::PORT))?;
    let hub = Arc::new(bridge::Hub::default());
    let stop = Arc::new(AtomicBool::new(false));
    *guard = Some((stop.clone(), hub.clone()));
    let handler: bridge::Handler = { let app = app.clone(); Arc::new(move |t: &str| bridge_reply(&app, t)) };
    thread::spawn(move || bridge::serve(listener, hub, stop, handler, auth));
    Ok(true)
}

/// How many pages are connected to the bridge right now. Only the app window may ask.
#[tauri::command]
fn bridge_clients(webview: tauri::Webview, state: State<'_, BridgeState>) -> Result<usize, String> {
    if webview.label() != "main" { return Err("not allowed".into()); }
    Ok(state.0.lock().map_err(|_| "Internal error.".to_string())?.as_ref().map(|(_, h)| h.count()).unwrap_or(0))
}

/// Can this app read the game's own English text file from the player's install? Opens Data.p4k read-only, extracts one fixed
/// entry, checks its CRC and reports its size. Writes nothing. Only the app window may ask.
#[tauri::command]
async fn p4k_check(window: tauri::Webview, dir: String, channel: String) -> Result<p4k::Probe, String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    if !DEV_BUILD { return Err("Only in the dev build.".into()); }
    tauri::async_runtime::spawn_blocking(move || p4k::probe(&dir, &channel)).await.map_err(|e| e.to_string())?
}

/// Reads the archived game logs in the install's logbackups folder (read-only) and returns only their "Received Blueprint" lines,
/// so earlier sessions count towards the blueprints you own. `skip` lists files that were already read. Only the app window may ask.
#[tauri::command]
async fn scan_backups(window: tauri::Webview, dir: String, channel: String, skip: Vec<String>, full: Option<bool>) -> Result<Vec<logscan::BackupFile>, String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    let base = p4k::channel_dir(&dir, &channel)?;
    let full = full.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || logscan::scan_with(&base, &skip, full)).await.map_err(|e| e.to_string())?
}

/// Field Notes (opt-in): see fieldnotes.rs. All four commands are for the app window only and refuse to write while the game runs.
fn fn_base(dir: &str, channel: &str) -> Result<PathBuf, String> { p4k::channel_dir(dir, channel) }

#[tauri::command]
async fn fieldnotes_status(window: tauri::Webview, dir: String, channel: String) -> Result<serde_json::Value, String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    let base = fn_base(&dir, &channel)?;
    tauri::async_runtime::spawn_blocking(move || -> Result<serde_json::Value, String> { let s = fieldnotes::status(&base); Ok(serde_json::json!({ "running": fieldnotes::game_running(), "applied": s.applied, "hasGlobal": s.has_global, "hasCfg": s.has_cfg, "backups": s.backups, "languageOk": s.language_ok, "foreign": s.foreign })) }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn fieldnotes_preview(window: tauri::Webview, dir: String, channel: String, adds: Vec<(String, String)>) -> Result<fieldnotes::Merged, String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    tauri::async_runtime::spawn_blocking(move || -> Result<fieldnotes::Merged, String> { let (stock, _) = p4k::extract(&dir, &channel, p4k::ALLOWED[0])?; Ok(fieldnotes::merge_ini(&stock, &adds)?.1) }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn fieldnotes_apply(window: tauri::Webview, dir: String, channel: String, adds: Vec<(String, String)>) -> Result<fieldnotes::Merged, String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    let base = fn_base(&dir, &channel)?;
    tauri::async_runtime::spawn_blocking(move || -> Result<fieldnotes::Merged, String> {
        if fieldnotes::game_running() { return Err("Star Citizen is running. Close the game first, then apply.".to_string()); }
        if adds.is_empty() { return Err("There is nothing to apply yet.".to_string()); }
        let (stock, _) = p4k::extract(&dir, &channel, p4k::ALLOWED[0])?;
        let epoch = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        fieldnotes::apply(&base, &stock, &adds, epoch)
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn fieldnotes_rollback(window: tauri::Webview, dir: String, channel: String) -> Result<(), String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    let base = fn_base(&dir, &channel)?;
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        if fieldnotes::game_running() { return Err("Star Citizen is running. Close the game first, then roll back.".to_string()); }
        fieldnotes::rollback(&base)
    }).await.map_err(|e| e.to_string())?
}

/// System upkeep (opt-in buttons in Settings): see fieldnotes.rs. App window only; every write refuses while the game runs.
#[tauri::command]
async fn upkeep_status(window: tauri::Webview, dir: String, channel: String) -> Result<serde_json::Value, String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    let base = fn_base(&dir, &channel)?;
    tauri::async_runtime::spawn_blocking(move || -> Result<serde_json::Value, String> { let b = fieldnotes::borderless_status(&base); Ok(serde_json::json!({ "running": fieldnotes::game_running(), "borderlessApplied": b.applied, "borderlessOn": b.on, "hasCfg": b.has_cfg })) }).await.map_err(|e| e.to_string())?
}

/// Key binding vault: where this app keeps its copies of the player's key bindings (its own data folder, one folder per channel).
fn kb_vault(app: &AppHandle, channel: &str) -> Result<PathBuf, String> {
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?;
    Ok(d.join("keybind-vault").join(channel.to_ascii_uppercase()))
}
fn kb_now() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }

/// Lists the saved key binding backups and how many binding files the game has now. Reads only. Only the app window may ask.
#[tauri::command]
async fn keybinds_list(app: AppHandle, window: tauri::Webview, dir: String, channel: String) -> Result<keybinds::State, String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    let base = fn_base(&dir, &channel)?;
    let vault = kb_vault(&app, &channel)?;
    tauri::async_runtime::spawn_blocking(move || Ok(keybinds::state(&base, &vault))).await.map_err(|e| e.to_string())?
}

/// Copies the game's key binding files into a new backup in this app's own folder. Reads the game folder, writes only to the vault. Only the app window may ask.
#[tauri::command]
async fn keybinds_backup(app: AppHandle, window: tauri::Webview, dir: String, channel: String) -> Result<keybinds::Backup, String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    let base = fn_base(&dir, &channel)?;
    let vault = kb_vault(&app, &channel)?;
    tauri::async_runtime::spawn_blocking(move || keybinds::backup(&base, &vault, kb_now())).await.map_err(|e| e.to_string())?
}

/// Puts one backup back into the game folder (after saving what is there now as a new backup). Never while the game runs. Only the app window may ask.
#[tauri::command]
async fn keybinds_restore(app: AppHandle, window: tauri::Webview, dir: String, channel: String, name: String) -> Result<(usize, Option<String>), String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    let base = fn_base(&dir, &channel)?;
    let vault = kb_vault(&app, &channel)?;
    tauri::async_runtime::spawn_blocking(move || {
        if fieldnotes::game_running() { return Err("Star Citizen is running. Close the game first.".to_string()); }
        keybinds::restore(&base, &vault, &name, kb_now())
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn upkeep_borderless(window: tauri::Webview, dir: String, channel: String, on: bool) -> Result<bool, String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    let base = fn_base(&dir, &channel)?;
    tauri::async_runtime::spawn_blocking(move || -> Result<bool, String> {
        if fieldnotes::game_running() { return Err("Star Citizen is running. Close the game first.".to_string()); }
        if on {
            let epoch = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
            fieldnotes::borderless_apply(&base, epoch)
        } else { fieldnotes::borderless_restore(&base).map(|_| true) }
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn upkeep_shaders(window: tauri::Webview) -> Result<Vec<fieldnotes::ShaderDir>, String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    let root = fieldnotes::shader_root().ok_or("Could not find the Star Citizen shader folder on this PC.")?;
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<fieldnotes::ShaderDir>, String> { Ok(fieldnotes::shader_dirs(&root)) }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn upkeep_shader_clear(window: tauri::Webview, name: String) -> Result<fieldnotes::ShaderCleared, String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    let root = fieldnotes::shader_root().ok_or("Could not find the Star Citizen shader folder on this PC.")?;
    tauri::async_runtime::spawn_blocking(move || -> Result<fieldnotes::ShaderCleared, String> {
        if fieldnotes::game_running() { return Err("Star Citizen is running. Close the game first.".to_string()); }
        fieldnotes::shader_clear(&root, &name)
    }).await.map_err(|e| e.to_string())?
}

/// Search mode for the overlay. While it is on, the overlay takes the mouse and keyboard so you can type; when it is off the window is
/// click-through again and the keyboard goes straight back to the window that had it (the game), unless `restore` is false because the player clicked another program on purpose. Only the overlay may call this.
#[tauri::command]
async fn overlay_input(app: AppHandle, window: tauri::WebviewWindow, on: bool, restore: Option<bool>) -> Result<(), String> {
    if window.label() != "overlay" { return Err("not allowed".into()); }
    let w = app.get_webview_window("overlay").ok_or("no overlay window")?;
    if on { winfocus::overlay_takes_keys(true); } // the no-activate style comes off while the search box needs the keyboard
    w.set_ignore_cursor_events(!on).map_err(|e| e.to_string())?;
    if on {
        // a plain set_focus often fails while the game has the keyboard on the same monitor, so take it the way Windows allows
        winfocus::focus_overlay();
        let _ = w.set_focus();
    } else {
        winfocus::overlay_takes_keys(false);
        let back = if restore.unwrap_or(true) { winfocus::restore_foreground() } else { winfocus::forget_foreground(); true };
        if !back { // nothing to give the keyboard back to: hide and show again without activation, as before
            w.hide().map_err(|e| e.to_string())?;
            std::thread::sleep(std::time::Duration::from_millis(60));
            w.show().map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// After a hotkey changes the cards: put the overlay back on top and tell Windows to draw it again, without taking the keyboard
/// from the game. Only the overlay may call this.
#[tauri::command]
async fn overlay_nudge(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "overlay" { return Err("not allowed".into()); }
    winfocus::nudge_overlay();
    Ok(())
}

/// Make sure the overlay ignores the mouse again (turned off and on so the system really applies it). Only the overlay may call this.
#[tauri::command]
async fn overlay_through(app: AppHandle, window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "overlay" { return Err("not allowed".into()); }
    let o = app.get_webview_window("overlay").ok_or("no overlay window")?;
    o.set_ignore_cursor_events(false).map_err(|e| e.to_string())?;
    o.set_ignore_cursor_events(true).map_err(|e| e.to_string())
}

/// Where the primary monitor is (top left corner, size, display scale; all in physical pixels), so the overlay can lay its cards out as fractions of the screen. Only the overlay may call this.
#[derive(Serialize)]
struct OverlayFrame { x: i32, y: i32, w: u32, h: u32, scale: f64 }

#[tauri::command]
async fn overlay_frame(app: AppHandle, window: tauri::WebviewWindow) -> Result<OverlayFrame, String> {
    if window.label() != "overlay" { return Err("not allowed".into()); }
    let w = app.get_webview_window("overlay").ok_or("no overlay window")?;
    let m = w.primary_monitor().map_err(|e| e.to_string())?.ok_or("no monitor")?;
    Ok(OverlayFrame { x: m.position().x, y: m.position().y, w: m.size().width, h: m.size().height, scale: m.scale_factor() })
}

/// Move and size the overlay window (physical pixels): it hugs the cards, or covers the screen while the player moves them. Only the overlay may call this.
#[tauri::command]
async fn overlay_place(app: AppHandle, window: tauri::WebviewWindow, x: i32, y: i32, w: u32, h: u32) -> Result<(), String> {
    if window.label() != "overlay" { return Err("not allowed".into()); }
    let o = app.get_webview_window("overlay").ok_or("no overlay window")?;
    o.set_size(PhysicalSize::new(w.clamp(40, 16384), h.clamp(40, 16384))).map_err(|e| e.to_string())?;
    o.set_position(PhysicalPosition::new(x, y)).map_err(|e| e.to_string())
}

/// The in-game overlay: a transparent, always-on-top window that ignores the mouse, so clicks and keys still reach the game.
/// It is only a window of its own (no hooks into the game), and it sits top-right on the main monitor.
/// WebView2 settings for every window (they must all match, or WebView2 refuses to start the second window).
/// With one monitor, Star Citizen covers the whole screen and OmniGlass sits in the tray: Edge then counts our windows as hidden or
/// covered and pauses their drawing and timers, so the overlay heard the hotkey but never showed the change. These switches keep the
/// overlay drawing and the main window working while the game is in front. The first three are WebView2's usual defaults, kept.
/// The same text is in tauri.conf.json (additionalBrowserArgs) for the main window.
pub const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling";

fn make_overlay(app: &tauri::App) -> tauri::Result<()> {
    let w = WebviewWindowBuilder::new(app, "overlay", WebviewUrl::App("overlay.html".into()))
        .title("OmniGlass Overlay")
        .inner_size(OVERLAY_W, OVERLAY_H)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .additional_browser_args(BROWSER_ARGS)
        .build()?;
    w.set_ignore_cursor_events(true)?;
    #[cfg(windows)]
    if let Ok(h) = w.hwnd() { winfocus::init_overlay(h.0 as isize); } // tool-window + no-activate styles, and stay above the game when it gains focus
    if let Some(m) = w.primary_monitor()? {
        let sf = m.scale_factor();
        let x = m.position().x + m.size().width as i32 - ((OVERLAY_W + 24.0) * sf) as i32;
        let y = m.position().y + (80.0 * sf) as i32;
        w.set_position(PhysicalPosition::new(x, y))?;
    }
    Ok(())
}

// ---- the website window: the real OmniGlass pages, with your local data handed over read-only ----
const SITE_URL: &str = "https://omniglass.org/";
const SITE_ORIGIN: &str = "https://omniglass.org";
const MAX_SNAPSHOT: usize = 400_000;

/// The latest read-only snapshot of local data (JSON text), kept so a freshly loaded page gets it straight away.
struct Snapshot(Mutex<String>);

fn is_site(url: &Url) -> bool {
    url.scheme() == "https" && url.host_str() == Some("omniglass.org")
}

/// Pages the site window may open: our own site, and Discord for the sign-in step. Anything else opens in the normal browser.
fn nav_allowed(url: &Url) -> bool {
    is_site(url)
        || (url.scheme() == "https"
            && matches!(url.host_str(), Some(h) if h == "discord.com" || h.ends_with(".discord.com")))
}

/// A link the site marks with ?browser=1 (the Wardrobe designer, which is website-only) opens in the normal browser, not in this window.
fn wants_browser(url: &Url) -> bool {
    is_site(url) && url.query_pairs().any(|(k, v)| k == "browser" && v == "1")
}

/// Only web and e-mail links are handed to Windows. Anything else (file:, javascript:, custom app schemes) is dropped, so a page
/// cannot start a program on this PC through a link.
fn opens_outside(scheme: &str) -> bool {
    matches!(scheme, "https" | "http" | "mailto")
}

/// Opens the link in the player's default browser (or mail program for mailto:).
fn open_in_browser(url: &Url) {
    if !opens_outside(url.scheme()) {
        return;
    }
    #[cfg(windows)]
    {
        let _ = std::process::Command::new("rundll32")
            .args(["url.dll,FileProtocolHandler", url.as_str()])
            .spawn();
    }
}

/// Script that publishes the snapshot to the page, and only when the page is really our site. It sets window.__OMNIGLASS__ and
/// fires an "omniglass-local" event; the page only ever reads it. The page gets no way to call back into this app.
fn snapshot_script(json: &str) -> String {
    format!(
        "if (location.origin === '{}') {{ window.__OMNIGLASS__ = {}; window.dispatchEvent(new Event('omniglass-local')); }}",
        SITE_ORIGIN, json
    )
}

/// The main window hands over a new snapshot of local data. It must be a small JSON object.
#[tauri::command]
fn set_snapshot(app: AppHandle, state: State<'_, Snapshot>, text: String) -> Result<(), String> {
    if text.len() > MAX_SNAPSHOT {
        return Err("Too large.".to_string());
    }
    let v: serde_json::Value = serde_json::from_str(&text).map_err(|_| "Not valid JSON.".to_string())?;
    if !v.is_object() {
        return Err("Not an object.".to_string());
    }
    let json = v.to_string();
    *state.0.lock().map_err(|_| "Internal error.".to_string())? = json.clone();
    if let Some(b) = app.try_state::<BridgeState>() {
        if let Ok(g) = b.0.lock() { if let Some((_, hub)) = g.as_ref() { hub.broadcast(&format!("{{\"t\":\"snapshot\",\"data\":{json}}}")); } }
    }
    for label in ["site", EMBED_LABEL] {
        if let Some(w) = app.get_webview(label) {
            let _ = w.eval(&snapshot_script(&json));
        }
    }
    Ok(())
}

fn show_site(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("site") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        return;
    }
    let url: Url = match SITE_URL.parse() {
        Ok(u) => u,
        Err(_) => return,
    };
    // No capability is granted to this window, so the page cannot call any of this app's commands.
    let built = WebviewWindowBuilder::new(app, "site", WebviewUrl::External(url))
        .additional_browser_args(BROWSER_ARGS)
        .title("OmniGlass")
        .inner_size(1280.0, 860.0)
        .min_inner_size(900.0, 600.0)
        // Tells the page, before its own scripts run, that it is inside the app, so it can show the local-data card and replace the
        // website-only Wardrobe. The real snapshot replaces this marker later. Only our own site gets it.
        .initialization_script(
            "if (location.origin === 'https://omniglass.org') { window.__OMNIGLASS__ = { v: 1, app: 'omniglass-desktop', pending: true }; }",
        )
        .on_navigation(embed_nav)
        .on_new_window(new_window)
        .on_page_load(|w, payload| {
            if payload.event() == PageLoadEvent::Finished && is_site(payload.url()) {
                let json = w
                    .app_handle()
                    .state::<Snapshot>()
                    .0
                    .lock()
                    .map(|s| s.clone())
                    .unwrap_or_default();
                if !json.is_empty() {
                    let _ = w.eval(&snapshot_script(&json));
                }
            }
        })
        .build();
    if let Err(e) = built {
        eprintln!("could not open the website window: {e}");
    }
}

/// The web companion inside the app window (OmniOps web). It is a child view under the header. It gets no capability, so the page cannot
/// call any of this app's commands; it only receives the same read-only snapshot as the separate website window, and the flag below
/// tells the page to hide its own download banner and side rail.
const EMBED_LABEL: &str = "site-embed";
/// Whether the embedded companion is the view showing, so the app window can hand it the keyboard when it is focused again.
static EMBED_SHOWN: AtomicBool = AtomicBool::new(false);
static EMBED_FOCUS_AT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Hand the embedded page the keyboard, at most once a second. Focus changes can come back as window focus events on some
/// PCs; without this limit two hand-offs could chase each other (1.1.0 flicker, keyboard and close button lost).
fn embed_focus_ok() -> bool {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    let last = EMBED_FOCUS_AT.load(Ordering::SeqCst);
    if now.saturating_sub(last) < 1000 { return false; }
    EMBED_FOCUS_AT.store(now, Ordering::SeqCst);
    true
}
const EMBED_URL: &str = "https://omniglass.org/?embed=desktop";

fn embed_nav(url: &Url) -> bool {
    if wants_browser(url) {
        open_in_browser(url);
        false
    } else if nav_allowed(url) {
        true
    } else {
        open_in_browser(url);
        false
    }
}

/// Links that ask for a new tab or window (target="_blank", window.open) never reach on_navigation, and WebView2 opens nothing
/// for them inside the app, so they did nothing when clicked. Every one goes to the player's default browser instead.
fn new_window(url: Url, _features: tauri::webview::NewWindowFeatures) -> NewWindowResponse<tauri::Wry> {
    open_in_browser(&url);
    NewWindowResponse::Deny
}

fn embed_builder(url: Url) -> WebviewBuilder<tauri::Wry> {
    // Same browser arguments as the app window (tauri.conf.json), the overlay and the website window. WebView2 refuses to create a view
    // whose arguments differ from the others sharing its data folder, and that failure can hang the app window (1.4.1 added the arguments
    // to the other windows but not to this view).
    WebviewBuilder::new(EMBED_LABEL, WebviewUrl::External(url))
        .additional_browser_args(BROWSER_ARGS)
        .initialization_script(
            "if (location.origin === 'https://omniglass.org') { window.__OMNIGLASS__ = { v: 1, app: 'omniglass-desktop', pending: true }; window.__OMNIGLASS_OS__ = { v: 1, embed: 'desktop' }; }",
        )
        .on_navigation(embed_nav)
        .on_new_window(new_window)
        .on_page_load(|w, payload| {
            if payload.event() == PageLoadEvent::Finished && is_site(payload.url()) {
                let json = w.app_handle().state::<Snapshot>().0.lock().map(|s| s.clone()).unwrap_or_default();
                if !json.is_empty() {
                    let _ = w.eval(&snapshot_script(&json));
                }
                // A (re)load, such as coming back from Discord sign-in, can leave the keyboard with the app window's own view:
                // the page then shows but takes no typing and its dropdowns do not open. Hand it the keyboard again.
                if EMBED_SHOWN.load(Ordering::SeqCst) && embed_focus_ok() { let _ = w.set_focus(); }
            }
        })
}

/// The view pills: "web" shows the embedded companion in the rectangle below the header (logical pixels), anything else hides it.
/// The view is kept alive while hidden, so switching back does not reload the page. Only the app window may ask.
#[tauri::command]
async fn os_view(app: AppHandle, webview: tauri::Webview, mode: String, x: f64, y: f64, w: f64, h: f64) -> Result<(), String> {
    if webview.label() != "main" { return Err("not allowed".into()); }
    let existing = app.get_webview(EMBED_LABEL);
    if mode != "web" {
        EMBED_SHOWN.store(false, Ordering::SeqCst);
        if let Some(v) = existing { v.hide().map_err(|e| e.to_string())?; }
        return Ok(());
    }
    let (w, h) = (w.max(1.0), h.max(1.0));
    // Whatever goes wrong below, a view that could not be placed must not stay over the app window and take its clicks.
    let drop_view = |app: &AppHandle| {
        EMBED_SHOWN.store(false, Ordering::SeqCst);
        if let Some(v) = app.get_webview(EMBED_LABEL) { let _ = v.hide(); let _ = v.close(); }
    };
    if let Some(v) = existing {
        let placed = v.set_position(LogicalPosition::new(x, y)).and_then(|_| v.set_size(LogicalSize::new(w, h))).and_then(|_| v.show());
        if let Err(e) = placed { drop_view(&app); return Err(e.to_string()); }
        EMBED_SHOWN.store(true, Ordering::SeqCst);
        // Hand the keyboard to the embedded page. Without this the app window's own view can keep focus on some PCs: clicks still
        // work, but search boxes take no typing and dropdowns do not open.
        if embed_focus_ok() { let _ = v.set_focus(); }
        return Ok(());
    }
    let url: Url = EMBED_URL.parse().map_err(|_| "bad address".to_string())?;
    let host = app.get_window("main").ok_or("no app window")?;
    let v = match host.add_child(embed_builder(url), LogicalPosition::new(x, y), LogicalSize::new(w, h)) {
        Ok(v) => v,
        Err(e) => { drop_view(&app); return Err(e.to_string()); }
    };
    EMBED_SHOWN.store(true, Ordering::SeqCst);
    if embed_focus_ok() { let _ = v.set_focus(); }
    Ok(())
}

/// The app window says the pointer has moved onto the embedded companion: give that page the keyboard, so its search boxes and
/// dropdowns work even when a click alone does not move focus between the two views (seen on some PCs). Only the app window may ask.
#[tauri::command]
fn os_embed_focus(app: AppHandle, webview: tauri::Webview) -> Result<(), String> {
    if webview.label() != "main" { return Err("not allowed".into()); }
    if EMBED_SHOWN.load(Ordering::SeqCst) && embed_focus_ok() { if let Some(v) = app.get_webview(EMBED_LABEL) { let _ = v.set_focus(); } }
    Ok(())
}

/// Wallet screen reader: the newest Star Citizen screenshots in `dir` (a "screenshots" folder) taken after `since` (ms), at most
/// five, each with the balance read from its mobiGlas wallet strip (or null). Only the number is returned. Only the app window may ask.
#[tauri::command]
async fn wallet_scan(webview: tauri::Webview, dir: String, since: u64) -> Result<Vec<serde_json::Value>, String> {
    if webview.label() != "main" { return Err("not allowed".into()); }
    let root = std::path::PathBuf::from(&dir);
    if !root.file_name().and_then(|n| n.to_str()).map_or(false, |n| n.eq_ignore_ascii_case("screenshots")) { return Err("not a screenshots folder".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let mut shots: Vec<(u64, std::path::PathBuf)> = Vec::new();
        let rd = match std::fs::read_dir(&root) { Ok(r) => r, Err(_) => return Ok::<Vec<serde_json::Value>, String>(Vec::new()) }; // no screenshots yet
        for ent in rd.flatten() {
            let p = ent.path();
            if !walletocr::is_screenshot(&p) { continue; }
            let at = ent.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0);
            if at > since { shots.push((at, p)); }
        }
        shots.sort_by_key(|s| s.0);
        Ok(shots.into_iter().take(5).map(|(at, p)| {
            let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
            // The mobiGlas sits at different sizes on screen (head position, FOV), so the panel is read even when the wallet
            // is not found; the app's parsers only use it when it shows a known screen (Contracts, Reputation).
            let lines = walletocr::read_panel(&p).unwrap_or_default();
            match walletocr::read_wallet(&p) {
                Ok(v) => serde_json::json!({ "name": name, "at": at, "auec": v, "lines": lines }),
                Err(e) => serde_json::json!({ "name": name, "at": at, "auec": null, "lines": lines, "error": e }),
            }
        }).collect::<Vec<serde_json::Value>>())
    }).await.map_err(|e| e.to_string())?
}

/// The app window's buttons: open the web companion here (with your local data) or in the normal browser. Only the app window may ask.
#[tauri::command]
async fn open_site(app: AppHandle, window: tauri::Webview) -> Result<(), String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    show_site(&app);
    Ok(())
}

#[tauri::command]
fn open_site_browser(window: tauri::Webview) -> Result<(), String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    let u: Url = SITE_URL.parse().map_err(|_| "bad address".to_string())?;
    open_in_browser(&u);
    Ok(())
}

/// A link in the app window itself (Privacy, Terms and the like): the app window's page cannot open a browser tab on its own, so it asks
/// here. Only the app window may ask, and only web and e-mail links are opened.
#[tauri::command]
fn open_link(window: tauri::Webview, url: String) -> Result<(), String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    let u: Url = url.parse().map_err(|_| "bad address".to_string())?;
    if !opens_outside(u.scheme()) { return Err("not a web link".into()); }
    open_in_browser(&u);
    Ok(())
}

/// One place that acts on an OmniGlass key, whichever way it arrived (`via`: "hotkey" or "game"). A press can arrive both ways inside the
/// game, so a second arrival of the same key within 300 ms is ignored.
fn run_hotkey(app: &AppHandle, vk: u32, via: &str) {
    if via == "wake" { show_main(app); return; } // a second copy of OmniGlass was started: show this one instead
    static LAST: std::sync::OnceLock<Mutex<std::collections::HashMap<u32, std::time::Instant>>> = std::sync::OnceLock::new();
    if let Ok(mut m) = LAST.get_or_init(|| Mutex::new(std::collections::HashMap::new())).lock() {
        let now = std::time::Instant::now();
        if m.get(&vk).map_or(false, |t| now.duration_since(*t) < std::time::Duration::from_millis(300)) { return; }
        m.insert(vk, now);
    }
    let key = match vk { winfocus::VK_F3 => "F3", winfocus::VK_F5 => "F5", winfocus::VK_F6 => "F6", winfocus::VK_F7 => "F7", winfocus::VK_F8 => "F8", _ => "?" };
    let _ = app.emit_to("main", "hotkey-seen", format!("{key} ({via})")); // for the Settings line: proves the key reached us, and how
    if vk == winfocus::VK_F3 || vk == winfocus::VK_F5 { toggle_main(app); return; } // F3 / F5: the OmniGlass window
    winfocus::remember_foreground(); // the window that has the keyboard now, so closing the search can give it back
    let name = if vk == winfocus::VK_F8 { "overlay-search" } else if vk == winfocus::VK_F7 { "overlay-edit" } else if vk == winfocus::VK_F6 { "overlay-hud" } else { "overlay-toggle" };
    let _ = app.emit_to("overlay", name, ());
}

/// F3 / F5: show the OmniGlass window over whatever has the keyboard; pressed again while it has the keyboard, hide it and hand the
/// keyboard back (to the game).
fn toggle_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        if w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) {
            let _ = w.hide();
            winfocus::restore_foreground();
            return;
        }
    }
    winfocus::remember_foreground();
    show_main(app);
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        #[cfg(windows)]
        if let Ok(h) = w.hwnd() { winfocus::bring_to_front(h.0 as isize); } // a game keeps the focus unless we take it the way Windows allows
        // over a game: stay on top while it has the keyboard, so the game cannot cover it; clicking away drops this (see on_window_event).
        // This comes after bring_to_front, which ends by dropping topmost: set before it (as it was), one monitor let the game cover us.
        let _ = w.set_always_on_top(true);
        let _ = w.set_focus();
    }
}

/// Overlay hotkey modifiers. A dev build (npm run dev) adds Alt so it can run beside the installed app, which owns Ctrl+Shift+O and Ctrl+Shift+F.
#[allow(dead_code)]
fn hotkey_mods() -> Modifiers {
    if cfg!(debug_assertions) { Modifiers::CONTROL | Modifiers::SHIFT | Modifiers::ALT } else { Modifiers::CONTROL | Modifiers::SHIFT }
}

/// The modifier sets the overlay hotkeys are registered with. A release registers two (Ctrl+Shift and Ctrl+Alt), so if another program such as
/// graphics-card software or a recorder owns Ctrl+Shift+O, Ctrl+Alt+O still works. A dev build uses only Ctrl+Shift+Alt, to run beside the installed app.
#[allow(dead_code)]
fn hotkey_sets() -> Vec<Modifiers> {
    if cfg!(debug_assertions) { vec![hotkey_mods()] } else { vec![hotkey_mods(), Modifiers::CONTROL | Modifiers::ALT] }
}
/// Every hotkey we register is ours, so the key alone says which one was pressed.
#[allow(dead_code)]
fn is_key(s: &Shortcut, c: Code) -> bool { s.key == c }
#[allow(dead_code)]
fn mods_label(m: Modifiers) -> String {
    let mut v: Vec<&str> = Vec::new();
    if m.contains(Modifiers::CONTROL) { v.push("Ctrl"); }
    if m.contains(Modifiers::SHIFT) { v.push("Shift"); }
    if m.contains(Modifiers::ALT) { v.push("Alt"); }
    v.join("+")
}
/// What happened when each overlay hotkey was registered, for the Settings line.
struct HotkeyStatus(Mutex<Vec<String>>);
#[tauri::command]
fn hotkey_status(window: tauri::Webview, state: State<'_, HotkeyStatus>) -> Result<Vec<String>, String> {
    if window.label() != "main" { return Err("not allowed".into()); }
    Ok(state.0.lock().map_err(|e| e.to_string())?.clone())
}

fn main() {
    // one OmniGlass at a time (installed or dev): a second copy shows the running one's window and quits, so two never fight over the keys
    if onecopy::another_copy_running() { eprintln!("OmniGlass OS is already running: showing that copy instead of starting a second one."); return; }
    let initial = std::env::var("OMNIGLASS_LOG").unwrap_or_else(|_| DEFAULT_LOG.to_string());

    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        let vk = match shortcut.key { Code::F3 => winfocus::VK_F3, Code::F5 => winfocus::VK_F5, Code::F6 => winfocus::VK_F6, Code::F7 => winfocus::VK_F7, Code::F8 => winfocus::VK_F8, _ => 0 };
                        run_hotkey(app, vk, "hotkey");
                    }
                })
                .build(),
        )
        .manage(Snapshot(Mutex::new(String::new())))
        .manage(SinkState(Mutex::new(None)))
        .manage(BridgeState(Mutex::new(None)))
        .manage(HotkeyStatus(Mutex::new(Vec::new())))
        .manage(Tail {
            path: Arc::new(Mutex::new(PathBuf::from(initial))),
            started: AtomicBool::new(false),
            rewind: Arc::new(AtomicBool::new(false)),
        })
        .invoke_handler(tauri::generate_handler![dev_build, app_version, app_update_check, app_update_install, os_embed_focus, wallet_scan, bridge_set, bridge_clients, os_view, overlay_frame, overlay_place, overlay_through, overlay_nudge, hotkey_status, start_tail, set_log_path, get_log_path, http_post, http_get, read_store, write_store, import_data, set_snapshot, overlay_input, open_site, open_site_browser, open_link, read_launcher_log, scmdb_listen, scmdb_stop, p4k_check, scan_backups, fieldnotes_status, fieldnotes_preview, fieldnotes_apply, fieldnotes_rollback, upkeep_status, upkeep_borderless, upkeep_shaders, upkeep_shader_clear, keybinds_list, keybinds_backup, keybinds_restore])
        .setup(|app| {
            make_overlay(app)?;
            // the name carries the version: OmniGlass OS [0.2.2]
            if let Some(w) = app.get_webview_window("main") { let _ = w.set_title(&app_name(app.handle())); }
            // inside Star Citizen the ordinary hotkeys may never arrive, so a keyboard watch catches the same keys there (see winfocus.rs)
            let kh = app.handle().clone();
            winfocus::start_key_watch(move |vk, via| run_hotkey(&kh, vk, via));
            // Ctrl+Shift+O opens and closes the overlay drawer. If another program already owns it, carry on without a hotkey.
            let mut hk: Vec<String> = Vec::new();
            // F5 opens the overlay window, F6 shows or hides the HUD, F7 moves the cards, Ctrl+Shift+F (or Ctrl+Alt+F) searches.
            // a dev build registers the plain keys too (so it behaves like the release in game) and the Alt versions (to run beside an installed app)
            let fmods_list: Vec<Option<Modifiers>> = if cfg!(debug_assertions) { vec![None, Some(Modifiers::ALT)] } else { vec![None] };
            let mut wanted: Vec<(Shortcut, String)> = Vec::new();
            for fmods in fmods_list {
                for (code, key) in [(Code::F5, "F5"), (Code::F6, "F6"), (Code::F7, "F7"), (Code::F8, "F8")] {
                    wanted.push((Shortcut::new(fmods, code), if fmods.is_some() { format!("Alt+{key}") } else { key.to_string() }));
                }
            }
            wanted.push((Shortcut::new(None, Code::F3), "F3".to_string())); // F3: the same as F5
            if cfg!(debug_assertions) { wanted.push((Shortcut::new(Some(Modifiers::ALT), Code::F3), "Alt+F3".to_string())); }
            for (shortcut, name) in wanted {
                match app.global_shortcut().register(shortcut) {
                    Ok(()) => hk.push(format!("{name} ready")),
                    Err(e) => { eprintln!("overlay hotkey {name} not registered: {e}"); hk.push(format!("{name} taken by another program")); }
                }
            }
            if let Ok(mut g) = app.state::<HotkeyStatus>().0.lock() { *g = hk; }
            // F opens the overlay search box (it takes the keyboard until you press Esc or the hotkey again); E moves and resizes the cards.
            let show = MenuItem::with_id(app, "show", "Open OmniGlass", true, None::<&str>)?;
            let site = MenuItem::with_id(app, "site", "Open the web companion (with your local data)", true, None::<&str>)?;
            let browser = MenuItem::with_id(app, "browser", "Open the web companion in my browser", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let ov_toggle = MenuItem::with_id(app, "ov-toggle", "Show or hide the HUD overlay", true, None::<&str>)?;
            let ov_hud = MenuItem::with_id(app, "ov-hud", "Hide or show every HUD card", true, None::<&str>)?;
            let ov_edit = MenuItem::with_id(app, "ov-edit", "Move the overlay cards", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &ov_toggle, &ov_hud, &ov_edit, &site, &browser, &quit])?;

            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip(app_name(app.handle()))
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "site" => show_site(app),
                    "browser" => {
                        if let Ok(u) = SITE_URL.parse::<Url>() {
                            open_in_browser(&u);
                        }
                    }
                    "show" => show_main(app),
                    "ov-toggle" => { let _ = app.emit_to("overlay", "overlay-toggle", ()); }
                    "ov-hud" => { let _ = app.emit_to("overlay", "overlay-hud", ()); }
                    "ov-edit" => { let _ = app.emit_to("overlay", "overlay-edit", ()); }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;
            // Open with the window on screen (the tray icon is extra, not instead). "--hidden" starts in the tray only,
            // for a start-with-Windows shortcut.
            if !std::env::args().any(|a| a == "--hidden") { show_main(app.handle()); }
            Ok(())
        })
        // The window's close button hides it to the tray; "Quit" in the tray menu exits.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
            // F3 / F5 put the window on top of the game; once the player clicks away it is an ordinary window again
            if let WindowEvent::Focused(false) = event { if window.label() == "main" { let _ = window.set_always_on_top(false); } }
            // (1.1.0 handed the embedded page the keyboard on every window focus event. On some PCs moving focus to the page
            // raises another window focus event, so the two looped: the window flickered and ignored typing and its close
            // button. Removed in 1.2.1; the page gets the keyboard when it is shown, after it loads and on pointer entry.)
        })
        .run(tauri::generate_context!())
        .expect("error while running OmniGlass Desktop");
}

#[cfg(test)]
mod link_code_tests {
    use super::link_code_ok;
    #[test]
    fn profile_codes() {
        assert!(link_code_ok("ABCD2345"));
        assert!(link_code_ok("ABCD-2345"));
        assert!(!link_code_ok("abcd-2345"));
        assert!(!link_code_ok("ABCD-23456"));
        assert!(!link_code_ok("AB\"D-2345"));
        assert!(!link_code_ok(""));
    }
}

#[cfg(test)]
mod link_tests {
    use super::opens_outside;
    #[test]
    fn only_web_and_mail_links_leave_the_app() {
        for ok in ["https", "http", "mailto"] { assert!(opens_outside(ok), "{ok}"); }
        for no in ["file", "javascript", "ms-settings", "steam", "data", ""] { assert!(!opens_outside(no), "{no}"); }
    }
}
