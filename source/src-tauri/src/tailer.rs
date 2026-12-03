// Reads new whole lines from a log file that another program (the game) keeps writing.
// Standard library only, so it can be tested without Tauri.
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
};

pub const MAX_READ: u64 = 8 * 1024 * 1024; // bytes per poll, so a 200 MB log catches up in steps
const SIG_LEN: usize = 128; // first bytes of the file, used to notice a brand-new log

pub struct Poll {
    pub found: bool,
    pub reset: bool, // true when the log is new (or was rewound): the reader should start over
    pub lines: Vec<String>,
}

pub struct Tailer {
    pub max_read: u64,
    current: Option<PathBuf>,
    offset: u64,
    sig: Vec<u8>,
    pending_reset: bool,
}

impl Tailer {
    pub fn new() -> Self {
        Tailer {
            max_read: MAX_READ,
            current: None,
            offset: 0,
            sig: Vec::new(),
            pending_reset: false,
        }
    }

    /// Send the whole file again on the next poll (the window was reloaded).
    pub fn rewind(&mut self) {
        self.offset = 0;
        self.sig.clear();
        self.pending_reset = true;
    }

    pub fn poll(&mut self, want: &Path) -> Poll {
        if self.current.as_deref() != Some(want) {
            self.current = Some(want.to_path_buf());
            self.rewind();
        }

        let mut file = match File::open(want) {
            Ok(f) => f,
            Err(_) => {
                return Poll { found: false, reset: false, lines: Vec::new() };
            }
        };
        let len = file.metadata().map(|m| m.len()).unwrap_or(0);
        let prefix = read_prefix(&mut file);

        // A new log replaces the old one on every game launch: it is shorter, or starts differently.
        if len < self.offset || (!self.sig.is_empty() && !prefix.starts_with(&self.sig)) {
            self.rewind();
        }
        if self.sig.len() < SIG_LEN {
            self.sig = prefix;
        }

        let mut lines = Vec::new();
        if len > self.offset && file.seek(SeekFrom::Start(self.offset)).is_ok() {
            let window = (len - self.offset).min(self.max_read);
            let mut buf = Vec::new();
            if (&mut file).take(window).read_to_end(&mut buf).is_ok() {
                // Only whole lines; a half-written last line waits for the next poll.
                // A window with no newline at all (a line longer than max_read) is taken as is.
                let end = match buf.iter().rposition(|b| *b == b'\n') {
                    Some(i) => i + 1,
                    None if len - self.offset > self.max_read => buf.len(),
                    None => 0,
                };
                if end > 0 {
                    self.offset += end as u64;
                    let text = String::from_utf8_lossy(&buf[..end]);
                    lines = text.lines().map(|l| l.to_string()).collect();
                }
            }
        }

        let reset = self.pending_reset && (self.offset > 0 || !lines.is_empty() || len == 0);
        if reset {
            self.pending_reset = false;
        }
        Poll { found: true, reset, lines }
    }
}

fn read_prefix(file: &mut File) -> Vec<u8> {
    let mut buf = vec![0u8; SIG_LEN];
    if file.seek(SeekFrom::Start(0)).is_err() {
        return Vec::new();
    }
    let n = file.read(&mut buf).unwrap_or(0);
    buf.truncate(n);
    buf
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, io::Write};

    fn tmp(name: &str) -> PathBuf {
        let mut p = std::env::temp_dir();
        p.push(format!("omniglass-tailer-{}-{}.log", std::process::id(), name));
        let _ = fs::remove_file(&p);
        p
    }
    fn append(p: &Path, s: &str) {
        let mut f = fs::OpenOptions::new().create(true).append(true).open(p).unwrap();
        f.write_all(s.as_bytes()).unwrap();
    }

    #[test]
    fn reads_whole_lines_and_holds_back_a_partial_one() {
        let p = tmp("partial");
        append(&p, "one\ntwo\nthr");
        let mut t = Tailer::new();
        let a = t.poll(&p);
        assert!(a.found && a.reset);
        assert_eq!(a.lines, vec!["one", "two"]);
        append(&p, "ee\nfour\n");
        let b = t.poll(&p);
        assert!(!b.reset);
        assert_eq!(b.lines, vec!["three", "four"]);
        let c = t.poll(&p);
        assert!(c.lines.is_empty() && !c.reset);
        let _ = fs::remove_file(&p);
    }

    #[test]
    fn handles_crlf() {
        let p = tmp("crlf");
        append(&p, "a\r\nb\r\n");
        let mut t = Tailer::new();
        assert_eq!(t.poll(&p).lines, vec!["a", "b"]);
        let _ = fs::remove_file(&p);
    }

    #[test]
    fn a_new_shorter_log_resets() {
        let p = tmp("shorter");
        append(&p, "old line one\nold line two\nold line three\n");
        let mut t = Tailer::new();
        t.poll(&p);
        fs::write(&p, "new\n").unwrap();
        let r = t.poll(&p);
        assert!(r.reset);
        assert_eq!(r.lines, vec!["new"]);
        let _ = fs::remove_file(&p);
    }

    #[test]
    fn a_new_longer_log_with_a_different_start_resets() {
        let p = tmp("longer");
        append(&p, "AAAA\n");
        let mut t = Tailer::new();
        t.poll(&p);
        fs::write(&p, "BBBB first\nBBBB second\n").unwrap();
        let r = t.poll(&p);
        assert!(r.reset);
        assert_eq!(r.lines, vec!["BBBB first", "BBBB second"]);
        let _ = fs::remove_file(&p);
    }

    #[test]
    fn missing_file_is_reported_then_found_with_a_reset() {
        let p = tmp("missing");
        let mut t = Tailer::new();
        let a = t.poll(&p);
        assert!(!a.found && a.lines.is_empty());
        append(&p, "hello\n");
        let b = t.poll(&p);
        assert!(b.found && b.reset);
        assert_eq!(b.lines, vec!["hello"]);
        let _ = fs::remove_file(&p);
    }

    #[test]
    fn changing_the_path_starts_over() {
        let p1 = tmp("p1");
        let p2 = tmp("p2");
        append(&p1, "one\n");
        append(&p2, "two\n");
        let mut t = Tailer::new();
        t.poll(&p1);
        let r = t.poll(&p2);
        assert!(r.reset);
        assert_eq!(r.lines, vec!["two"]);
        let _ = fs::remove_file(&p1);
        let _ = fs::remove_file(&p2);
    }

    #[test]
    fn rewind_sends_everything_again() {
        let p = tmp("rewind");
        append(&p, "x\ny\n");
        let mut t = Tailer::new();
        t.poll(&p);
        t.rewind();
        let r = t.poll(&p);
        assert!(r.reset);
        assert_eq!(r.lines, vec!["x", "y"]);
        let _ = fs::remove_file(&p);
    }

    #[test]
    fn a_big_file_is_read_in_steps_without_losing_or_repeating_lines() {
        let p = tmp("steps");
        let mut all = String::new();
        for i in 0..200 {
            all.push_str(&format!("line {}\n", i));
        }
        append(&p, &all);
        let mut t = Tailer::new();
        t.max_read = 100;
        let mut got: Vec<String> = Vec::new();
        for _ in 0..200 {
            let r = t.poll(&p);
            got.extend(r.lines);
        }
        assert_eq!(got.len(), 200);
        assert_eq!(got[0], "line 0");
        assert_eq!(got[199], "line 199");
        let _ = fs::remove_file(&p);
    }

    #[test]
    fn a_line_longer_than_the_window_does_not_stall() {
        let p = tmp("long");
        append(&p, &format!("{}\nshort\n", "x".repeat(300)));
        let mut t = Tailer::new();
        t.max_read = 100;
        let mut n = 0;
        for _ in 0..20 {
            n += t.poll(&p).lines.len();
        }
        assert!(n >= 2);
        let _ = fs::remove_file(&p);
    }

    #[test]
    fn an_empty_file_gives_a_reset_with_no_lines() {
        let p = tmp("empty");
        fs::write(&p, "").unwrap();
        let mut t = Tailer::new();
        let r = t.poll(&p);
        assert!(r.found && r.reset && r.lines.is_empty());
        let _ = fs::remove_file(&p);
    }
}
