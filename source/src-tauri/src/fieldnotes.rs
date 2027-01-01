// Field Notes: the opt-in module that adds extra text to the game's own text file (global.ini) and makes sure user.cfg selects it.
// It is OFF unless the player switches it on, and every change is reversible.
//   * Star Citizen loads ONE localization file, so the module writes the stock English text (read from the player's own Data.p4k by
//     p4k.rs) with the additions merged in to <channel>\data\Localization\english\global.ini, and makes sure user.cfg has g_language = english.
//   * Before the first change the original global.ini and user.cfg are saved (or noted as absent); "Roll back" puts them back exactly.
//     If another tool replaces our text file later, its file becomes the original to put back the next time the player applies.
//     Each later apply also keeps a rotating backup (the last 5 of each).
//   * It refuses to write while the game is running, only ever touches those two files plus its own folder
//     <channel>\OmniGlass-FieldNotes, and writes through a temporary file so a crash never leaves a half-written text file.
use std::fs;
use std::path::{Path, PathBuf};

const MAX_ADDS: usize = 20_000;
const KEEP: usize = 5;
const FOLDER: &str = "OmniGlass-FieldNotes";

#[derive(Debug, serde::Serialize, Clone)]
pub struct Change { pub key: String, pub before: String, pub after: String }
#[derive(Debug, serde::Serialize)]
pub struct Merged { pub replaced: usize, pub added: usize, pub skipped: usize, pub sample: Vec<Change> }
#[derive(Debug, serde::Serialize)]
pub struct Status { pub applied: bool, pub has_global: bool, pub has_cfg: bool, pub backups: usize, pub language_ok: bool, pub foreign: bool }

fn key_ok(k: &str) -> bool { !k.is_empty() && k.len() <= 200 && k.bytes().all(|b| b.is_ascii_alphanumeric() || b"_.,-".contains(&b)) }
fn val_ok(v: &str) -> bool { v.len() <= 4000 && !v.chars().any(|c| c == '\r' || c == '\n' || c == '\0') }

pub fn targets(base: &Path) -> (PathBuf, PathBuf, PathBuf) {
    (base.join("data").join("Localization").join("english").join("global.ini"), base.join("user.cfg"), base.join(FOLDER))
}

/// Merge `adds` into the stock text. An existing key has its value replaced; a new key is appended.
/// A value containing `{}` means "the game's own text for this key, with this around it": `{}` is replaced by the stock value, and a key
/// the game does not have is skipped (counted in `skipped`) because there is nothing to wrap. The file keeps a UTF-8 BOM and CRLF.
pub fn merge_ini(stock: &[u8], adds: &[(String, String)]) -> Result<(Vec<u8>, Merged), String> {
    if adds.len() > MAX_ADDS { return Err("Too many text changes in one go.".into()); }
    for (k, v) in adds { if !key_ok(k) || !val_ok(v) { return Err(format!("A text change was refused: {}", k.chars().take(40).collect::<String>())); } }
    let text = std::str::from_utf8(stock).map_err(|_| "The game's text file is not valid UTF-8.".to_string())?;
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut lines: Vec<String> = text.split('\n').map(|l| l.trim_end_matches('\r').to_string()).collect();
    while lines.last().map(|l| l.is_empty()).unwrap_or(false) { lines.pop(); }
    let mut index = std::collections::HashMap::new();
    for (i, l) in lines.iter().enumerate() { if let Some(p) = l.find('=') { index.entry(l[..p].to_string()).or_insert(i); } }
    // About one line in seven has a key written "some_key,P". The game's data refers to it as "some_key", so either spelling finds it; the
    // line keeps the key exactly as the game wrote it.
    let at = |index: &std::collections::HashMap<String, usize>, k: &str| index.get(k).or_else(|| index.get(&format!("{k},P"))).copied();
    let (mut replaced, mut added, mut skipped, mut sample) = (0usize, 0usize, 0usize, Vec::new());
    for (k, v) in adds {
        let v = if v.contains("{}") {
            match at(&index, k) {
                Some(i) => { let cur = &lines[i]; let own = cur.find('=').map(|p| &cur[p + 1..]).unwrap_or(""); v.replace("{}", own) }
                None => { skipped += 1; continue; }
            }
        } else { v.clone() };
        let found = at(&index, k);
        let own_key = found.and_then(|i| lines[i].split('=').next()).unwrap_or(k).to_string();
        let line = format!("{own_key}={v}");
        match found {
            Some(i) => { if lines[i] != line { if sample.len() < 40 { sample.push(Change { key: k.clone(), before: lines[i].clone(), after: line.clone() }); } lines[i] = line; replaced += 1; } }
            None => { if sample.len() < 40 { sample.push(Change { key: k.clone(), before: String::new(), after: line.clone() }); } index.insert(k.clone(), lines.len()); lines.push(line); added += 1; }
        }
    }
    let mut out = String::from('\u{feff}');
    for l in &lines { out.push_str(l); out.push_str("\r\n"); }
    Ok((out.into_bytes(), Merged { replaced, added, skipped, sample }))
}

/// Make sure user.cfg has `g_language = english`. Returns the new text and whether it changed.
pub fn set_language(cfg: &str) -> (String, bool) {
    let nl = if cfg.contains("\r\n") || cfg.is_empty() { "\r\n" } else { "\n" };
    let mut lines: Vec<String> = cfg.split('\n').map(|l| l.trim_end_matches('\r').to_string()).collect();
    while lines.last().map(|l| l.is_empty()).unwrap_or(false) { lines.pop(); }
    let want = "g_language = english";
    let mut found = false; let mut changed = false;
    for l in lines.iter_mut() {
        let t = l.trim_start();
        if !t.starts_with("--") && !t.starts_with("//") && t.starts_with("g_language") && t[10..].trim_start().starts_with('=') {
            found = true;
            if l.split('=').nth(1).map(|v| v.trim() != "english").unwrap_or(true) { *l = want.to_string(); changed = true; }
        }
    }
    if !found { lines.push(want.to_string()); changed = true; }
    let mut out = lines.join(nl); out.push_str(nl);
    (out, changed)
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(p) = path.parent() { fs::create_dir_all(p).map_err(|e| format!("Could not create a folder: {e}"))?; }
    let tmp = path.with_extension("omniglass-tmp");
    fs::write(&tmp, bytes).map_err(|e| format!("Could not write a file: {e}"))?;
    fs::rename(&tmp, path).map_err(|e| { let _ = fs::remove_file(&tmp); format!("Could not finish writing a file: {e}") })
}

fn prune(dir: &Path, prefix: &str) {
    let mut v: Vec<String> = fs::read_dir(dir).into_iter().flatten().filter_map(|e| e.ok()).filter_map(|e| e.file_name().into_string().ok()).filter(|n| n.starts_with(prefix)).collect();
    v.sort();
    while v.len() > KEEP { let old = v.remove(0); let _ = fs::remove_file(dir.join(old)); }
}

fn count(dir: &Path, prefix: &str) -> usize { fs::read_dir(dir).into_iter().flatten().filter_map(|e| e.ok()).filter(|e| e.file_name().to_string_lossy().starts_with(prefix)).count() }

/// A short fingerprint of a text file (length and FNV-1a), kept in written.txt so we can tell our own file from one another tool put there.
fn print_of(b: &[u8]) -> String { format!("{}:{:016x}", b.len(), b.iter().fold(0xcbf2_9ce4_8422_2325u64, |h, x| (h ^ u64::from(*x)).wrapping_mul(0x0100_0000_01b3))) }

/// Is the text file in place someone else's? Yes when it is there and Field Notes was never applied, or it differs from what we last wrote.
/// An install from before written.txt existed cannot tell, so it counts as ours until the next apply.
fn foreign(g: &Path, f: &Path) -> bool {
    if !g.exists() { return false; }
    if !f.join("state.txt").exists() { return true; }
    match fs::read_to_string(f.join("written.txt")) { Ok(w) => fs::read(g).map(|b| print_of(&b) != w.trim()).unwrap_or(false), Err(_) => false }
}

pub fn status(base: &Path) -> Status {
    let (g, c, f) = targets(base);
    let language_ok = fs::read_to_string(&c).map(|t| !set_language(&t).1).unwrap_or(false);
    Status { applied: f.join("state.txt").exists() && g.exists(), foreign: foreign(&g, &f), has_global: g.exists(), has_cfg: c.exists(), backups: count(&f, "global-") + count(&f, "user-"), language_ok }
}

/// Write the merged text file and make sure user.cfg selects English. `epoch` names the rotating backups.
pub fn apply(base: &Path, stock: &[u8], adds: &[(String, String)], epoch: u64) -> Result<Merged, String> {
    let (g, c, f) = targets(base);
    let (bytes, merged) = merge_ini(stock, adds)?;
    fs::create_dir_all(&f).map_err(|e| format!("Could not create {FOLDER}: {e}"))?;
    let first = !f.join("state.txt").exists();
    if first {
        // the originals, kept until rolled back; "absent" is recorded too so rollback can delete what we created
        if g.exists() { fs::copy(&g, f.join("original-global.ini")).map_err(|e| format!("Could not back up global.ini: {e}"))?; }
        if c.exists() { fs::copy(&c, f.join("original-user.cfg")).map_err(|e| format!("Could not back up user.cfg: {e}"))?; }
        write_atomic(&f.join("state.txt"), format!("had_global={}\nhad_cfg={}\nepoch={epoch}\n", g.exists() as u8, c.exists() as u8).as_bytes())?;
    }
    else if foreign(&g, &f) {
        // another tool's file landed on top of ours: that is now what Restore original must bring back
        fs::copy(&g, f.join("original-global.ini")).map_err(|e| format!("Could not back up global.ini: {e}"))?;
        let st = fs::read_to_string(f.join("state.txt")).map_err(|e| format!("Could not read the backup notes: {e}"))?;
        write_atomic(&f.join("state.txt"), st.replace("had_global=0", "had_global=1").as_bytes())?;
    }
    if g.exists() { fs::copy(&g, f.join(format!("global-{epoch:012}.ini"))).map_err(|e| format!("Could not back up global.ini: {e}"))?; }
    if c.exists() { fs::copy(&c, f.join(format!("user-{epoch:012}.cfg"))).map_err(|e| format!("Could not back up user.cfg: {e}"))?; }
    write_atomic(&g, &bytes)?;
    write_atomic(&f.join("written.txt"), print_of(&bytes).as_bytes())?;
    let cfg_old = fs::read_to_string(&c).unwrap_or_default();
    let (cfg_new, changed) = set_language(&cfg_old);
    if changed || !c.exists() { write_atomic(&c, cfg_new.as_bytes())?; }
    prune(&f, "global-"); prune(&f, "user-");
    Ok(merged)
}

/// Put back exactly what was there before the first apply (deleting files this module created).
pub fn rollback(base: &Path) -> Result<(), String> {
    let (g, c, f) = targets(base);
    let state = fs::read_to_string(f.join("state.txt")).map_err(|_| "Nothing to roll back: Field Notes has not been applied.".to_string())?;
    let had = |k: &str| state.lines().any(|l| l.trim() == format!("{k}=1"));
    if had("had_global") { fs::copy(f.join("original-global.ini"), &g).map_err(|e| format!("Could not restore global.ini: {e}"))?; } else if g.exists() { fs::remove_file(&g).map_err(|e| format!("Could not remove global.ini: {e}"))?; }
    if had("had_cfg") { fs::copy(f.join("original-user.cfg"), &c).map_err(|e| format!("Could not restore user.cfg: {e}"))?; } else if c.exists() { fs::remove_file(&c).map_err(|e| format!("Could not remove user.cfg: {e}"))?; }
    let _ = fs::remove_file(f.join("state.txt")); let _ = fs::remove_file(f.join("written.txt")); let _ = fs::remove_file(f.join("original-global.ini")); let _ = fs::remove_file(f.join("original-user.cfg"));
    Ok(())
}

/// True while Star Citizen is running (Windows task list); other systems report false.
pub fn game_running() -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        if let Ok(o) = std::process::Command::new("tasklist").args(["/FI", "IMAGENAME eq StarCitizen.exe", "/NH"]).creation_flags(0x0800_0000).output() {
            return String::from_utf8_lossy(&o.stdout).to_ascii_lowercase().contains("starcitizen.exe");
        }
    }
    false
}

// ---- System upkeep: two opt-in buttons in Settings. Nothing here runs unless the player presses one, and neither is part of Field Notes' text file. ----
//   * Borderless window: sets r_Fullscreen = 0 and r_FullscreenWindow = 1 in <channel>\user.cfg. Only those two lines are touched. What they were
//     before (a value, or absent) is saved in <channel>\OmniGlass-FieldNotes\borderless.txt, and "Put back" restores just those two lines, so
//     anything else in user.cfg (including Field Notes' language line) is left alone. A rotating copy of user.cfg is kept as for Field Notes.
//   * Shader cache: empties the `shaders` and `vulkanshadercache` folders inside ONE Star Citizen folder under %LOCALAPPDATA%\Star Citizen.
//     The game rebuilds them (a slow first start). This cannot be rolled back, so the UI warns first. Both refuse while the game runs.
const BORDERLESS: [(&str, &str); 2] = [("r_Fullscreen", "0"), ("r_FullscreenWindow", "1")];
const SHADER_SUBDIRS: [&str; 2] = ["shaders", "vulkanshadercache"];
const BORDERLESS_STATE: &str = "borderless.txt";

#[derive(Debug, serde::Serialize)]
pub struct BorderlessStatus { pub applied: bool, pub on: bool, pub has_cfg: bool }
#[derive(Debug, serde::Serialize)]
pub struct ShaderDir { pub name: String, pub bytes: u64 }
#[derive(Debug, serde::Serialize)]
pub struct ShaderCleared { pub freed: u64, pub failed: usize }

fn cfg_key_of(line: &str) -> Option<(String, String)> {
    let t = line.trim_start();
    if t.starts_with("--") || t.starts_with("//") { return None; }
    let (k, v) = t.split_once('=')?;
    Some((k.trim().to_string(), v.trim().to_string()))
}

/// The value of `key` in user.cfg text (the last line wins, as in the game), or None.
pub fn cfg_get(cfg: &str, key: &str) -> Option<String> {
    cfg.lines().filter_map(cfg_key_of).filter(|(k, _)| k.eq_ignore_ascii_case(key)).last().map(|(_, v)| v)
}

/// Make user.cfg text say `key = value` (None removes the key). Every other line is kept as it is; duplicate lines for the key collapse
/// into one so a later duplicate cannot undo the change. Returns the new text and whether anything changed.
pub fn cfg_set(cfg: &str, key: &str, value: Option<&str>) -> (String, bool) {
    let nl = if cfg.contains("\r\n") || cfg.is_empty() { "\r\n" } else { "\n" };
    let mut lines: Vec<String> = cfg.split('\n').map(|l| l.trim_end_matches('\r').to_string()).collect();
    while lines.last().map(|l| l.is_empty()).unwrap_or(false) { lines.pop(); }
    let before = lines.clone();
    let mut out: Vec<String> = Vec::new();
    let mut placed = false;
    for l in lines {
        match cfg_key_of(&l) {
            Some((k, v)) if k.eq_ignore_ascii_case(key) => {
                if let Some(want) = value {
                    if !placed { if v == want { out.push(l); } else { out.push(format!("{key} = {want}")); } placed = true; }
                }
            }
            _ => out.push(l),
        }
    }
    if let (Some(want), false) = (value, placed) { out.push(format!("{key} = {want}")); }
    let changed = out != before;
    let mut text = out.join(nl);
    if !out.is_empty() { text.push_str(nl); }
    (text, changed)
}

pub fn borderless_on(cfg: &str) -> bool { BORDERLESS.iter().all(|(k, v)| cfg_get(cfg, k).as_deref() == Some(*v)) }

pub fn borderless_status(base: &Path) -> BorderlessStatus {
    let (_, c, f) = targets(base);
    BorderlessStatus { applied: f.join(BORDERLESS_STATE).exists(), on: fs::read_to_string(&c).map(|t| borderless_on(&t)).unwrap_or(false), has_cfg: c.exists() }
}

/// Set the two borderless lines. The first time, the previous values are saved so they can be put back. Returns whether user.cfg changed.
pub fn borderless_apply(base: &Path, epoch: u64) -> Result<bool, String> {
    let (_, c, f) = targets(base);
    let old = fs::read_to_string(&c).unwrap_or_default();
    fs::create_dir_all(&f).map_err(|e| format!("Could not create {FOLDER}: {e}"))?;
    let state = f.join(BORDERLESS_STATE);
    if !state.exists() {
        let mut s = format!("had_cfg={}\n", c.exists() as u8);
        for (k, _) in BORDERLESS { s.push_str(&format!("prev_{k}={}\n", cfg_get(&old, k).unwrap_or_else(|| "absent".to_string()))); }
        write_atomic(&state, s.as_bytes())?;
    }
    if c.exists() { fs::copy(&c, f.join(format!("user-{epoch:012}.cfg"))).map_err(|e| format!("Could not back up user.cfg: {e}"))?; }
    let mut text = old.clone();
    let mut changed = false;
    for (k, v) in BORDERLESS { let (t, ch) = cfg_set(&text, k, Some(v)); text = t; changed |= ch; }
    if changed || !c.exists() { write_atomic(&c, text.as_bytes())?; }
    prune(&f, "user-");
    Ok(changed)
}

/// Put the two lines back to what they were before `borderless_apply`, leaving every other line of user.cfg alone.
pub fn borderless_restore(base: &Path) -> Result<(), String> {
    let (_, c, f) = targets(base);
    let state_path = f.join(BORDERLESS_STATE);
    let state = fs::read_to_string(&state_path).map_err(|_| "Nothing to put back: the borderless setting has not been applied.".to_string())?;
    let had_cfg = state.lines().any(|l| l.trim() == "had_cfg=1");
    let mut text = fs::read_to_string(&c).unwrap_or_default();
    for (k, _) in BORDERLESS {
        let prefix = format!("prev_{k}=");
        let prev = state.lines().find_map(|l| l.trim().strip_prefix(prefix.as_str()).map(|v| v.to_string())).unwrap_or_else(|| "absent".to_string());
        text = if prev == "absent" { cfg_set(&text, k, None).0 } else { cfg_set(&text, k, Some(prev.as_str())).0 };
    }
    if text.trim().is_empty() && !had_cfg { let _ = fs::remove_file(&c); } else { write_atomic(&c, text.as_bytes())?; }
    let _ = fs::remove_file(&state_path);
    Ok(())
}

/// %LOCALAPPDATA%\Star Citizen, where the game keeps one folder per build. None off Windows.
pub fn shader_root() -> Option<PathBuf> { std::env::var_os("LOCALAPPDATA").map(|p| PathBuf::from(p).join("Star Citizen")) }

fn is_link(md: &fs::Metadata) -> bool {
    if md.file_type().is_symlink() { return true; }
    #[cfg(windows)]
    { use std::os::windows::fs::MetadataExt; if md.file_attributes() & 0x400 != 0 { return true; } } // junctions and other reparse points
    false
}

fn dir_size(p: &Path) -> u64 {
    let mut total = 0;
    for e in fs::read_dir(p).into_iter().flatten().flatten() {
        let Ok(md) = fs::symlink_metadata(e.path()) else { continue };
        if is_link(&md) { continue; }
        total += if md.is_dir() { dir_size(&e.path()) } else { md.len() };
    }
    total
}

/// The game's per-build folders under `root` (names starting `starcitizen_`) with the size of their two shader caches. Links are never followed.
pub fn shader_dirs(root: &Path) -> Vec<ShaderDir> {
    let mut v = Vec::new();
    for e in fs::read_dir(root).into_iter().flatten().flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if !name.to_ascii_lowercase().starts_with("starcitizen_") { continue; }
        let Ok(md) = fs::symlink_metadata(e.path()) else { continue };
        if !md.is_dir() || is_link(&md) { continue; }
        let bytes = SHADER_SUBDIRS.iter().map(|s| dir_size(&e.path().join(s))).sum();
        v.push(ShaderDir { name, bytes });
    }
    v.sort_by(|a, b| a.name.cmp(&b.name));
    v
}

/// Empty the two shader caches inside the folder called `name`. `name` must be one of the folders `shader_dirs` lists (a name from the
/// caller is only compared against that listing, never joined as a path), nothing outside those two caches is touched, and links are skipped.
pub fn shader_clear(root: &Path, name: &str) -> Result<ShaderCleared, String> {
    if !shader_dirs(root).iter().any(|d| d.name == name) { return Err("That is not one of the Star Citizen shader folders.".into()); }
    let base = root.join(name);
    let (mut freed, mut failed) = (0u64, 0usize);
    for s in SHADER_SUBDIRS {
        let p = base.join(s);
        let Ok(md) = fs::symlink_metadata(&p) else { continue };
        if !md.is_dir() || is_link(&md) { continue; }
        freed += dir_size(&p);
        for e in fs::read_dir(&p).into_iter().flatten().flatten() {
            let ep = e.path();
            let Ok(m) = fs::symlink_metadata(&ep) else { continue };
            if is_link(&m) { continue; }
            let r = if m.is_dir() { fs::remove_dir_all(&ep) } else { fs::remove_file(&ep) };
            if r.is_err() { failed += 1; }
        }
    }
    Ok(ShaderCleared { freed, failed })
}

#[cfg(test)]
mod tests {
    use super::*;
    fn tmp(n: &str) -> PathBuf { let p = std::env::temp_dir().join(format!("fn-{}-{n}", std::process::id())); let _ = fs::remove_dir_all(&p); fs::create_dir_all(&p).unwrap(); p }
    fn s(a: &str, b: &str) -> (String, String) { (a.into(), b.into()) }

    #[test]
    fn merge_replaces_appends_keeps_bom_and_crlf() {
        let stock = "\u{feff}a=1\r\nb,P=two\r\nc=3\r\n";
        let (out, m) = merge_ini(stock.as_bytes(), &[s("b,P", "TWO"), s("d", "4"), s("c", "3")]).unwrap();
        assert_eq!(String::from_utf8(out).unwrap(), "\u{feff}a=1\r\nb,P=TWO\r\nc=3\r\nd=4\r\n");
        assert_eq!((m.replaced, m.added), (1, 1));
        assert_eq!(m.sample[0].before, "b,P=two");
    }
    #[test]
    fn wrap_placeholder_keeps_the_games_own_text_and_skips_unknown_keys() {
        let stock = "\u{feff}t=Yellow Level: Patrol\r\nu=Other\r\n";
        let (out, m) = merge_ini(stock.as_bytes(), &[s("t", "{} · BP new"), s("gone", "{} · BP new"), s("u", "{}")]).unwrap();
        assert_eq!(String::from_utf8(out).unwrap(), "\u{feff}t=Yellow Level: Patrol · BP new\r\nu=Other\r\n");
        assert_eq!((m.replaced, m.added, m.skipped), (1, 0, 1));
        assert_eq!(m.sample[0].before, "t=Yellow Level: Patrol");
    }
    #[test]
    fn merge_refuses_bad_keys_and_values() {
        for (k, v) in [("", "x"), ("a b", "x"), ("a=b", "x"), ("a", "x\ny"), ("a", "x\0")] { assert!(merge_ini(b"a=1\n", &[s(k, v)]).is_err(), "{k:?}"); }
        assert!(merge_ini(&[0xff, 0xfe], &[]).is_err());
    }
    #[test]
    fn language_line_is_set_once_and_other_lines_kept() {
        assert_eq!(set_language("").0, "g_language = english\r\n");
        assert_eq!(set_language("r_fov=90\n").0, "r_fov=90\ng_language = english\n");
        let (t, ch) = set_language("g_language = german\r\nx=1\r\n"); assert!(ch); assert_eq!(t, "g_language = english\r\nx=1\r\n");
        let (_, ch) = set_language("g_language=english\n"); assert!(!ch);
        let (t, _) = set_language("-- g_language = german\nx=1\n"); assert!(t.contains("-- g_language = german") && t.ends_with("g_language = english\n"));
    }
    #[test]
    fn apply_backs_up_then_rollback_restores_exactly() {
        let base = tmp("a");
        let (g, c, f) = targets(&base);
        fs::create_dir_all(g.parent().unwrap()).unwrap();
        fs::write(&g, "\u{feff}old=1\r\n").unwrap(); fs::write(&c, "g_language = german\r\nr_fov=90\r\n").unwrap();
        let m = apply(&base, "\u{feff}a=1\r\n".as_bytes(), &[s("a", "ONE")], 1000).unwrap();
        assert_eq!(m.replaced, 1);
        assert_eq!(fs::read_to_string(&g).unwrap(), "\u{feff}a=ONE\r\n");
        assert_eq!(fs::read_to_string(&c).unwrap(), "g_language = english\r\nr_fov=90\r\n");
        assert!(status(&base).applied && status(&base).language_ok);
        apply(&base, "\u{feff}a=1\r\n".as_bytes(), &[s("a", "TWO")], 1001).unwrap(); // a second apply must not replace the originals
        rollback(&base).unwrap();
        assert_eq!(fs::read_to_string(&g).unwrap(), "\u{feff}old=1\r\n");
        assert_eq!(fs::read_to_string(&c).unwrap(), "g_language = german\r\nr_fov=90\r\n");
        assert!(!f.join("state.txt").exists() && !status(&base).applied);
        assert!(rollback(&base).is_err());
    }
    #[test]
    fn keys_the_game_marks_with_p_are_found_and_keep_their_mark() {
        let s = |k: &str, v: &str| (k.to_string(), v.to_string());
        let (out, m) = merge_ini(b"a_title,P=Salvager Needed\nb=2\n", &[s("a_title", "{} [100 REP]"), s("b", "{}!")]).unwrap();
        assert_eq!(String::from_utf8(out).unwrap(), "\u{feff}a_title,P=Salvager Needed [100 REP]\r\nb=2!\r\n");
        assert_eq!((m.replaced, m.added, m.skipped), (2, 0, 0));
    }
    #[test]
    fn another_tools_text_is_noticed_and_comes_back_on_rollback() {
        let b = tmp("foreign"); let (g, _, f) = targets(&b); let adds = [s("t", "{} [1 REP]")];
        assert!(!status(&b).foreign && !status(&b).applied);                         // no file at all
        apply(&b, b"t=Stock\n", &adds, 1).unwrap();
        assert!(status(&b).applied && !status(&b).foreign);                          // ours
        fs::write(&g, "t=Other tool\r\n").unwrap();
        assert!(status(&b).foreign);
        apply(&b, b"t=Stock\n", &adds, 2).unwrap();
        assert!(!status(&b).foreign && fs::read_to_string(&g).unwrap().contains("t=Stock [1 REP]"));
        rollback(&b).unwrap();
        assert_eq!(fs::read_to_string(&g).unwrap(), "t=Other tool\r\n");             // theirs is back, though nothing was there at first
        assert!(status(&b).foreign && !f.join("written.txt").exists());              // never applied and a file is there
        // our file deleted (Verify Files, a reinstall): no longer applied, so it can be written again
        apply(&b, b"t=Stock\n", &adds, 3).unwrap(); fs::remove_file(&g).unwrap();
        assert!(!status(&b).applied && !status(&b).foreign);
        // an older version's install has no written.txt: it is taken as ours
        apply(&b, b"t=Stock\n", &adds, 4).unwrap(); fs::remove_file(f.join("written.txt")).unwrap(); fs::write(&g, "t=x\r\n").unwrap();
        assert!(status(&b).applied && !status(&b).foreign);
        let _ = fs::remove_dir_all(&b);
    }
    #[test]
    fn rollback_deletes_files_the_module_created_and_backups_rotate() {
        let base = tmp("b");
        let (g, c, f) = targets(&base);
        for e in 0..8u64 { apply(&base, b"a=1\r\n", &[s("a", &e.to_string())], 2000 + e).unwrap(); }
        assert!(g.exists() && c.exists());
        assert_eq!(fs::read_dir(&f).unwrap().filter_map(|e| e.ok()).filter(|e| e.file_name().to_string_lossy().starts_with("global-")).count(), 5);
        rollback(&base).unwrap();
        assert!(!g.exists() && !c.exists());
    }
    #[test]
    fn cfg_set_replaces_collapses_duplicates_and_keeps_other_lines() {
        let cfg = "r_Fullscreen=1\r\ng_language = english\r\n-- a comment\r\nR_FULLSCREEN = 2\r\nr_Other = 5\r\n";
        let (t, ch) = cfg_set(cfg, "r_Fullscreen", Some("0"));
        assert!(ch);
        assert_eq!(t, "r_Fullscreen = 0\r\ng_language = english\r\n-- a comment\r\nr_Other = 5\r\n");
        assert_eq!(cfg_get(&t, "r_fullscreen").as_deref(), Some("0"));
        // already right (even if written without spaces): untouched
        let (same, ch2) = cfg_set("r_FullscreenWindow=1\r\n", "r_FullscreenWindow", Some("1"));
        assert!(!ch2); assert_eq!(same, "r_FullscreenWindow=1\r\n");
        // removing and appending
        assert_eq!(cfg_set("a = 1\nb = 2\n", "a", None).0, "b = 2\n");
        assert_eq!(cfg_set("a = 1\n", "b", Some("2")).0, "a = 1\nb = 2\n");
        assert_eq!(cfg_set("", "b", Some("2")).0, "b = 2\r\n");
    }

    #[test]
    fn borderless_apply_then_restore_touches_only_its_two_lines() {
        let base = tmp("border");
        let (_, c, f) = targets(&base);
        fs::write(&c, "r_Fullscreen = 1\r\ng_language = english\r\nr_Other = 5\r\n").unwrap();
        assert!(!borderless_status(&base).on);
        assert!(borderless_apply(&base, 7).unwrap());
        let now = fs::read_to_string(&c).unwrap();
        assert!(borderless_on(&now)); assert_eq!(cfg_get(&now, "r_Other").as_deref(), Some("5"));
        let st = borderless_status(&base); assert!(st.on && st.applied);
        // a later change to another line (as Field Notes does) survives the restore
        fs::write(&c, format!("{now}g_extra = 1\r\n")).unwrap();
        assert!(!borderless_apply(&base, 8).unwrap()); // second press changes nothing and keeps the ORIGINAL previous values
        borderless_restore(&base).unwrap();
        let back = fs::read_to_string(&c).unwrap();
        assert_eq!(cfg_get(&back, "r_Fullscreen").as_deref(), Some("1"));
        assert_eq!(cfg_get(&back, "r_FullscreenWindow"), None);
        assert_eq!(cfg_get(&back, "g_extra").as_deref(), Some("1")); assert_eq!(cfg_get(&back, "g_language").as_deref(), Some("english"));
        assert!(!f.join(BORDERLESS_STATE).exists());
        assert!(borderless_restore(&base).is_err());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn borderless_on_a_game_with_no_user_cfg_creates_then_removes_it() {
        let base = tmp("border2");
        let (_, c, _) = targets(&base);
        assert!(!c.exists());
        borderless_apply(&base, 1).unwrap();
        assert!(borderless_on(&fs::read_to_string(&c).unwrap()));
        borderless_restore(&base).unwrap();
        assert!(!c.exists());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn shader_clear_empties_only_the_two_caches_of_a_listed_folder() {
        let root = tmp("shaders");
        let b = root.join("starcitizen_(sc-alpha-1.0.0)_abc_0");
        fs::create_dir_all(b.join("shaders").join("deep")).unwrap(); fs::create_dir_all(b.join("vulkanshadercache")).unwrap(); fs::create_dir_all(b.join("GraphicsSettings")).unwrap();
        fs::write(b.join("shaders").join("a.bin"), [0u8; 100]).unwrap(); fs::write(b.join("shaders").join("deep").join("b.bin"), [0u8; 50]).unwrap();
        fs::write(b.join("vulkanshadercache").join("c.bin"), [0u8; 25]).unwrap(); fs::write(b.join("GraphicsSettings").join("keep.txt"), "keep").unwrap();
        fs::create_dir_all(root.join("crashes")).unwrap(); fs::write(root.join("crashes").join("x.dmp"), "x").unwrap();
        let list = shader_dirs(&root);
        assert_eq!(list.len(), 1); assert_eq!(list[0].bytes, 175);
        for bad in ["crashes", "..", "starcitizen_(sc-alpha-1.0.0)_abc_0/shaders", "starcitizen_(sc-alpha-1.0.0)_abc_0\\shaders", "nope", ""] { assert!(shader_clear(&root, bad).is_err(), "{bad}"); }
        let r = shader_clear(&root, "starcitizen_(sc-alpha-1.0.0)_abc_0").unwrap();
        assert_eq!((r.freed, r.failed), (175, 0));
        assert_eq!(shader_dirs(&root)[0].bytes, 0);
        assert!(b.join("shaders").is_dir() && b.join("vulkanshadercache").is_dir());
        assert!(b.join("GraphicsSettings").join("keep.txt").exists()); assert!(root.join("crashes").join("x.dmp").exists());
        let _ = fs::remove_dir_all(&root);
    }
}
