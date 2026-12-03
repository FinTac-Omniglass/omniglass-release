// Reads the player's own archived game logs (<install>\logbackups\Game Build(...).log), read-only. By default it returns only the
// lines that say a blueprint was received (owned blueprints from earlier sessions). With `full` it returns every line the event
// parser understands (contracts, missions, ship kills and losses, deaths, awarded aUEC, shards, the player's own id), so the
// app can rebuild and sync the player's history.
// Safety: the folder is derived from the launcher's install folder by p4k::channel_dir (checked shape), only files named
// "Game Build(...).log" are opened, nothing is written, and the amount returned is capped.
use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::Path;

const NEEDLE: &[u8] = b"Received Blueprint:";
/// The event lines src/parser/gamelog.js reads. Repeated notification updates ("UpdateNotificationItem") are left out.
const HISTORY: &[&[u8]] = &[b"<SHUDEvent_OnNotification> Added notification", b"<EndMission>", b"<Vehicle Destroyed>", b"<[ActorState] Dead>",
    b"<AccountLoginCharacterStatus_Character>", b"<Legacy login response>", b"<Join PU>", b"<Update Shard Id>", b"<SystemQuit>"];
const MAX_HISTORY_LINES_PER_FILE: usize = 40000;
const MAX_FILES: usize = 300;
const MAX_FILE_BYTES: u64 = 1_500_000_000;
const MAX_LINES_PER_FILE: usize = 5000;

#[derive(Debug, serde::Serialize)]
pub struct BackupFile { pub name: String, pub lines: Vec<String> }

fn has(hay: &[u8], needle: &[u8]) -> bool { hay.windows(needle.len()).any(|w| w == needle) }

pub fn scan(base: &Path, skip: &[String]) -> Result<Vec<BackupFile>, String> { scan_with(base, skip, false) }

pub fn scan_with(base: &Path, skip: &[String], full: bool) -> Result<Vec<BackupFile>, String> {
    let dir = base.join("logbackups");
    let rd = match std::fs::read_dir(&dir) { Ok(r) => r, Err(_) => return Ok(Vec::new()) }; // no folder yet: nothing to scan
    let mut names: Vec<String> = rd.filter_map(|e| e.ok()).filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| n.starts_with("Game Build(") && n.ends_with(".log") && !n.contains(['/', '\\'])).filter(|n| !skip.contains(n)).collect();
    names.sort();
    names.truncate(MAX_FILES);
    let mut out = Vec::new();
    for name in names {
        let f = match File::open(dir.join(&name)) { Ok(f) => f, Err(_) => continue };
        if f.metadata().map(|m| m.len()).unwrap_or(0) > MAX_FILE_BYTES { out.push(BackupFile { name, lines: Vec::new() }); continue; }
        let mut r = BufReader::new(f);
        let (mut buf, mut lines) = (Vec::new(), Vec::new());
        loop {
            buf.clear();
            match r.read_until(b'\n', &mut buf) { Ok(0) | Err(_) => break, Ok(_) => {} }
            let keep = if full { lines.len() < MAX_HISTORY_LINES_PER_FILE && HISTORY.iter().any(|n| has(&buf, n)) } else { lines.len() < MAX_LINES_PER_FILE && has(&buf, NEEDLE) };
            if keep { lines.push(String::from_utf8_lossy(&buf).trim_end().to_string()); }
        }
        out.push(BackupFile { name, lines });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    #[test]
    fn returns_only_blueprint_lines_from_game_build_logs_and_honours_skip() {
        let base = std::env::temp_dir().join(format!("logscan-{}", std::process::id()));
        let d = base.join("logbackups"); std::fs::create_dir_all(&d).unwrap();
        let bp = "<2026-11-02T10:00:00.000Z> [Notice] <SHUDEvent_OnNotification> Added notification \"Received Blueprint: Foo Rifle:\" [1] to queue.";
        File::create(d.join("Game Build(1) 02 Nov 26 (10 00 00).log")).unwrap().write_all(format!("noise\n{bp}\nmore noise\n").as_bytes()).unwrap();
        File::create(d.join("Game Build(1) 03 Nov 26 (10 00 00).log")).unwrap().write_all(b"nothing here\n").unwrap();
        File::create(d.join("notes.txt")).unwrap().write_all(bp.as_bytes()).unwrap();
        let all = scan(&base, &[]).unwrap();
        assert_eq!(all.len(), 2); assert_eq!(all[0].lines, vec![bp.to_string()]); assert!(all[1].lines.is_empty());
        let rest = scan(&base, &[all[0].name.clone()]).unwrap();
        assert_eq!(rest.len(), 1);
        assert!(scan(&base.join("missing"), &[]).unwrap().is_empty());
    }
    #[test]
    fn full_mode_keeps_every_event_line_the_parser_reads_and_drops_noise() {
        let base = std::env::temp_dir().join(format!("logscan-full-{}", std::process::id()));
        let d = base.join("logbackups"); std::fs::create_dir_all(&d).unwrap();
        let kill = "<2026-11-19T04:09:52.175Z> [Notice] <Vehicle Destroyed> Vehicle 'X' [1] class 'X' (owner player [0], driver [0]) destroyed";
        let dead = "<2026-11-19T04:09:52.311Z> [Notice] <[ActorState] Dead> [ACTOR STATE] Actor 'Me' [5] ejected from zone 'X' [1]";
        let upd = "<2026-11-19T04:09:53.000Z> [Notice] <UpdateNotificationItem> Notification \"Contract Complete: X\" [1], Action: Next";
        File::create(d.join("Game Build(1) 19 Nov 26 (04 00 00).log")).unwrap().write_all(format!("noise\n{kill}\n{upd}\n{dead}\n").as_bytes()).unwrap();
        let all = scan_with(&base, &[], true).unwrap();
        assert_eq!(all[0].lines, vec![kill.to_string(), dead.to_string()]);
        assert!(scan_with(&base, &[], false).unwrap()[0].lines.is_empty());
    }
}
