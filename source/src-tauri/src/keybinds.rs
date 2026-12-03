// Keybind and control vault: copies the player's key bindings out of the game folder into this app's own folder, and puts them back.
//   * What is copied: <channel>\user\client\0\Profiles\default\actionmaps.xml and attributes.xml, and every .xml in
//     <channel>\user\client\0\controls\mappings (layouts exported from the game). Nothing else is ever read or written there.
//   * A backup is a folder named by the time it was made (12 digits of seconds since 1970) under <app data>\keybind-vault\<CHANNEL>\.
//   * Restoring first makes a backup of what is there now (so a restore can itself be undone), then writes the saved files back.
//     The command layer refuses to restore while Star Citizen runs; the game rewrites these files when it quits.
//   * Only the newest KEEP backups are kept. No network, no other programs, nothing outside the two folders above.
use std::fs;
use std::path::{Path, PathBuf};

pub const KEEP: usize = 20;
const FIXED: [&str; 2] = ["actionmaps.xml", "attributes.xml"];

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct Backup { pub name: String, pub epoch: u64, pub files: usize, pub bytes: u64 }

fn profile_dir(base: &Path) -> PathBuf { base.join("user").join("client").join("0").join("Profiles").join("default") }
fn mappings_dir(base: &Path) -> PathBuf { base.join("user").join("client").join("0").join("controls").join("mappings") }

/// A layout file name that is safe to copy: plain, ends in .xml, no path parts.
fn safe_xml(n: &str) -> bool {
    n.len() <= 100 && n.to_ascii_lowercase().ends_with(".xml") && !n.contains(['/', '\\', ':']) && !n.starts_with('.') && n.chars().all(|c| !c.is_control())
}
/// A backup folder name: exactly 12 digits.
pub fn valid_name(n: &str) -> bool { n.len() == 12 && n.bytes().all(|b| b.is_ascii_digit()) }

/// The game files that exist now, as (path inside a backup, path in the game folder).
pub fn sources(base: &Path) -> Vec<(PathBuf, PathBuf)> {
    let mut v = Vec::new();
    for f in FIXED { let p = profile_dir(base).join(f); if p.is_file() { v.push((PathBuf::from(f), p)); } }
    if let Ok(rd) = fs::read_dir(mappings_dir(base)) {
        let mut names: Vec<String> = rd.flatten().filter(|e| e.path().is_file()).filter_map(|e| e.file_name().into_string().ok()).filter(|n| safe_xml(n)).collect();
        names.sort();
        for n in names { v.push((PathBuf::from("mappings").join(&n), mappings_dir(base).join(&n))); }
    }
    v
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(d) = path.parent() { fs::create_dir_all(d).map_err(|e| format!("Could not create a folder ({e})."))?; }
    let tmp = path.with_extension("omniglass-tmp");
    fs::write(&tmp, bytes).map_err(|e| format!("Could not write {} ({e}).", path.display()))?;
    fs::rename(&tmp, path).map_err(|e| format!("Could not replace {} ({e}).", path.display()))
}

/// Copy the current key bindings into a new backup named from `epoch`. Errors when there is nothing to copy.
pub fn backup(base: &Path, vault: &Path, epoch: u64) -> Result<Backup, String> {
    let src = sources(base);
    if src.is_empty() { return Err("No key bindings were found in this install (user\\client\\0). Start the game once and change a key, then try again.".into()); }
    let name = format!("{epoch:012}");
    let dest = vault.join(&name);
    if dest.exists() { return Err("A backup was just made. Wait a second and try again.".into()); }
    let mut bytes = 0u64;
    for (rel, from) in &src {
        let data = fs::read(from).map_err(|e| format!("Could not read {} ({e}).", from.display()))?;
        bytes += data.len() as u64;
        write_atomic(&dest.join(rel), &data)?;
    }
    prune(vault, KEEP);
    Ok(Backup { name, epoch, files: src.len(), bytes })
}

/// Every backup in the vault, newest first.
pub fn list(vault: &Path) -> Vec<Backup> {
    let mut out = Vec::new();
    if let Ok(rd) = fs::read_dir(vault) {
        for e in rd.flatten() {
            let Ok(name) = e.file_name().into_string() else { continue };
            if !valid_name(&name) || !e.path().is_dir() { continue; }
            let (mut files, mut bytes) = (0usize, 0u64);
            for (rel, _) in backup_files(&e.path()) { files += 1; bytes += fs::metadata(e.path().join(&rel)).map(|m| m.len()).unwrap_or(0); }
            out.push(Backup { epoch: name.parse().unwrap_or(0), name, files, bytes });
        }
    }
    out.sort_by(|a, b| b.epoch.cmp(&a.epoch));
    out
}

/// The files inside one backup that restore will put back (the same whitelist as when copying out).
fn backup_files(dir: &Path) -> Vec<(PathBuf, PathBuf)> {
    let mut v = Vec::new();
    for f in FIXED { if dir.join(f).is_file() { v.push((PathBuf::from(f), dir.join(f))); } }
    if let Ok(rd) = fs::read_dir(dir.join("mappings")) {
        let mut names: Vec<String> = rd.flatten().filter(|e| e.path().is_file()).filter_map(|e| e.file_name().into_string().ok()).filter(|n| safe_xml(n)).collect();
        names.sort();
        for n in names { v.push((PathBuf::from("mappings").join(&n), dir.join("mappings").join(&n))); }
    }
    v
}

/// Put a backup back. A backup of the current files is made first (named from `epoch`) so this can be undone. Returns (files restored, name of that safety copy).
/// Files that exist now but are not in the backup are left alone.
pub fn restore(base: &Path, vault: &Path, name: &str, epoch: u64) -> Result<(usize, Option<String>), String> {
    if !valid_name(name) { return Err("That is not a backup name.".into()); }
    let dir = vault.join(name);
    if !dir.is_dir() { return Err("That backup is not there any more.".into()); }
    let files = backup_files(&dir);
    if files.is_empty() { return Err("That backup holds no key binding files.".into()); }
    let safety = match backup(base, vault, epoch) { Ok(b) => Some(b.name), Err(_) => None }; // nothing there now is fine: there is nothing to lose
    let mut n = 0;
    for (rel, from) in &files {
        let to = if rel.starts_with("mappings") { mappings_dir(base).join(rel.file_name().unwrap()) } else { profile_dir(base).join(rel) };
        let data = fs::read(from).map_err(|e| format!("Could not read the backup ({e})."))?;
        write_atomic(&to, &data)?;
        n += 1;
    }
    Ok((n, safety))
}

#[derive(serde::Serialize)]
pub struct State { pub found: usize, pub backups: Vec<Backup> }
/// How many binding files the game has now, and the backups made so far.
pub fn state(base: &Path, vault: &Path) -> State { State { found: sources(base).len(), backups: list(vault) } }

/// Keep only the newest `keep` backups.
fn prune(vault: &Path, keep: usize) {
    for b in list(vault).into_iter().skip(keep) { let _ = fs::remove_dir_all(vault.join(b.name)); }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn tmp(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("og-kb-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&p); fs::create_dir_all(&p).unwrap(); p
    }
    fn game(root: &Path) -> PathBuf {
        let base = root.join("LIVE");
        let prof = profile_dir(&base); fs::create_dir_all(&prof).unwrap();
        fs::write(prof.join("actionmaps.xml"), "<actionmaps v=1/>").unwrap();
        fs::write(prof.join("attributes.xml"), "<attributes/>").unwrap();
        fs::write(prof.join("other.xml"), "not copied").unwrap();
        let m = mappings_dir(&base); fs::create_dir_all(&m).unwrap();
        fs::write(m.join("mine.xml"), "<layout/>").unwrap();
        fs::write(m.join("notes.txt"), "not xml").unwrap();
        base
    }

    #[test]
    fn copies_only_the_known_files() {
        let root = tmp("copy"); let base = game(&root); let vault = root.join("vault");
        let b = backup(&base, &vault, 1_000_000).unwrap();
        assert_eq!(b.name, "000001000000"); assert_eq!(b.files, 3);
        assert!(vault.join(&b.name).join("actionmaps.xml").is_file());
        assert!(vault.join(&b.name).join("mappings").join("mine.xml").is_file());
        assert!(!vault.join(&b.name).join("other.xml").exists());
        assert!(!vault.join(&b.name).join("mappings").join("notes.txt").exists());
        let _ = fs::remove_dir_all(&root);
    }
    #[test]
    fn nothing_to_copy_is_a_plain_error() {
        let root = tmp("none");
        let e = backup(&root.join("LIVE"), &root.join("vault"), 5).unwrap_err();
        assert!(e.contains("No key bindings"));
        let _ = fs::remove_dir_all(&root);
    }
    #[test]
    fn restore_puts_files_back_and_keeps_a_safety_copy() {
        let root = tmp("restore"); let base = game(&root); let vault = root.join("vault");
        let b = backup(&base, &vault, 100).unwrap();
        fs::write(profile_dir(&base).join("actionmaps.xml"), "<changed/>").unwrap();
        fs::remove_file(mappings_dir(&base).join("mine.xml")).unwrap();
        let (n, safety) = restore(&base, &vault, &b.name, 200).unwrap();
        assert_eq!(n, 3);
        assert_eq!(fs::read_to_string(profile_dir(&base).join("actionmaps.xml")).unwrap(), "<actionmaps v=1/>");
        assert!(mappings_dir(&base).join("mine.xml").is_file());
        assert_eq!(fs::read_to_string(profile_dir(&base).join("other.xml")).unwrap(), "not copied", "files outside the whitelist are untouched");
        let s = safety.expect("a safety copy"); assert_eq!(s, "000000000200");
        assert_eq!(fs::read_to_string(vault.join(&s).join("actionmaps.xml")).unwrap(), "<changed/>", "the safety copy holds what was there before");
        let _ = fs::remove_dir_all(&root);
    }
    #[test]
    fn restore_works_when_the_game_folder_was_wiped() {
        let root = tmp("wiped"); let base = game(&root); let vault = root.join("vault");
        let b = backup(&base, &vault, 100).unwrap();
        fs::remove_dir_all(base.join("user")).unwrap();
        let (n, safety) = restore(&base, &vault, &b.name, 200).unwrap();
        assert_eq!(n, 3); assert!(safety.is_none());
        assert!(profile_dir(&base).join("attributes.xml").is_file());
        let _ = fs::remove_dir_all(&root);
    }
    #[test]
    fn names_and_files_are_checked() {
        assert!(valid_name("000000000123")); assert!(!valid_name("../../etc/pass")); assert!(!valid_name("12345")); assert!(!valid_name("00000000012a"));
        assert!(safe_xml("My Layout.xml")); assert!(!safe_xml("..\\x.xml")); assert!(!safe_xml("a/b.xml")); assert!(!safe_xml("x.txt")); assert!(!safe_xml(".hidden.xml"));
        let root = tmp("bad"); let base = game(&root); let vault = root.join("vault");
        assert!(restore(&base, &vault, "..", 1).is_err()); assert!(restore(&base, &vault, "000000000999", 1).is_err());
        let _ = fs::remove_dir_all(&root);
    }
    #[test]
    fn list_is_newest_first_and_only_the_newest_are_kept() {
        let root = tmp("list"); let base = game(&root); let vault = root.join("vault");
        for i in 1..=(KEEP as u64 + 3) { backup(&base, &vault, i).unwrap(); }
        let l = list(&vault);
        assert_eq!(l.len(), KEEP); assert_eq!(l[0].epoch, KEEP as u64 + 3); assert_eq!(l[KEEP - 1].epoch, 4);
        assert_eq!(l[0].files, 3);
        fs::create_dir_all(vault.join("not-a-backup")).unwrap();
        assert_eq!(list(&vault).len(), KEEP);
        assert!(backup(&base, &vault, KEEP as u64 + 3).is_err(), "the same second twice is refused");
        let _ = fs::remove_dir_all(&root);
    }
}
