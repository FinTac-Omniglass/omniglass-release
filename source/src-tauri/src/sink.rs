// Receives scmdb's live blueprint sync on this PC only (127.0.0.1). std only, no extra crates.
//
// scmdb sends a POST of JSON (sent as text/plain) to a URL with a secret token in the path. This listener is OFF until the
// user switches it on, binds to 127.0.0.1 only, and checks four things before it hands the body to the window:
//   - the path is exactly /ingest/<token> (token compared in constant time)
//   - the Host header names this listener (blocks DNS-rebinding tricks)
//   - an Origin header, when there is one, is scmdb.net or one of its subdomains over https
//   - the body is at most 128 KB of UTF-8, with a Content-Length
// It never reads or writes any file and never makes a network request itself.
use std::io::{ErrorKind, Read, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

pub const MAX_HEAD: usize = 16 * 1024;
pub const MAX_BODY: usize = 128 * 1024;
const MAX_CONNS: usize = 8;
const IO_TIMEOUT: Duration = Duration::from_secs(3);

/// 32 to 64 URL-safe characters: long enough to be a secret.
pub fn token_ok(t: &str) -> bool {
    (32..=64).contains(&t.len()) && t.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn same(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() { return false; }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// https://scmdb.net or an https subdomain of it. Anything else (including "null") is refused.
pub fn origin_ok(origin: &str) -> bool {
    match origin.strip_prefix("https://") {
        Some(host) => { let h = host.trim_end_matches('/'); h == "scmdb.net" || (h.ends_with(".scmdb.net") && h.len() > ".scmdb.net".len() && h.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-')) }
        None => false,
    }
}

#[derive(Debug, PartialEq)]
pub enum Verdict {
    /// Send this status and nothing else.
    Refuse(u16),
    /// A browser's permission check: answer 204 with the CORS headers.
    Preflight,
    /// A real delivery: read `len` bytes of body.
    Accept,
}

pub struct Head { pub method: String, pub path: String, pub host: String, pub origin: Option<String>, pub length: Option<usize>, pub chunked: bool }

pub fn parse_head(text: &str) -> Option<Head> {
    let mut lines = text.split("\r\n");
    let first = lines.next()?;
    let mut p = first.split(' ');
    let (method, path, version) = (p.next()?, p.next()?, p.next()?);
    if !version.starts_with("HTTP/1.") || p.next().is_some() { return None; }
    let (mut host, mut origin, mut length, mut chunked) = (String::new(), None, None, false);
    for l in lines {
        if l.is_empty() { break; }
        let (k, v) = l.split_once(':')?;
        let (k, v) = (k.trim().to_ascii_lowercase(), v.trim());
        match k.as_str() {
            "host" => host = v.to_ascii_lowercase(),
            "origin" => origin = Some(v.to_string()),
            "content-length" => length = Some(v.parse().ok()?),
            "transfer-encoding" => chunked = true,
            _ => {}
        }
    }
    Some(Head { method: method.to_string(), path: path.to_string(), host, origin, length, chunked })
}

pub fn judge(h: &Head, port: u16, token: &str) -> Verdict {
    if !(h.host == format!("127.0.0.1:{port}") || h.host == format!("localhost:{port}")) { return Verdict::Refuse(421); }
    if let Some(o) = &h.origin { if !origin_ok(o) { return Verdict::Refuse(403); } }
    let want = format!("/ingest/{token}");
    let path = h.path.split('?').next().unwrap_or("");
    if !same(path.as_bytes(), want.as_bytes()) { return if path.starts_with("/ingest/") { Verdict::Refuse(401) } else { Verdict::Refuse(404) }; }
    match h.method.as_str() {
        "OPTIONS" => Verdict::Preflight,
        "POST" => {
            if h.chunked { return Verdict::Refuse(411); }
            match h.length { None => Verdict::Refuse(411), Some(n) if n > MAX_BODY => Verdict::Refuse(413), Some(_) => Verdict::Accept }
        }
        _ => Verdict::Refuse(405),
    }
}

fn reason(s: u16) -> &'static str {
    match s { 200 => "OK", 204 => "No Content", 400 => "Bad Request", 401 => "Unauthorized", 403 => "Forbidden", 404 => "Not Found", 405 => "Method Not Allowed", 411 => "Length Required", 413 => "Payload Too Large", 421 => "Misdirected Request", _ => "Error" }
}

fn reply(s: &mut TcpStream, status: u16, origin: Option<&str>) {
    let mut r = format!("HTTP/1.1 {status} {}\r\nContent-Length: 0\r\nConnection: close\r\nCache-Control: no-store\r\n", reason(status));
    if let Some(o) = origin.filter(|o| origin_ok(o)) {
        r.push_str(&format!("Access-Control-Allow-Origin: {o}\r\nAccess-Control-Allow-Methods: POST, OPTIONS\r\nAccess-Control-Allow-Headers: content-type\r\nAccess-Control-Allow-Private-Network: true\r\nVary: Origin\r\n"));
    }
    r.push_str("\r\n");
    let _ = s.write_all(r.as_bytes());
}

fn handle(mut s: TcpStream, port: u16, token: &str, on_event: &(dyn Fn(String) + Send + Sync)) {
    let _ = s.set_read_timeout(Some(IO_TIMEOUT));
    let _ = s.set_write_timeout(Some(IO_TIMEOUT));
    let mut buf: Vec<u8> = Vec::with_capacity(2048);
    let mut chunk = [0u8; 4096];
    let end = loop {
        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") { break i + 4; }
        if buf.len() > MAX_HEAD { return reply(&mut s, 413, None); }
        match s.read(&mut chunk) { Ok(0) | Err(_) => return, Ok(n) => buf.extend_from_slice(&chunk[..n]) }
    };
    let head = match std::str::from_utf8(&buf[..end]).ok().and_then(parse_head) { Some(h) => h, None => return reply(&mut s, 400, None) };
    let origin = head.origin.clone();
    match judge(&head, port, token) {
        Verdict::Refuse(c) => reply(&mut s, c, None),
        Verdict::Preflight => reply(&mut s, 204, origin.as_deref()),
        Verdict::Accept => {
            let want = head.length.unwrap_or(0);
            let mut body: Vec<u8> = buf[end..].to_vec();
            while body.len() < want {
                match s.read(&mut chunk) { Ok(0) | Err(_) => return, Ok(n) => body.extend_from_slice(&chunk[..n]) }
                if body.len() > MAX_BODY { return reply(&mut s, 413, origin.as_deref()); }
            }
            body.truncate(want);
            match String::from_utf8(body) {
                Ok(t) => { on_event(t); reply(&mut s, 200, origin.as_deref()) }
                Err(_) => reply(&mut s, 400, origin.as_deref()),
            }
        }
    }
}

/// Bind 127.0.0.1 only. Port 0 picks a free one (for tests).
pub fn bind(port: u16) -> std::io::Result<TcpListener> { TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, port))) }

/// Accept connections until `stop` is set. Each is handled on its own short-lived thread, at most MAX_CONNS at once.
pub fn serve(listener: TcpListener, token: String, stop: Arc<AtomicBool>, on_event: Arc<dyn Fn(String) + Send + Sync>) {
    let port = match listener.local_addr() { Ok(a) => a.port(), Err(_) => return };
    if listener.set_nonblocking(true).is_err() { return; }
    let live = Arc::new(AtomicUsize::new(0));
    while !stop.load(Ordering::SeqCst) {
        match listener.accept() {
            Ok((s, _)) => {
                if live.load(Ordering::SeqCst) >= MAX_CONNS { continue; }
                let _ = s.set_nonblocking(false);
                live.fetch_add(1, Ordering::SeqCst);
                let (t, cb, n) = (token.clone(), on_event.clone(), live.clone());
                thread::spawn(move || { handle(s, port, &t, cb.as_ref()); n.fetch_sub(1, Ordering::SeqCst); });
            }
            Err(e) if e.kind() == ErrorKind::WouldBlock => thread::sleep(Duration::from_millis(100)),
            Err(_) => thread::sleep(Duration::from_millis(300)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    const TOKEN: &str = "abcdefghijklmnopqrstuvwxyz012345-_ABCDEF";
    fn head(method: &str, path: &str, extra: &str) -> Head { parse_head(&format!("{method} {path} HTTP/1.1\r\n{extra}\r\n")).unwrap() }

    #[test]
    fn tokens_and_origins() {
        assert!(token_ok(TOKEN)); assert!(!token_ok("short")); assert!(!token_ok(&"a/".repeat(20))); assert!(!token_ok(&"a".repeat(65)));
        assert!(origin_ok("https://scmdb.net")); assert!(origin_ok("https://www.scmdb.net"));
        for bad in ["http://scmdb.net", "https://evilscmdb.net", "https://scmdb.net.evil.com", "null", "", "https://.scmdb.net", "https://a b.scmdb.net"] { assert!(!origin_ok(bad), "{bad}"); }
    }

    #[test]
    fn head_parsing() {
        let h = head("POST", "/ingest/x?y=1", "Host: 127.0.0.1:4000\r\nOrigin: https://scmdb.net\r\nContent-Length: 12\r\n");
        assert_eq!((h.method.as_str(), h.host.as_str(), h.length), ("POST", "127.0.0.1:4000", Some(12)));
        assert!(parse_head("GARBAGE\r\n\r\n").is_none()); assert!(parse_head("POST / HTTP/2\r\n\r\n").is_none());
        assert!(parse_head("POST / HTTP/1.1\r\nContent-Length: abc\r\n\r\n").is_none());
    }

    #[test]
    fn verdicts() {
        let ok = format!("Host: 127.0.0.1:4000\r\nContent-Length: 5\r\n");
        let p = format!("/ingest/{TOKEN}");
        assert_eq!(judge(&head("POST", &p, &ok), 4000, TOKEN), Verdict::Accept);
        assert_eq!(judge(&head("POST", &format!("{p}?x=1"), &ok), 4000, TOKEN), Verdict::Accept);
        assert_eq!(judge(&head("POST", "/ingest/wrongtokenwrongtokenwrongtokenwrong", &ok), 4000, TOKEN), Verdict::Refuse(401));
        assert_eq!(judge(&head("POST", "/other", &ok), 4000, TOKEN), Verdict::Refuse(404));
        assert_eq!(judge(&head("GET", &p, &ok), 4000, TOKEN), Verdict::Refuse(405));
        assert_eq!(judge(&head("OPTIONS", &p, "Host: localhost:4000\r\nOrigin: https://scmdb.net\r\n"), 4000, TOKEN), Verdict::Preflight);
        assert_eq!(judge(&head("POST", &p, "Host: evil.example:4000\r\nContent-Length: 5\r\n"), 4000, TOKEN), Verdict::Refuse(421));
        assert_eq!(judge(&head("POST", &p, "Host: 127.0.0.1:4001\r\nContent-Length: 5\r\n"), 4000, TOKEN), Verdict::Refuse(421));
        assert_eq!(judge(&head("POST", &p, "Host: 127.0.0.1:4000\r\nOrigin: https://evil.example\r\nContent-Length: 5\r\n"), 4000, TOKEN), Verdict::Refuse(403));
        assert_eq!(judge(&head("POST", &p, "Host: 127.0.0.1:4000\r\n"), 4000, TOKEN), Verdict::Refuse(411));
        assert_eq!(judge(&head("POST", &p, "Host: 127.0.0.1:4000\r\nTransfer-Encoding: chunked\r\n"), 4000, TOKEN), Verdict::Refuse(411));
        assert_eq!(judge(&head("POST", &p, &format!("Host: 127.0.0.1:4000\r\nContent-Length: {}\r\n", MAX_BODY + 1)), 4000, TOKEN), Verdict::Refuse(413));
    }

    fn start() -> (u16, Arc<AtomicBool>, Arc<Mutex<Vec<String>>>) {
        let l = bind(0).unwrap(); let port = l.local_addr().unwrap().port();
        let stop = Arc::new(AtomicBool::new(false)); let got = Arc::new(Mutex::new(Vec::new()));
        let g = got.clone();
        let cb: Arc<dyn Fn(String) + Send + Sync> = Arc::new(move |s| g.lock().unwrap().push(s));
        let st = stop.clone(); thread::spawn(move || serve(l, TOKEN.to_string(), st, cb));
        (port, stop, got)
    }
    fn send(port: u16, raw: &str) -> String {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        s.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        s.write_all(raw.as_bytes()).unwrap();
        let mut out = String::new(); let _ = s.read_to_string(&mut out); out
    }
    fn post(port: u16, path: &str, body: &str, origin: &str) -> String {
        send(port, &format!("POST {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: text/plain;charset=UTF-8\r\n{origin}Content-Length: {}\r\n\r\n{body}", body.len()))
    }

    #[test]
    fn end_to_end() {
        let (port, stop, got) = start();
        let p = format!("/ingest/{TOKEN}");
        let r = post(port, &p, "{\"schema\":1}", "Origin: https://scmdb.net\r\n");
        assert!(r.starts_with("HTTP/1.1 200 OK"), "{r}"); assert!(r.contains("Access-Control-Allow-Origin: https://scmdb.net"));
        assert!(post(port, &p, "{\"a\":\"é\"}", "").starts_with("HTTP/1.1 200"));
        assert!(post(port, "/ingest/nope", "{}", "").starts_with("HTTP/1.1 401"));
        assert!(post(port, &p, "{}", "Origin: https://evil.example\r\n").starts_with("HTTP/1.1 403"));
        let pre = send(port, &format!("OPTIONS {p} HTTP/1.1\r\nHost: localhost:{port}\r\nOrigin: https://scmdb.net\r\n\r\n"));
        assert!(pre.starts_with("HTTP/1.1 204") && pre.contains("Access-Control-Allow-Private-Network: true"), "{pre}");
        let bad = send(port, &format!("POST {p} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Length: 2\r\n\r\n\u{0}\u{0}"));
        assert!(bad.starts_with("HTTP/1.1 200"), "{bad}");
        let notutf = { let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap(); s.set_read_timeout(Some(Duration::from_secs(3))).unwrap(); s.write_all(format!("POST {p} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Length: 2\r\n\r\n", ).as_bytes()).unwrap(); s.write_all(&[0xff, 0xfe]).unwrap(); let mut o = String::new(); let _ = s.read_to_string(&mut o); o };
        assert!(notutf.starts_with("HTTP/1.1 400"), "{notutf}");
        let big = "x".repeat(MAX_BODY + 1);
        assert!(post(port, &p, &big, "").starts_with("HTTP/1.1 413"));
        assert!(send(port, "garbage\r\n\r\n").starts_with("HTTP/1.1 400"));
        let seen = got.lock().unwrap().clone();
        assert_eq!(seen, vec!["{\"schema\":1}".to_string(), "{\"a\":\"é\"}".to_string(), "\u{0}\u{0}".to_string()]);
        stop.store(true, Ordering::SeqCst);
    }

    #[test]
    fn stops_listening() {
        let (port, stop, _) = start();
        assert!(TcpStream::connect(("127.0.0.1", port)).is_ok());
        stop.store(true, Ordering::SeqCst);
        let gone = (0..40).any(|_| { thread::sleep(Duration::from_millis(100)); TcpStream::connect_timeout(&SocketAddr::from((Ipv4Addr::LOCALHOST, port)), Duration::from_millis(200)).is_err() });
        assert!(gone, "the listener should close after stop");
    }
}
