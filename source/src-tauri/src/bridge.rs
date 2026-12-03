// Local bridge: lets the OmniGlass website talk to this app on this PC only (127.0.0.1). std only, no extra crates.
//
// A small WebSocket server. It is OFF until the user switches it on, binds to 127.0.0.1 only, and before it upgrades a connection it checks:
//   - the request is GET /omniglass with a valid WebSocket handshake (version 13)
//   - the Host header names this listener (blocks DNS-rebinding tricks)
//   - an Origin header is present and is exactly https://omniglass.org (a browser always sends it and a web page cannot change it)
// After that it only speaks small JSON text messages (at most 16 KB in), ignores everything else, and closes on anything odd.
// It never reads or writes any file and never makes a network request itself. What the messages may do is decided by the caller.
// A page must also prove it was paired: its first message carries the pairing code shown in the app, or the token it was given after pairing.
// Until then it receives nothing and may do nothing; a wrong guess closes the connection, and five wrong guesses lock everyone out for a minute.
use std::io::{ErrorKind, Read, Write};
use std::net::{Ipv4Addr, Shutdown, SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

pub const PORT: u16 = 47841;
pub const ORIGIN: &str = "https://omniglass.org";
pub const PATH: &str = "/omniglass";
pub const MAX_HEAD: usize = 8 * 1024;
pub const MAX_IN: usize = 16 * 1024; // the biggest message the page may send
pub const MAX_OUT: usize = 512 * 1024; // the biggest message this app sends
const MAX_CONNS: usize = 4;
const IO_TIMEOUT: Duration = Duration::from_secs(3);
const TICK: Duration = Duration::from_millis(500);
const IDLE_TICKS: u32 = 1200; // 10 minutes without a byte from the page
const GUID: &str = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

// ---- the two small algorithms the handshake needs ----

pub fn sha1(data: &[u8]) -> [u8; 20] {
    let mut h: [u32; 5] = [0x6745_2301, 0xEFCD_AB89, 0x98BA_DCFE, 0x1032_5476, 0xC3D2_E1F0];
    let mut msg = data.to_vec();
    let bits = (data.len() as u64) * 8;
    msg.push(0x80);
    while msg.len() % 64 != 56 { msg.push(0); }
    msg.extend_from_slice(&bits.to_be_bytes());
    for chunk in msg.chunks(64) {
        let mut w = [0u32; 80];
        for i in 0..16 { w[i] = u32::from_be_bytes([chunk[4 * i], chunk[4 * i + 1], chunk[4 * i + 2], chunk[4 * i + 3]]); }
        for i in 16..80 { w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1); }
        let (mut a, mut b, mut c, mut d, mut e) = (h[0], h[1], h[2], h[3], h[4]);
        for (i, wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | (!b & d), 0x5A82_7999u32),
                20..=39 => (b ^ c ^ d, 0x6ED9_EBA1),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1B_BCDC),
                _ => (b ^ c ^ d, 0xCA62_C1D6),
            };
            let t = a.rotate_left(5).wrapping_add(f).wrapping_add(e).wrapping_add(k).wrapping_add(*wi);
            e = d; d = c; c = b.rotate_left(30); b = a; a = t;
        }
        h[0] = h[0].wrapping_add(a); h[1] = h[1].wrapping_add(b); h[2] = h[2].wrapping_add(c); h[3] = h[3].wrapping_add(d); h[4] = h[4].wrapping_add(e);
    }
    let mut out = [0u8; 20];
    for (i, v) in h.iter().enumerate() { out[4 * i..4 * i + 4].copy_from_slice(&v.to_be_bytes()); }
    out
}

pub fn base64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut s = String::with_capacity((data.len() + 2) / 3 * 4);
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        s.push(T[(n >> 18) as usize & 63] as char);
        s.push(T[(n >> 12) as usize & 63] as char);
        s.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        s.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    s
}

pub fn accept_key(key: &str) -> String { base64(&sha1(format!("{key}{GUID}").as_bytes())) }

// ---- the handshake ----

pub struct Req { pub method: String, pub path: String, pub host: String, pub origin: Option<String>, pub upgrade: String, pub connection: String, pub key: String, pub version: String }

pub fn parse_req(text: &str) -> Option<Req> {
    let mut lines = text.split("\r\n");
    let first = lines.next()?;
    let mut p = first.split(' ');
    let (method, path, version) = (p.next()?, p.next()?, p.next()?);
    if version != "HTTP/1.1" || p.next().is_some() { return None; }
    let mut r = Req { method: method.to_string(), path: path.to_string(), host: String::new(), origin: None, upgrade: String::new(), connection: String::new(), key: String::new(), version: String::new() };
    let (mut seen_host, mut seen_key) = (false, false);
    for l in lines {
        if l.is_empty() { break; }
        let (k, v) = l.split_once(':')?;
        let (k, v) = (k.trim().to_ascii_lowercase(), v.trim());
        match k.as_str() {
            "host" => { if seen_host { return None; } seen_host = true; r.host = v.to_ascii_lowercase(); }
            "origin" => { if r.origin.is_some() { return None; } r.origin = Some(v.to_string()); }
            "upgrade" => r.upgrade = v.to_ascii_lowercase(),
            "connection" => { r.connection.push_str(&v.to_ascii_lowercase()); r.connection.push(','); }
            "sec-websocket-key" => { if seen_key { return None; } seen_key = true; r.key = v.to_string(); }
            "sec-websocket-version" => r.version = v.to_string(),
            _ => {}
        }
    }
    Some(r)
}

#[derive(Debug, PartialEq)]
pub enum Verdict {
    /// Send this status and nothing else.
    Refuse(u16),
    /// Upgrade the connection; this is the Sec-WebSocket-Accept value.
    Upgrade(String),
}

fn key_ok(k: &str) -> bool { k.len() == 24 && k.ends_with("==") && k.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/' || b == b'=') }

pub fn judge(r: &Req, port: u16) -> Verdict {
    if !(r.host == format!("127.0.0.1:{port}") || r.host == format!("localhost:{port}")) { return Verdict::Refuse(421); }
    if r.origin.as_deref() != Some(ORIGIN) { return Verdict::Refuse(403); }
    if r.path != PATH { return Verdict::Refuse(404); }
    if r.method != "GET" { return Verdict::Refuse(405); }
    if r.upgrade != "websocket" || !r.connection.split(',').any(|t| t.trim() == "upgrade") || !key_ok(&r.key) { return Verdict::Refuse(400); }
    if r.version != "13" { return Verdict::Refuse(426); }
    Verdict::Upgrade(accept_key(&r.key))
}

fn reason(s: u16) -> &'static str {
    match s { 101 => "Switching Protocols", 400 => "Bad Request", 403 => "Forbidden", 404 => "Not Found", 405 => "Method Not Allowed", 413 => "Payload Too Large", 421 => "Misdirected Request", 426 => "Upgrade Required", _ => "Error" }
}

fn refuse(s: &mut TcpStream, status: u16) {
    let extra = if status == 426 { "Sec-WebSocket-Version: 13\r\n" } else { "" };
    let _ = s.write_all(format!("HTTP/1.1 {status} {}\r\nContent-Length: 0\r\nConnection: close\r\nCache-Control: no-store\r\n{extra}\r\n", reason(status)).as_bytes());
}

// ---- frames ----

#[derive(Debug, PartialEq)]
pub enum Frame { Text(String), Ping(Vec<u8>), Pong, Close }

/// One frame from the front of buf: Ok(None) when more bytes are needed, Ok(Some((frame, used))) when one is complete, Err(close code)
/// for anything this server does not accept (unmasked, fragmented, binary, too large, bad UTF-8).
pub fn parse_frame(buf: &[u8], max: usize) -> Result<Option<(Frame, usize)>, u16> {
    if buf.len() < 2 { return Ok(None); }
    let (b0, b1) = (buf[0], buf[1]);
    if b0 & 0x70 != 0 { return Err(1002); } // reserved bits
    if b0 & 0x80 == 0 { return Err(1003); } // fragments are not accepted
    let op = b0 & 0x0F;
    if b1 & 0x80 == 0 { return Err(1002); } // a browser always masks
    let (len, head) = match b1 & 0x7F {
        126 => { if buf.len() < 4 { return Ok(None); } (u16::from_be_bytes([buf[2], buf[3]]) as usize, 4) }
        127 => { if buf.len() < 10 { return Ok(None); } let n = u64::from_be_bytes([buf[2], buf[3], buf[4], buf[5], buf[6], buf[7], buf[8], buf[9]]); if n > max as u64 { return Err(1009); } (n as usize, 10) }
        n => (n as usize, 2),
    };
    if op >= 8 && len > 125 { return Err(1002); }
    if len > max { return Err(1009); }
    let total = head + 4 + len;
    if buf.len() < total { return Ok(None); }
    let mask = [buf[head], buf[head + 1], buf[head + 2], buf[head + 3]];
    let payload: Vec<u8> = buf[head + 4..total].iter().enumerate().map(|(i, b)| b ^ mask[i % 4]).collect();
    let frame = match op {
        1 => Frame::Text(String::from_utf8(payload).map_err(|_| 1007u16)?),
        8 => Frame::Close,
        9 => Frame::Ping(payload),
        10 => Frame::Pong,
        _ => return Err(1003), // binary, continuation, anything else
    };
    Ok(Some((frame, total)))
}

/// A server frame (never masked, always a whole message).
pub fn encode(op: u8, payload: &[u8]) -> Vec<u8> {
    let mut f = vec![0x80 | (op & 0x0F)];
    match payload.len() {
        n if n < 126 => f.push(n as u8),
        n if n <= 0xFFFF => { f.push(126); f.extend_from_slice(&(n as u16).to_be_bytes()); }
        n => { f.push(127); f.extend_from_slice(&(n as u64).to_be_bytes()); }
    }
    f.extend_from_slice(payload);
    f
}

fn close_frame(code: u16) -> Vec<u8> { encode(8, &code.to_be_bytes()) }

// ---- pairing ----

/// The pairing code is 8 characters from this list (no 0, 1, I, L or O, so it is easy to read out and type).
pub const ALPHABET: &str = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const MAX_FAILS: u32 = 5;
const LOCKOUT: Duration = Duration::from_secs(60);
const PRE_AUTH_TICKS: u32 = 20; // 10 seconds to say who you are

pub fn code_ok(c: &str) -> bool { c.len() == 8 && c.bytes().all(|b| ALPHABET.as_bytes().contains(&b)) }
fn secret_ok(s: &str) -> bool { (32..=64).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_hexdigit()) }
fn to_hex(b: &[u8]) -> String { b.iter().map(|x| format!("{x:02x}")).collect() }
/// Compares without stopping at the first difference.
fn same(a: &str, b: &str) -> bool { a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0 }

#[derive(Debug, PartialEq)]
pub enum Gate {
    /// Let this connection in. Carries the token to hand the page when it paired with the code.
    Allow(Option<String>),
    /// Refuse and close. True when the lockout is in force.
    Deny(bool),
}

pub struct Auth { code: String, token: String, fails: Mutex<(u32, Option<Instant>)> }

impl Auth {
    /// The code and the secret are made fresh by the app window (random), and given here. Anything that does not look right is refused.
    pub fn new(code: &str, secret: &str) -> Result<Auth, String> {
        if !code_ok(code) { return Err("Bad pairing code.".into()); }
        if !secret_ok(secret) { return Err("Bad pairing secret.".into()); }
        let token = to_hex(&sha1(format!("og-bridge-token:{secret}").as_bytes()));
        Ok(Auth { code: code.to_string(), token, fails: Mutex::new((0, None)) })
    }

    /// A fixed-length string value from the message text, e.g. "code":"ABCD2345". Anything else gives None.
    fn field<'a>(text: &'a str, name: &str, len: usize) -> Option<&'a str> {
        let pat = format!("\"{name}\":\"");
        let i = text.find(&pat)? + pat.len();
        let v = text.get(i..i + len)?;
        if text.get(i + len..i + len + 1) == Some("\"") { Some(v) } else { None }
    }

    /// Decide on a connection's first message.
    pub fn gate(&self, text: &str, now: Instant) -> Gate {
        let code = Self::field(text, "code", 8);
        let tok = Self::field(text, "token", 40);
        if code.is_none() && tok.is_none() { return Gate::Deny(false); }
        let mut g = match self.fails.lock() { Ok(g) => g, Err(_) => return Gate::Deny(true) };
        if let Some(until) = g.1 { if now < until { return Gate::Deny(true); } g.1 = None; g.0 = 0; }
        let by_tok = tok.map_or(false, |t| same(t, &self.token));
        let by_code = code.map_or(false, |c| same(c, &self.code));
        if by_tok || by_code { g.0 = 0; return Gate::Allow(if by_code && !by_tok { Some(self.token.clone()) } else { None }); }
        g.0 += 1;
        if g.0 >= MAX_FAILS { g.1 = Some(now + LOCKOUT); return Gate::Deny(true); }
        Gate::Deny(false)
    }
}

// ---- connections ----

type Writer = Arc<Mutex<TcpStream>>;

fn send(w: &Writer, bytes: &[u8]) -> bool {
    match w.lock() {
        Ok(mut s) => { let _ = s.set_write_timeout(Some(IO_TIMEOUT)); s.write_all(bytes).is_ok() }
        Err(_) => false,
    }
}

/// Everyone who is connected right now, so the app can push to all of them.
#[derive(Default)]
pub struct Hub { clients: Mutex<Vec<(usize, Writer)>>, next: AtomicUsize }

impl Hub {
    pub fn count(&self) -> usize { self.clients.lock().map(|c| c.len()).unwrap_or(0) }
    fn add(&self, w: Writer) -> usize { let id = self.next.fetch_add(1, Ordering::SeqCst); if let Ok(mut c) = self.clients.lock() { c.push((id, w)); } id }
    fn remove(&self, id: usize) { if let Ok(mut c) = self.clients.lock() { c.retain(|(i, _)| *i != id); } }
    /// Send one text message to everyone connected. A message over MAX_OUT is not sent. Clients that cannot be written to are dropped.
    pub fn broadcast(&self, text: &str) {
        if text.len() > MAX_OUT { return; }
        let all: Vec<(usize, Writer)> = match self.clients.lock() { Ok(c) => c.clone(), Err(_) => return };
        let bytes = encode(1, text.as_bytes());
        for (id, w) in all { if !send(&w, &bytes) { self.remove(id); } }
    }
    fn close_all(&self) {
        let all: Vec<(usize, Writer)> = match self.clients.lock() { Ok(mut c) => std::mem::take(&mut *c), Err(_) => return };
        for (_, w) in all { send(&w, &close_frame(1001)); if let Ok(s) = w.lock() { let _ = s.shutdown(Shutdown::Both); } }
    }
}

/// What the app does with one message from the page: Some(text) is sent back, None sends nothing.
pub type Handler = Arc<dyn Fn(&str) -> Option<String> + Send + Sync>;

fn handle(mut s: TcpStream, port: u16, hub: &Hub, on_msg: &Handler, stop: &AtomicBool, auth: &Auth) {
    let _ = s.set_read_timeout(Some(IO_TIMEOUT));
    let _ = s.set_write_timeout(Some(IO_TIMEOUT));
    let mut buf: Vec<u8> = Vec::with_capacity(2048);
    let mut chunk = [0u8; 4096];
    let end = loop {
        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") { break i + 4; }
        if buf.len() > MAX_HEAD { return refuse(&mut s, 413); }
        match s.read(&mut chunk) { Ok(0) | Err(_) => return, Ok(n) => buf.extend_from_slice(&chunk[..n]) }
    };
    let req = match std::str::from_utf8(&buf[..end]).ok().and_then(parse_req) { Some(r) => r, None => return refuse(&mut s, 400) };
    let accept = match judge(&req, port) { Verdict::Refuse(c) => return refuse(&mut s, c), Verdict::Upgrade(a) => a };
    if s.write_all(format!("HTTP/1.1 101 {}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: {accept}\r\n\r\n", reason(101)).as_bytes()).is_err() { return; }
    let writer: Writer = match s.try_clone() { Ok(c) => Arc::new(Mutex::new(c)), Err(_) => return };
    let mut id: Option<usize> = None; // joins the hub only once it has paired, so it is never pushed anything before that
    let mut authed = false;
    let _ = s.set_read_timeout(Some(TICK));
    buf.drain(..end);
    let mut idle = 0u32;
    'conn: loop {
        loop {
            match parse_frame(&buf, MAX_IN) {
                Ok(None) => break,
                Ok(Some((f, used))) => {
                    buf.drain(..used);
                    match f {
                        Frame::Text(t) => {
                            if !authed {
                                match auth.gate(&t, Instant::now()) {
                                    Gate::Allow(tok) => {
                                        authed = true; id = Some(hub.add(writer.clone()));
                                        if let Some(tok) = tok { if !send(&writer, &encode(1, format!("{{\"t\":\"auth\",\"ok\":true,\"token\":\"{tok}\"}}").as_bytes())) { break 'conn; } }
                                    }
                                    Gate::Deny(locked) => {
                                        send(&writer, &encode(1, format!("{{\"t\":\"auth\",\"ok\":false,\"locked\":{locked}}}").as_bytes()));
                                        send(&writer, &close_frame(1008)); break 'conn;
                                    }
                                }
                            }
                            if let Some(r) = on_msg(&t) { if r.len() <= MAX_OUT && !send(&writer, &encode(1, r.as_bytes())) { break 'conn; } }
                        }
                        Frame::Ping(p) => { if !send(&writer, &encode(10, &p)) { break 'conn; } }
                        Frame::Pong => {}
                        Frame::Close => { send(&writer, &close_frame(1000)); break 'conn; }
                    }
                }
                Err(code) => { send(&writer, &close_frame(code)); break 'conn; }
            }
        }
        if stop.load(Ordering::SeqCst) { break; }
        match s.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => { idle = 0; buf.extend_from_slice(&chunk[..n]); }
            Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => { idle += 1; if idle > if authed { IDLE_TICKS } else { PRE_AUTH_TICKS } { send(&writer, &close_frame(if authed { 1001 } else { 1008 })); break; } }
            Err(_) => break,
        }
    }
    if let Some(i) = id { hub.remove(i); }
    let _ = s.shutdown(Shutdown::Both);
}

/// Bind 127.0.0.1 only. Port 0 picks a free one (for tests).
pub fn bind(port: u16) -> std::io::Result<TcpListener> { TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, port))) }

/// Accept connections until stop is set. Each is handled on its own thread, at most MAX_CONNS at once.
pub fn serve(listener: TcpListener, hub: Arc<Hub>, stop: Arc<AtomicBool>, on_msg: Handler, auth: Arc<Auth>) {
    let port = match listener.local_addr() { Ok(a) => a.port(), Err(_) => return };
    if listener.set_nonblocking(true).is_err() { return; }
    let live = Arc::new(AtomicUsize::new(0));
    while !stop.load(Ordering::SeqCst) {
        match listener.accept() {
            Ok((s, _)) => {
                if live.load(Ordering::SeqCst) >= MAX_CONNS { let mut s = s; let _ = s.set_nonblocking(false); refuse(&mut s, 400); continue; }
                let _ = s.set_nonblocking(false);
                live.fetch_add(1, Ordering::SeqCst);
                let (hub, on_msg, stop, live, auth) = (hub.clone(), on_msg.clone(), stop.clone(), live.clone(), auth.clone());
                thread::spawn(move || { handle(s, port, &hub, &on_msg, &stop, &auth); live.fetch_sub(1, Ordering::SeqCst); });
            }
            Err(e) if e.kind() == ErrorKind::WouldBlock => thread::sleep(Duration::from_millis(50)),
            Err(_) => thread::sleep(Duration::from_millis(200)),
        }
    }
    hub.close_all();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hex(b: &[u8]) -> String { b.iter().map(|x| format!("{x:02x}")).collect() }
    const CODE: &str = "ABCD2345";
    const SECRET: &str = "0123456789abcdef0123456789abcdef0123456789abcdef";
    fn hello(auth: &str) -> String { format!("{{\"t\":\"hello\",\"auth\":{{{auth}}}}}") }
    fn req(port: u16, origin: Option<&str>, path: &str) -> String {
        let o = origin.map(|o| format!("Origin: {o}\r\n")).unwrap_or_default();
        format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: keep-alive, Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n{o}\r\n")
    }
    fn masked(op: u8, payload: &[u8]) -> Vec<u8> {
        let mask = [0x12u8, 0x34, 0x56, 0x78];
        let mut f = vec![0x80 | op];
        if payload.len() < 126 { f.push(0x80 | payload.len() as u8); } else { f.push(0x80 | 126); f.extend_from_slice(&(payload.len() as u16).to_be_bytes()); }
        f.extend_from_slice(&mask);
        f.extend(payload.iter().enumerate().map(|(i, b)| b ^ mask[i % 4]));
        f
    }

    #[test]
    fn sha1_and_base64_match_the_published_values() {
        assert_eq!(hex(&sha1(b"abc")), "a9993e364706816aba3e25717850c26c9cd0d89d");
        assert_eq!(hex(&sha1(b"")), "da39a3ee5e6b4b0d3255bfef95601890afd80709");
        assert_eq!(hex(&sha1(&[b'a'; 1000])), "291e9a6c66994949b57ba5e650361e98fc36b1ba");
        assert_eq!(base64(b"f"), "Zg=="); assert_eq!(base64(b"fo"), "Zm8="); assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(accept_key("dGhlIHNhbXBsZSBub25jZQ=="), "s3pPLMBiTxaQ9kYGzzhZRbK+xOo="); // the example in RFC 6455
    }

    #[test]
    fn only_our_site_on_this_listener_gets_an_upgrade() {
        let ok = parse_req(&req(5000, Some(ORIGIN), PATH)).unwrap();
        assert_eq!(judge(&ok, 5000), Verdict::Upgrade("s3pPLMBiTxaQ9kYGzzhZRbK+xOo=".into()));
        assert_eq!(judge(&parse_req(&req(5000, None, PATH)).unwrap(), 5000), Verdict::Refuse(403)); // no Origin: not a browser page
        for bad in ["https://evil.example", "http://omniglass.org", "https://omniglass.org.evil.example", "https://sub.omniglass.org", "null", "https://omniglass.org/"] {
            assert_eq!(judge(&parse_req(&req(5000, Some(bad), PATH)).unwrap(), 5000), Verdict::Refuse(403), "{bad}");
        }
        assert_eq!(judge(&parse_req(&req(5000, Some(ORIGIN), "/other")).unwrap(), 5000), Verdict::Refuse(404));
        assert_eq!(judge(&parse_req(&req(5000, Some(ORIGIN), PATH)).unwrap(), 5001), Verdict::Refuse(421)); // wrong Host for this port
        let t = req(5000, Some(ORIGIN), PATH);
        assert_eq!(judge(&parse_req(&t.replace("Upgrade: websocket\r\n", "")).unwrap(), 5000), Verdict::Refuse(400));
        assert_eq!(judge(&parse_req(&t.replace("Version: 13", "Version: 8")).unwrap(), 5000), Verdict::Refuse(426));
        assert_eq!(judge(&parse_req(&t.replace("GET", "POST")).unwrap(), 5000), Verdict::Refuse(405));
        assert!(parse_req(&t.replace("Host:", "Host: x\r\nHost:")).is_none()); // two Host lines
        assert!(parse_req(&t.replace("Origin:", "Origin: x\r\nOrigin:")).is_none());
    }

    #[test]
    fn frames_round_trip_and_odd_ones_are_refused() {
        assert_eq!(parse_frame(&masked(1, b"hello"), 100), Ok(Some((Frame::Text("hello".into()), 11))));
        let big = vec![b'x'; 300]; let f = masked(1, &big);
        assert_eq!(parse_frame(&f, 1000).unwrap().unwrap().0, Frame::Text("x".repeat(300)));
        assert_eq!(parse_frame(&f[..f.len() - 1], 1000), Ok(None)); assert_eq!(parse_frame(&[0x81], 100), Ok(None));
        assert_eq!(parse_frame(&f, 100), Err(1009)); // over the limit
        assert_eq!(parse_frame(&[0x81, 0x05, 1, 2, 3, 4, 5, 6, 7, 8, 9], 100), Err(1002)); // not masked
        assert_eq!(parse_frame(&masked(2, b"x"), 100), Err(1003)); // binary
        let mut frag = masked(1, b"x"); frag[0] = 0x01; assert_eq!(parse_frame(&frag, 100), Err(1003)); // not final
        assert_eq!(parse_frame(&masked(1, &[0xff, 0xfe]), 100), Err(1007)); // not UTF-8
        assert_eq!(parse_frame(&masked(9, b"hi"), 100), Ok(Some((Frame::Ping(b"hi".to_vec()), 8))));
        assert_eq!(parse_frame(&masked(8, b""), 100).unwrap().unwrap().0, Frame::Close);
        let mut rsv = masked(1, b"x"); rsv[0] |= 0x40; assert_eq!(parse_frame(&rsv, 100), Err(1002));
        assert_eq!(encode(1, b"hi"), vec![0x81, 2, b'h', b'i']);
        let e = encode(1, &big); assert_eq!((e[0], e[1], e[2], e[3]), (0x81, 126, 1, 44));
    }

    fn read_head(s: &mut TcpStream) -> String {
        let mut got = Vec::new(); let mut b = [0u8; 1];
        while !got.ends_with(b"\r\n\r\n") { if s.read(&mut b).unwrap_or(0) == 0 { break; } got.push(b[0]); }
        String::from_utf8_lossy(&got).to_string()
    }
    fn read_server_frame(s: &mut TcpStream) -> (u8, Vec<u8>) {
        let mut h = [0u8; 2]; s.read_exact(&mut h).unwrap();
        let mut len = (h[1] & 0x7F) as usize;
        if len == 126 { let mut e = [0u8; 2]; s.read_exact(&mut e).unwrap(); len = u16::from_be_bytes(e) as usize; }
        let mut p = vec![0u8; len]; s.read_exact(&mut p).unwrap();
        (h[0] & 0x0F, p)
    }

    #[test]
    fn a_page_can_connect_talk_and_be_pushed_to_and_a_stranger_cannot() {
        let l = bind(0).unwrap(); let port = l.local_addr().unwrap().port();
        let hub = Arc::new(Hub::default()); let stop = Arc::new(AtomicBool::new(false));
        let handler: Handler = Arc::new(|t: &str| if t == "ping?" { Some("pong!".to_string()) } else { None });
        let (h2, s2) = (hub.clone(), stop.clone());
        let auth = Arc::new(Auth::new(CODE, SECRET).unwrap());
        let th = thread::spawn(move || serve(l, h2, s2, handler, auth));

        let mut bad = TcpStream::connect(("127.0.0.1", port)).unwrap();
        bad.write_all(req(port, Some("https://evil.example"), PATH).as_bytes()).unwrap();
        assert!(read_head(&mut bad).starts_with("HTTP/1.1 403"));

        let mut c = TcpStream::connect(("127.0.0.1", port)).unwrap();
        c.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        c.write_all(req(port, Some(ORIGIN), PATH).as_bytes()).unwrap();
        let head = read_head(&mut c);
        assert!(head.starts_with("HTTP/1.1 101") && head.contains("Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo="), "{head}");
        c.write_all(&masked(1, format!("{{\"t\":\"hello\",\"auth\":{{\"code\":\"{CODE}\"}}}}").as_bytes())).unwrap();
        let (op, p) = read_server_frame(&mut c); assert_eq!(op, 1);
        assert!(String::from_utf8(p).unwrap().starts_with("{\"t\":\"auth\",\"ok\":true,\"token\":\""));
        c.write_all(&masked(1, b"ping?")).unwrap();
        assert_eq!(read_server_frame(&mut c), (1, b"pong!".to_vec()));
        c.write_all(&masked(1, b"something else")).unwrap(); // answered with nothing
        c.write_all(&masked(9, b"p")).unwrap();
        assert_eq!(read_server_frame(&mut c), (10, b"p".to_vec()));
        for _ in 0..50 { if hub.count() == 1 { break; } thread::sleep(Duration::from_millis(20)); }
        assert_eq!(hub.count(), 1);
        hub.broadcast("{\"t\":\"snapshot\"}");
        assert_eq!(read_server_frame(&mut c), (1, b"{\"t\":\"snapshot\"}".to_vec()));
        c.write_all(&masked(2, b"x")).unwrap(); // binary: closed with 1003
        let (op, p) = read_server_frame(&mut c); assert_eq!((op, p), (8, 1003u16.to_be_bytes().to_vec()));

        stop.store(true, Ordering::SeqCst); th.join().unwrap();
    }

    #[test]
    fn only_a_page_with_the_code_or_its_token_gets_in_and_guessing_is_slowed() {
        let a = Auth::new(CODE, SECRET).unwrap(); let t0 = Instant::now();
        let tok = match a.gate(&hello("\"code\":\"ABCD2345\""), t0) { Gate::Allow(Some(t)) => t, g => panic!("{g:?}") };
        assert_eq!(tok.len(), 40); assert!(tok.bytes().all(|b| b.is_ascii_hexdigit()));
        assert_eq!(a.gate(&hello(&format!("\"token\":\"{tok}\"")), t0), Gate::Allow(None));
        assert_eq!(a.gate("{\"t\":\"hello\"}", t0), Gate::Deny(false));
        assert_eq!(a.gate(&hello("\"code\":\"ABCD234\""), t0), Gate::Deny(false)); // wrong length is not a guess
        assert_eq!(a.gate("{\"t\":\"get\",\"x\":\"\\\"code\\\":\\\"ABCD2345\\\"\"}", t0), Gate::Deny(false)); // escaped text does not count
        for _ in 0..4 { assert_eq!(a.gate(&hello("\"code\":\"ZZZZ2222\""), t0), Gate::Deny(false)); }
        assert_eq!(a.gate(&hello("\"code\":\"ZZZZ2222\""), t0), Gate::Deny(true)); // fifth wrong guess locks
        assert_eq!(a.gate(&hello("\"code\":\"ABCD2345\""), t0 + Duration::from_secs(30)), Gate::Deny(true)); // even the right code, while locked
        assert!(matches!(a.gate(&hello("\"code\":\"ABCD2345\""), t0 + Duration::from_secs(61)), Gate::Allow(Some(_))));
    }

    #[test]
    fn a_new_secret_cancels_every_old_token_and_bad_codes_are_refused_up_front() {
        let a = Auth::new(CODE, SECRET).unwrap(); let b = Auth::new("WXYZ6789", "fedcba9876543210fedcba9876543210").unwrap();
        let tok = match a.gate(&hello("\"code\":\"ABCD2345\""), Instant::now()) { Gate::Allow(Some(t)) => t, g => panic!("{g:?}") };
        assert_eq!(b.gate(&hello(&format!("\"token\":\"{tok}\"")), Instant::now()), Gate::Deny(false));
        for bad in ["", "abcd2345", "ABCD234I", "ABCD23456", "ABCD 345"] { assert!(Auth::new(bad, SECRET).is_err(), "{bad}"); }
        for bad in ["", "xyz", "0123456789abcdef0123456789abcdeg"] { assert!(Auth::new(CODE, bad).is_err(), "{bad}"); }
    }

    #[test]
    fn an_unpaired_page_gets_nothing_and_is_not_counted() {
        let l = bind(0).unwrap(); let port = l.local_addr().unwrap().port();
        let hub = Arc::new(Hub::default()); let stop = Arc::new(AtomicBool::new(false));
        let handler: Handler = Arc::new(|_: &str| Some("SECRET DATA".to_string()));
        let auth = Arc::new(Auth::new(CODE, SECRET).unwrap());
        let (h2, s2) = (hub.clone(), stop.clone());
        let th = thread::spawn(move || serve(l, h2, s2, handler, auth));
        let mut c = TcpStream::connect(("127.0.0.1", port)).unwrap();
        c.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        c.write_all(req(port, Some(ORIGIN), PATH).as_bytes()).unwrap();
        assert!(read_head(&mut c).starts_with("HTTP/1.1 101"));
        assert_eq!(hub.count(), 0);
        hub.broadcast("PUSHED"); // an unpaired page is not in the hub, so it hears nothing
        c.write_all(&masked(1, hello("\"code\":\"ZZZZ2222\"").as_bytes())).unwrap();
        let (op, p) = read_server_frame(&mut c); assert_eq!(op, 1); assert_eq!(p, b"{\"t\":\"auth\",\"ok\":false,\"locked\":false}".to_vec());
        let (op, p) = read_server_frame(&mut c); assert_eq!((op, p), (8, 1008u16.to_be_bytes().to_vec()));
        assert_eq!(hub.count(), 0);
        stop.store(true, Ordering::SeqCst); th.join().unwrap();
    }
}
