// Read-only reader for the player's own Star Citizen Data.p4k (the ZIP64-style "v1" layout), written for this app.
// It is a port of the layout facts in tools/p4k/reader.js (which the extractor uses): central directory found through the
// ZIP64 end records, entries stored (method 0) or Zstandard (method 100), an entry whose local header starts PK\x03\x14 is
// AES-128-CBC encrypted (zero IV, after compression) with the published CryEngine key (not a secret), and every file is
// checked against the CRC32C in the directory.
// Safety: opens one fixed file name (Data.p4k) read-only inside a Star Citizen channel folder, and extracts ONLY the
// names in ALLOWED. It writes nothing and makes no network request.
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;

pub const KEY: [u8; 16] = [0x5e, 0x7a, 0x20, 0x02, 0x30, 0x2e, 0xeb, 0x1a, 0x3b, 0xb6, 0x17, 0xc3, 0x0f, 0xde, 0x1e, 0x47];
/// The only entries this app may extract (lower case, forward slashes).
pub const ALLOWED: [&str; 1] = ["data/localization/english/global.ini"];
const CHANNELS: [&str; 5] = ["LIVE", "PTU", "EPTU", "HOTFIX", "TECH-PREVIEW"];

const SIG_EOCD: u32 = 0x0605_4b50;
const SIG_LOC64: u32 = 0x0706_4b50;
const SIG_EOCD64: u32 = 0x0606_4b50;
const SIG_CD: u32 = 0x0201_4b50;
const SIG_LOCAL: u32 = 0x0403_4b50;
const SIG_LOCAL_ENC: u32 = 0x1403_4b50;
const SENT: u32 = 0xffff_ffff;
const MAX_CD_BYTES: u64 = 1_500_000_000;
const MAX_FILE: u64 = 256 * 1024 * 1024;
const CHUNK: u64 = 4 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq)]
pub struct Entry { pub name: String, pub method: u16, pub crc: u32, pub csize: u64, pub usize: u64, pub off: u64 }

fn u16le(b: &[u8], i: usize) -> u16 { u16::from_le_bytes([b[i], b[i + 1]]) }
fn u32le(b: &[u8], i: usize) -> u32 { u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]]) }
fn u64le(b: &[u8], i: usize) -> u64 { let mut a = [0u8; 8]; a.copy_from_slice(&b[i..i + 8]); u64::from_le_bytes(a) }

fn norm(name: &str) -> String { name.replace('\\', "/").to_ascii_lowercase() }

/// CRC32C (Castagnoli). crc32c(b"123456789") is 0xe3069283.
pub fn crc32c(data: &[u8]) -> u32 {
    let mut table = [0u32; 256];
    for (i, t) in table.iter_mut().enumerate() {
        let mut c = i as u32;
        for _ in 0..8 { c = if c & 1 != 0 { (c >> 1) ^ 0x82f6_3b78 } else { c >> 1 }; }
        *t = c;
    }
    let mut c = !0u32;
    for &b in data { c = table[((c ^ b as u32) & 255) as usize] ^ (c >> 8); }
    !c
}

fn read_at(f: &mut File, pos: u64, len: usize) -> Result<Vec<u8>, String> {
    f.seek(SeekFrom::Start(pos)).map_err(|e| format!("Could not read Data.p4k: {e}"))?;
    let mut v = vec![0u8; len];
    f.read_exact(&mut v).map_err(|e| format!("Unexpected end of Data.p4k at {pos}: {e}"))?;
    Ok(v)
}

/// (entry count, directory offset, directory size)
pub fn locate_cd(f: &mut File, size: u64) -> Result<(u64, u64, u64), String> {
    let t = size.min(65536) as usize;
    let tail = read_at(f, size - t as u64, t)?;
    let from = t.saturating_sub(175);
    if tail[from..].windows(4).any(|w| w == b"JiJi") { return Err("This looks like the newer \"v2\" Data.p4k layout, which this app does not read yet.".into()); }
    let mut eocd = None;
    if t >= 22 { for i in (0..=t - 22).rev() { if u32le(&tail, i) == SIG_EOCD { eocd = Some(i); break; } } }
    let eocd = eocd.ok_or("No ZIP end record found. This is not a Data.p4k layout the app knows.")?;
    let (mut total, cd_size, cd_off) = (u16le(&tail, eocd + 10) as u64, u32le(&tail, eocd + 12), u32le(&tail, eocd + 16));
    if total == 0xffff || cd_size == SENT || cd_off == SENT {
        if eocd < 20 || u32le(&tail, eocd - 20) != SIG_LOC64 { return Err("ZIP64 locator missing.".into()); }
        let z64 = u64le(&tail, eocd - 20 + 8);
        let z = read_at(f, z64, 56)?;
        if u32le(&z, 0) != SIG_EOCD64 { return Err("ZIP64 end record missing.".into()); }
        total = u64le(&z, 32);
        let (s, o) = (u64le(&z, 40), u64le(&z, 48));
        if s > MAX_CD_BYTES || o + s > size { return Err("Central directory size looks wrong.".into()); }
        return Ok((total, o, s));
    }
    let (s, o) = (cd_size as u64, cd_off as u64);
    if s > MAX_CD_BYTES || o + s > size { return Err("Central directory size looks wrong.".into()); }
    Ok((total, o, s))
}

/// Walk the directory once and return the entries whose normalised names are in `wanted`. Memory stays small: the directory is read in chunks.
pub fn scan_cd(f: &mut File, total: u64, cd_off: u64, cd_size: u64, wanted: &[String]) -> Result<(Vec<Entry>, u64), String> {
    let end = cd_off + cd_size;
    let (mut next, mut buf, mut p) = (cd_off, Vec::<u8>::new(), 0usize);
    let mut found = Vec::new();
    let mut seen = 0u64;
    let fill = |f: &mut File, buf: &mut Vec<u8>, p: &mut usize, next: &mut u64, need: usize| -> Result<(), String> {
        if buf.len() - *p >= need { return Ok(()); }
        buf.drain(..*p); *p = 0;
        while buf.len() < need {
            if *next >= end { return Err("Directory ended early.".into()); }
            let n = CHUNK.min(end - *next) as usize;
            let part = read_at(f, *next, n)?;
            buf.extend_from_slice(&part); *next += n as u64;
        }
        Ok(())
    };
    for i in 0..total {
        fill(f, &mut buf, &mut p, &mut next, 46)?;
        if u32le(&buf, p) != SIG_CD { return Err(format!("Bad directory entry {i}.")); }
        let (nl, el, cl) = (u16le(&buf, p + 28) as usize, u16le(&buf, p + 30) as usize, u16le(&buf, p + 32) as usize);
        let need = 46 + nl + el + cl;
        fill(f, &mut buf, &mut p, &mut next, need)?;
        seen += 1;
        let name = norm(&String::from_utf8_lossy(&buf[p + 46..p + 46 + nl]));
        if wanted.iter().any(|w| *w == name) {
            let method = u16le(&buf, p + 10);
            let crc = u32le(&buf, p + 16);
            let (mut csize, mut usize_, mut off) = (u32le(&buf, p + 20) as u64, u32le(&buf, p + 24) as u64, u32le(&buf, p + 42) as u64);
            let (mut q, qe) = (p + 46 + nl, p + 46 + nl + el);
            while q + 4 <= qe {
                let (id, len) = (u16le(&buf, q), u16le(&buf, q + 2) as usize);
                if id == 1 {
                    let mut r = q + 4;
                    let mut take = || -> Option<u64> { if r + 8 > qe { None } else { let v = u64le(&buf, r); r += 8; Some(v) } };
                    if usize_ == SENT as u64 { usize_ = take().ok_or("Bad ZIP64 extra field.")?; }
                    if csize == SENT as u64 { csize = take().ok_or("Bad ZIP64 extra field.")?; }
                    if off == SENT as u64 { off = take().ok_or("Bad ZIP64 extra field.")?; }
                    break;
                }
                q += 4 + len;
            }
            found.push(Entry { name, method, crc, csize, usize: usize_, off });
            if found.len() == wanted.len() { break; }
        }
        p += need;
    }
    Ok((found, seen))
}

#[cfg(not(p4k_stub))]
fn decrypt(data: &mut [u8]) {
    use cbc::cipher::{block_padding::NoPadding, BlockDecryptMut, KeyIvInit};
    let n = data.len() - data.len() % 16;
    let dec = cbc::Decryptor::<aes::Aes128>::new(&KEY.into(), &[0u8; 16].into());
    let _ = dec.decrypt_padded_mut::<NoPadding>(&mut data[..n]);
}
#[cfg(p4k_stub)]
fn decrypt(_data: &mut [u8]) { panic!("stub: no AES in this build"); }

/// Length in bytes of the Zstandard frame starting at buf[0].
pub fn zstd_frame_len(buf: &[u8]) -> Result<usize, String> {
    if buf.len() < 6 || u32le(buf, 0) != 0xfd2f_b528 { return Err("Not a zstd frame.".into()); }
    let mut p = 4usize;
    let fhd = buf[p]; p += 1;
    let single = (fhd >> 5) & 1; let checksum = (fhd >> 2) & 1;
    if single == 0 { p += 1; }
    p += [0usize, 1, 2, 4][(fhd & 3) as usize];
    p += match fhd >> 6 { 0 => if single == 1 { 1 } else { 0 }, 1 => 2, 2 => 4, _ => 8 };
    loop {
        if p + 3 > buf.len() { return Err("Truncated zstd frame.".into()); }
        let h = buf[p] as u32 | (buf[p + 1] as u32) << 8 | (buf[p + 2] as u32) << 16;
        let (last, typ, size) = (h & 1, (h >> 1) & 3, (h >> 3) as usize);
        if typ == 3 { return Err("Bad zstd block.".into()); }
        p += 3 + if typ == 1 { 1 } else { size };
        if p > buf.len() { return Err("Truncated zstd frame.".into()); }
        if last == 1 { break; }
    }
    if checksum == 1 { p += 4; }
    if p > buf.len() { return Err("Truncated zstd frame.".into()); }
    Ok(p)
}

#[cfg(not(p4k_stub))]
fn zstd_one(frame: &[u8], out: &mut Vec<u8>) -> Result<(), String> {
    let mut d = ruzstd::StreamingDecoder::new(frame).map_err(|e| format!("zstd: {e}"))?;
    d.read_to_end(out).map_err(|e| format!("zstd: {e}"))?;
    Ok(())
}
#[cfg(p4k_stub)]
fn zstd_one(_frame: &[u8], _out: &mut Vec<u8>) -> Result<(), String> { panic!("stub: no zstd in this build"); }

/// Decompress one or more Zstandard frames, ignoring zero padding after them.
pub fn unzstd(buf: &[u8]) -> Result<Vec<u8>, String> {
    let (mut out, mut p) = (Vec::new(), 0usize);
    while p < buf.len() {
        let r = &buf[p..];
        if r.len() >= 4 && u32le(r, 0) == 0xfd2f_b528 { let n = zstd_frame_len(r)?; zstd_one(&r[..n], &mut out)?; p += n; }
        else if r.len() >= 8 && (u32le(r, 0) & 0xffff_fff0) == 0x184d_2a50 { p += 8 + u32le(r, 4) as usize; }
        else if r.iter().all(|&b| b == 0) { break; }
        else { return Err("Unexpected bytes after zstd data.".into()); }
    }
    Ok(out)
}

pub fn read_entry(f: &mut File, e: &Entry) -> Result<Vec<u8>, String> {
    if e.csize > MAX_FILE || e.usize > MAX_FILE { return Err(format!("{} is larger than this app will read.", e.name)); }
    let h = read_at(f, e.off, 30)?;
    let sig = u32le(&h, 0);
    if sig != SIG_LOCAL && sig != SIG_LOCAL_ENC { return Err(format!("Bad local header for {}.", e.name)); }
    let start = e.off + 30 + u16le(&h, 26) as u64 + u16le(&h, 28) as u64;
    let mut data = read_at(f, start, e.csize as usize)?;
    if sig == SIG_LOCAL_ENC { decrypt(&mut data); }
    let out = match e.method {
        0 => { data.truncate(e.usize as usize); data }
        100 => unzstd(&data)?,
        m => return Err(format!("Unsupported compression method {m} for {}.", e.name)),
    };
    if out.len() as u64 != e.usize { return Err(format!("Size mismatch for {}: expected {}, got {}.", e.name, e.usize, out.len())); }
    if e.crc != 0 && crc32c(&out) != e.crc { return Err(format!("CRC mismatch for {}.", e.name)); }
    Ok(out)
}

/// `<...>\StarCitizen\<CHANNEL>` as the launcher reports it, checked so the window cannot point this code anywhere else.
pub fn channel_dir(dir: &str, channel: &str) -> Result<PathBuf, String> {
    let ch = channel.to_ascii_uppercase();
    if !CHANNELS.contains(&ch.as_str()) { return Err("Unknown channel.".into()); }
    let d = dir.trim().trim_end_matches(['\\', '/']).replace('/', "\\");
    let parts: Vec<&str> = d.split('\\').collect();
    let ok_drive = d.len() > 3 && d.as_bytes()[1] == b':' && d.as_bytes()[2] == b'\\' && d.as_bytes()[0].is_ascii_alphabetic();
    if !ok_drive || parts.iter().any(|x| x.is_empty() || *x == "." || *x == "..") || parts.len() < 3 { return Err("That is not a Star Citizen install folder.".into()); }
    let n = parts.len();
    if !parts[n - 1].eq_ignore_ascii_case(&ch) || !parts[n - 2].eq_ignore_ascii_case("StarCitizen") { return Err("That folder is not <...>\\StarCitizen\\<channel>.".into()); }
    Ok(PathBuf::from(d))
}

pub fn p4k_path(dir: &str, channel: &str) -> Result<PathBuf, String> { Ok(channel_dir(dir, channel)?.join("Data.p4k")) }

#[derive(serde::Serialize)]
pub struct Probe { pub channel: String, pub entry: String, pub bytes: u64, pub lines: u64, pub entries_scanned: u64, pub millis: u128 }

/// Extract an allowed entry from the player's own Data.p4k, verify its CRC, and return the bytes.
pub fn extract(dir: &str, channel: &str, name: &str) -> Result<(Vec<u8>, u64), String> {
    let want = norm(name);
    if !ALLOWED.contains(&want.as_str()) { return Err("That file is not on the list this app may read.".into()); }
    let path = p4k_path(dir, channel)?;
    let mut f = File::open(&path).map_err(|e| format!("Could not open Data.p4k ({e}). Is the game installed there?"))?;
    let size = f.metadata().map_err(|e| e.to_string())?.len();
    let (total, off, sz) = locate_cd(&mut f, size)?;
    let (found, seen) = scan_cd(&mut f, total, off, sz, &[want.clone()])?;
    let e = found.first().ok_or_else(|| format!("{name} is not in this Data.p4k."))?;
    Ok((read_entry(&mut f, e)?, seen))
}

/// A check the player can run: can this app read the game's own English text file from this install?
pub fn probe(dir: &str, channel: &str) -> Result<Probe, String> {
    let t = std::time::Instant::now();
    let (bytes, seen) = extract(dir, channel, ALLOWED[0])?;
    Ok(Probe { channel: channel.to_ascii_uppercase(), entry: ALLOWED[0].to_string(), bytes: bytes.len() as u64, lines: bytes.iter().filter(|&&b| b == b'\n').count() as u64, entries_scanned: seen, millis: t.elapsed().as_millis() })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn le16(v: u16) -> [u8; 2] { v.to_le_bytes() }
    fn le32(v: u32) -> [u8; 4] { v.to_le_bytes() }
    fn le64(v: u64) -> [u8; 8] { v.to_le_bytes() }

    /// Build a tiny stored (method 0) ZIP64-style archive: local entries, central directory, ZIP64 end records, trailing zero padding.
    fn build(files: &[(&str, &[u8])], zip64_extra: bool) -> Vec<u8> {
        let mut out = Vec::new(); let mut cd = Vec::new();
        for (name, data) in files {
            let off = out.len() as u64;
            out.extend(le32(SIG_LOCAL)); out.extend([0u8; 22]); out.extend(le16(name.len() as u16)); out.extend(le16(0)); out.extend(name.as_bytes()); out.extend(*data);
            cd.extend(le32(SIG_CD)); cd.extend([0u8; 6]); cd.extend(le16(0)); cd.extend([0u8; 4]);
            cd.extend(le32(crc32c(data)));
            if zip64_extra { cd.extend(le32(SENT)); cd.extend(le32(SENT)); } else { cd.extend(le32(data.len() as u32)); cd.extend(le32(data.len() as u32)); }
            cd.extend(le16(name.len() as u16)); cd.extend(le16(if zip64_extra { 28 } else { 0 })); cd.extend(le16(0)); cd.extend([0u8; 8]);
            cd.extend(le32(if zip64_extra { SENT } else { off as u32 }));
            cd.extend(name.as_bytes());
            if zip64_extra { cd.extend(le16(1)); cd.extend(le16(24)); cd.extend(le64(data.len() as u64)); cd.extend(le64(data.len() as u64)); cd.extend(le64(off)); }
        }
        let cd_off = out.len() as u64; let cd_len = cd.len() as u64;
        out.extend(cd);
        let z64_off = out.len() as u64;
        out.extend(le32(SIG_EOCD64)); out.extend(le64(44)); out.extend([0u8; 12]); out.extend(le64(files.len() as u64)); out.extend(le64(files.len() as u64)); out.extend(le64(cd_len)); out.extend(le64(cd_off));
        out.extend(le32(SIG_LOC64)); out.extend(le32(0)); out.extend(le64(z64_off)); out.extend(le32(1));
        out.extend(le32(SIG_EOCD)); out.extend([0u8; 4]); out.extend(le16(0xffff)); out.extend(le16(0xffff)); out.extend(le32(SENT)); out.extend(le32(SENT)); out.extend(le16(0));
        out.extend(vec![0u8; 100]);
        out
    }
    fn tmp(name: &str, bytes: &[u8]) -> File {
        let p = std::env::temp_dir().join(format!("p4k-test-{}-{name}", std::process::id()));
        File::create(&p).unwrap().write_all(bytes).unwrap();
        File::open(p).unwrap()
    }

    #[test]
    fn crc_and_zstd_frame_length() {
        assert_eq!(crc32c(b"123456789"), 0xe306_9283);
        // 28 b5 2f fd, descriptor 0x20 (single segment, 1-byte content size), size 0, one last raw block of 0 bytes
        assert_eq!(zstd_frame_len(&[0x28, 0xb5, 0x2f, 0xfd, 0x20, 0x00, 0x01, 0x00, 0x00]).unwrap(), 9);
        assert!(zstd_frame_len(b"nope!!").is_err());
        assert!(zstd_frame_len(&[0x28, 0xb5, 0x2f, 0xfd, 0x20, 0x00, 0x01]).is_err());
    }

    #[test]
    fn finds_and_reads_a_stored_entry_with_zip64_fields() {
        let ini = b"a=1\r\nb=two\r\n".to_vec();
        for z in [true, false] {
            let arc = build(&[("Data\\Other.bin", b"xx"), ("Data\\Localization\\English\\global.ini", &ini), ("Data\\Z.bin", b"z")], z);
            let mut f = tmp(&format!("a{z}"), &arc);
            let (total, off, sz) = locate_cd(&mut f, arc.len() as u64).unwrap();
            assert_eq!(total, 3);
            let (found, seen) = scan_cd(&mut f, total, off, sz, &[ALLOWED[0].to_string()]).unwrap();
            assert_eq!(found.len(), 1); assert_eq!(seen, 2); // stops once found
            assert_eq!(read_entry(&mut f, &found[0]).unwrap(), ini);
        }
    }

    #[test]
    fn rejects_a_bad_checksum_and_missing_entries() {
        let ini = b"a=1\r\n".to_vec();
        let mut arc = build(&[("Data/Localization/english/global.ini", &ini)], true);
        let pos = arc.windows(5).position(|w| w == b"a=1\r\n").unwrap();
        arc[pos] = b'X';
        let mut f = tmp("bad", &arc);
        let (t, o, s) = locate_cd(&mut f, arc.len() as u64).unwrap();
        let (found, _) = scan_cd(&mut f, t, o, s, &[ALLOWED[0].to_string()]).unwrap();
        assert!(read_entry(&mut f, &found[0]).unwrap_err().contains("CRC mismatch"));
        let none = build(&[("Data/x.bin", b"1")], true);
        let mut g = tmp("none", &none);
        let (t, o, s) = locate_cd(&mut g, none.len() as u64).unwrap();
        assert!(scan_cd(&mut g, t, o, s, &[ALLOWED[0].to_string()]).unwrap().0.is_empty());
    }

    #[test]
    fn rejects_other_layouts_and_paths() {
        let mut f = tmp("junk", &vec![7u8; 500]);
        assert!(locate_cd(&mut f, 500).is_err());
        let mut v2 = vec![0u8; 400]; v2.extend(b"JiJi"); v2.extend(vec![0u8; 60]);
        assert!(locate_cd(&mut tmp("v2", &v2), v2.len() as u64).unwrap_err().contains("v2"));
        assert!(extract("C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE", "LIVE", "Data/Game2.dcb").unwrap_err().contains("not on the list"));
        let ok = p4k_path("C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE\\", "live").unwrap();
        assert_eq!(ok.to_string_lossy().replace('/', "\\"), "C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE\\Data.p4k");
        assert!(p4k_path("D:/Games/StarCitizen/PTU", "ptu").is_ok());
        for bad in ["LIVE", "C:\\LIVE", "C:\\Windows\\LIVE", "C:\\StarCitizen\\..\\LIVE", "\\\\server\\x\\StarCitizen\\LIVE", "C:\\StarCitizen\\PTU"] { assert!(p4k_path(bad, "LIVE").is_err(), "{bad}"); }
        assert!(p4k_path("C:\\a\\StarCitizen\\LIVE", "BOGUS").is_err());
    }
}
