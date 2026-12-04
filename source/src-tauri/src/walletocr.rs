//! Wallet screen reader: reads the aUEC balance from Star Citizen's own screenshots (the game's screenshot key saves them to
//! <install>\<channel>\screenshots). Every mobiGlas screen shows the wallet in its bottom bar. Only that strip of the picture is
//! read, with Windows' built-in text recognition (Windows.Media.Ocr, on this PC, nothing sent anywhere), and only the first
//! money-shaped number leaves this file: the player handle printed under it is never returned or kept.
//! Read-only: the screenshots are opened for reading and never changed.

use std::path::Path;

/// The wallet strip, as fractions of a 16:9 picture (found on 2560x1440 mobiGlas screenshots: x 480-800, y 1270-1350, with room
/// for the bar to shift). Wider or narrower pictures use a 16:9 box centred in them.
pub const REGION: (f64, f64, f64, f64) = (0.10, 0.84, 0.40, 1.0);

/// The strip in pixels for a picture of `w` x `h`: (x, y, width, height).
pub fn region_px(w: u32, h: u32) -> (u32, u32, u32, u32) {
    let (wf, hf) = (w as f64, h as f64);
    let bw = (hf * 16.0 / 9.0).min(wf);
    let bh = (bw * 9.0 / 16.0).min(hf);
    let (ox, oy) = ((wf - bw) / 2.0, (hf - bh) / 2.0);
    let x0 = (ox + REGION.0 * bw).floor().max(0.0);
    let y0 = (oy + REGION.1 * bh).floor().max(0.0);
    let x1 = (ox + REGION.2 * bw).ceil().min(wf);
    let y1 = (oy + REGION.3 * bh).ceil().min(hf);
    (x0 as u32, y0 as u32, (x1 - x0).max(1.0) as u32, (y1 - y0).max(1.0) as u32)
}

/// The first money-shaped number in recognised text: digits grouped in threes by commas (or the dots or spaces OCR sometimes
/// reads instead), e.g. "¤ 1,234,567" -> 1234567. A run without grouping counts only if it follows the ¤ sign. None otherwise.
pub fn first_money(text: &str) -> Option<u64> {
    let is_sep = |x: char| matches!(x, ',' | '.' | ' ' | '\u{a0}');
    for line in text.lines() {
        let c: Vec<char> = line.chars().collect();
        let mut i = 0;
        while i < c.len() {
            if !c[i].is_ascii_digit() { i += 1; continue; }
            let start = i;
            let mut digits = String::new();
            while i < c.len() && c[i].is_ascii_digit() { digits.push(c[i]); i += 1; }
            let lead = digits.len();
            let mut groups = 0;
            // ",123" (or ".123", " 123") repeated, each exactly three digits and not followed by a fourth
            while i + 3 < c.len() && is_sep(c[i]) && c[i + 1..=i + 3].iter().all(|x| x.is_ascii_digit()) && (i + 4 >= c.len() || !c[i + 4].is_ascii_digit()) {
                for x in &c[i + 1..=i + 3] { digits.push(*x); }
                groups += 1;
                i += 4;
            }
            // a separator followed by a digit right after the number means a broken group ("1,23"): not money
            let broken = i + 1 < c.len() && is_sep(c[i]) && c[i + 1].is_ascii_digit();
            let after_sign = c[..start].iter().rev().find(|x| !x.is_whitespace()) == Some(&'¤');
            let n = digits.parse::<u64>().ok().filter(|n| *n < 1_000_000_000_000);
            if !broken && lead <= 3 && groups > 0 { if n.is_some() { return n; } }
            if !broken && groups == 0 && after_sign { if n.is_some() { return n; } }
        }
    }
    None
}

/// Whether a file is a Star Citizen screenshot in a "screenshots" folder (the only files this reader opens).
pub fn is_screenshot(p: &Path) -> bool {
    let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
    let folder = p.parent().and_then(|d| d.file_name()).and_then(|n| n.to_str()).unwrap_or("");
    let lower = name.to_ascii_lowercase();
    folder.eq_ignore_ascii_case("screenshots") && lower.starts_with("screenshot") && (lower.ends_with(".jpg") || lower.ends_with(".jpeg") || lower.ends_with(".png"))
}

/// Read the wallet from one screenshot. Ok(None) when no balance was found (not a mobiGlas screen).
#[cfg(windows)]
pub fn read_wallet(path: &Path) -> Result<Option<u64>, String> {
    use windows::core::HSTRING;
    use windows::Graphics::Imaging::{
        BitmapAlphaMode, BitmapBounds, BitmapDecoder, BitmapInterpolationMode, BitmapPixelFormat, BitmapTransform, ColorManagementMode, ExifOrientationMode,
    };
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::{FileAccessMode, StorageFile};
    use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};

    if !is_screenshot(path) { return Err("not a screenshot".into()); }
    unsafe { let _ = RoInitialize(RO_INIT_MULTITHREADED); } // already set up on this thread is fine
    let e = |x: windows::core::Error| x.message().to_string();
    let full = std::fs::canonicalize(path).map_err(|x| x.to_string())?;
    let p = full.to_string_lossy().trim_start_matches(r"\\?\").to_string();
    let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(p)).map_err(e)?.join().map_err(e)?;
    let stream = file.OpenAsync(FileAccessMode::Read).map_err(e)?.join().map_err(e)?;
    let dec = BitmapDecoder::CreateAsync(&stream).map_err(e)?.join().map_err(e)?;
    let (w, h) = (dec.PixelWidth().map_err(e)?, dec.PixelHeight().map_err(e)?);
    let (x, y, rw, rh) = region_px(w, h);
    // Enlarge 3x (OCR reads small game text better), then cut the strip out of the enlarged picture.
    let s = 3u32;
    let t = BitmapTransform::new().map_err(e)?;
    t.SetScaledWidth(w * s).map_err(e)?;
    t.SetScaledHeight(h * s).map_err(e)?;
    t.SetInterpolationMode(BitmapInterpolationMode::Fant).map_err(e)?;
    t.SetBounds(BitmapBounds { X: x * s, Y: y * s, Width: rw * s, Height: rh * s }).map_err(e)?;
    let bmp = dec
        .GetSoftwareBitmapTransformedAsync(BitmapPixelFormat::Bgra8, BitmapAlphaMode::Premultiplied, &t, ExifOrientationMode::IgnoreExifOrientation, ColorManagementMode::DoNotColorManage)
        .map_err(e)?
        .join()
        .map_err(e)?;
    let engine = OcrEngine::TryCreateFromUserProfileLanguages().map_err(e)?;
    let res = engine.RecognizeAsync(&bmp).map_err(e)?.join().map_err(e)?;
    let mut text = String::new();
    for line in res.Lines().map_err(e)? { text.push_str(&line.Text().map_err(e)?.to_string_lossy()); text.push('\n'); }
    Ok(first_money(&text))
}

#[cfg(not(windows))]
pub fn read_wallet(_path: &Path) -> Result<Option<u64>, String> { Err("the wallet reader works on Windows only".into()) }

/// The mobiGlas right-hand panel (contract details, reputation career, ...) in the centred 16:9 box. It stops above the
/// bottom bar, so the player's handle under the wallet is never read.
pub const PANEL: (f64, f64, f64, f64) = (0.33, 0.06, 0.96, 0.86);
/// The list on the left of mobiGlas › Contracts (one row per offer or accepted contract). Read on its own so both areas keep
/// the larger enlargement the small text needs.
pub const LIST: (f64, f64, f64, f64) = (0.06, 0.15, 0.33, 0.86);

/// One line of text the reader found: position and size as fractions of the 16:9 box.
#[derive(serde::Serialize, Clone, Debug, PartialEq)]
pub struct Line { pub t: String, pub x: f64, pub y: f64, pub w: f64, pub h: f64, pub g: f64 }

/// How green the brightest-green row just above a label is (0..1): the progress bar over a reputation rank tile. Pixels are
/// BGRA rows of `w`. Looks `depth` rows up from `top` across `cx ± half`.
pub fn green_above(px: &[u8], w: u32, h: u32, cx: f64, top: f64, half: f64, depth: f64) -> f64 {
    let (w, h) = (w as i64, h as i64);
    let x0 = ((cx - half).floor() as i64).clamp(0, w - 1);
    let x1 = ((cx + half).ceil() as i64).clamp(0, w - 1);
    let mut best = 0.0f64;
    let mut dy = 3i64;
    while (dy as f64) <= depth {
        let y = top.floor() as i64 - dy;
        dy += 1;
        if y < 0 || y >= h || x1 <= x0 { continue; }
        let mut n = 0u32;
        for x in x0..=x1 {
            let i = ((y * w + x) * 4) as usize;
            if i + 2 >= px.len() { break; }
            let (b, g, r) = (px[i] as i32, px[i + 1] as i32, px[i + 2] as i32);
            if g > 140 && g > r + 40 && g > b - 10 { n += 1; }
        }
        best = best.max(n as f64 / (x1 - x0 + 1) as f64);
    }
    best
}

/// The panel area in pixels for a screenshot of this size: (x, y, width, height) plus the box (ox, oy, bw, bh).
pub fn panel_px(w: u32, h: u32) -> ((u32, u32, u32, u32), (f64, f64, f64, f64)) { area_px(w, h, PANEL) }

/// Any area (fractions of the 16:9 box) in pixels for a screenshot of this size, plus the box (ox, oy, bw, bh).
pub fn area_px(w: u32, h: u32, r: (f64, f64, f64, f64)) -> ((u32, u32, u32, u32), (f64, f64, f64, f64)) {
    let (wf, hf) = (w as f64, h as f64);
    let bw = wf.min(hf * 16.0 / 9.0);
    let bh = bw * 9.0 / 16.0;
    let (ox, oy) = ((wf - bw) / 2.0, (hf - bh) / 2.0);
    let x0 = (ox + r.0 * bw).floor().max(0.0);
    let y0 = (oy + r.1 * bh).floor().max(0.0);
    let x1 = (ox + r.2 * bw).ceil().min(wf);
    let y1 = (oy + r.3 * bh).ceil().min(hf);
    ((x0 as u32, y0 as u32, (x1 - x0).max(1.0) as u32, (y1 - y0).max(1.0) as u32), (ox, oy, bw, bh))
}

/// Read the text lines of the mobiGlas panel and of the contract list beside it (the list's lines have x below 0.33). Only for
/// the reader's parsers in the app; nothing here is stored.
#[cfg(windows)]
pub fn read_panel(path: &Path) -> Result<Vec<Line>, String> {
    let mut out = read_region(path, PANEL)?;
    out.extend(read_region(path, LIST).unwrap_or_default());
    Ok(out)
}

#[cfg(windows)]
fn read_region(path: &Path, region: (f64, f64, f64, f64)) -> Result<Vec<Line>, String> {
    use windows::core::HSTRING;
    use windows::Graphics::Imaging::{
        BitmapAlphaMode, BitmapBounds, BitmapDecoder, BitmapInterpolationMode, BitmapPixelFormat, BitmapTransform, ColorManagementMode, ExifOrientationMode,
    };
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::{FileAccessMode, StorageFile};
    use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};

    if !is_screenshot(path) { return Err("not a screenshot".into()); }
    unsafe { let _ = RoInitialize(RO_INIT_MULTITHREADED); }
    let e = |x: windows::core::Error| x.message().to_string();
    let full = std::fs::canonicalize(path).map_err(|x| x.to_string())?;
    let p = full.to_string_lossy().trim_start_matches(r"\\?\").to_string();
    let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(p)).map_err(e)?.join().map_err(e)?;
    let stream = file.OpenAsync(FileAccessMode::Read).map_err(e)?.join().map_err(e)?;
    let dec = BitmapDecoder::CreateAsync(&stream).map_err(e)?.join().map_err(e)?;
    let (w, h) = (dec.PixelWidth().map_err(e)?, dec.PixelHeight().map_err(e)?);
    let ((x, y, rw, rh), (ox, oy, bw, bh)) = area_px(w, h, region);
    // Enlarge as far as the OCR engine allows (up to 2x): the detail text is small.
    let max = OcrEngine::MaxImageDimension().map_err(e)? as f64;
    let s = (max / (rw.max(rh) as f64)).min(2.0).max(1.0);
    let (sw, sh) = (((w as f64) * s).round() as u32, ((h as f64) * s).round() as u32);
    let t = BitmapTransform::new().map_err(e)?;
    t.SetScaledWidth(sw).map_err(e)?;
    t.SetScaledHeight(sh).map_err(e)?;
    t.SetInterpolationMode(BitmapInterpolationMode::Fant).map_err(e)?;
    let (bx, by) = (((x as f64) * s).floor() as u32, ((y as f64) * s).floor() as u32);
    let bwid = (((rw as f64) * s).floor() as u32).min(sw.saturating_sub(bx)).min(max as u32);
    let bhei = (((rh as f64) * s).floor() as u32).min(sh.saturating_sub(by)).min(max as u32);
    t.SetBounds(BitmapBounds { X: bx, Y: by, Width: bwid, Height: bhei }).map_err(e)?;
    let bmp = dec
        .GetSoftwareBitmapTransformedAsync(BitmapPixelFormat::Bgra8, BitmapAlphaMode::Premultiplied, &t, ExifOrientationMode::IgnoreExifOrientation, ColorManagementMode::DoNotColorManage)
        .map_err(e)?
        .join()
        .map_err(e)?;
    let engine = OcrEngine::TryCreateFromUserProfileLanguages().map_err(e)?;
    let res = engine.RecognizeAsync(&bmp).map_err(e)?.join().map_err(e)?;
    // The whole picture's pixels, for the green bars over reputation rank tiles.
    let full = dec
        .GetPixelDataTransformedAsync(BitmapPixelFormat::Bgra8, BitmapAlphaMode::Ignore, &BitmapTransform::new().map_err(e)?, ExifOrientationMode::IgnoreExifOrientation, ColorManagementMode::DoNotColorManage)
        .map_err(e)?
        .join()
        .map_err(e)?
        .DetachPixelData()
        .map_err(e)?;
    let mut out = Vec::new();
    for line in res.Lines().map_err(e)? {
        let (mut x0, mut y0, mut x1, mut y1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
        for word in line.Words().map_err(e)? {
            let r = word.BoundingRect().map_err(e)?;
            x0 = x0.min(r.X as f64); y0 = y0.min(r.Y as f64);
            x1 = x1.max((r.X + r.Width) as f64); y1 = y1.max((r.Y + r.Height) as f64);
        }
        if x0 == f64::MAX { continue; }
        let fx = |px: f64| ((px / s) + x as f64 - ox) / bw;
        let fy = |py: f64| ((py / s) + y as f64 - oy) / bh;
        let (lx, ly, lw) = (fx(x0), fy(y0), fx(x1) - fx(x0));
        let g = green_above(&full, w, h, ox + (lx + lw / 2.0) * bw, oy + ly * bh, 0.055 * bw, 0.05 * bh);
        out.push(Line { t: line.Text().map_err(e)?.to_string_lossy(), x: lx, y: ly, w: lw, h: fy(y1) - fy(y0), g });
    }
    Ok(out)
}

#[cfg(not(windows))]
pub fn read_panel(_path: &Path) -> Result<Vec<Line>, String> { Err("the screenshot reader works on Windows only".into()) }

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn money_is_the_first_grouped_number_and_nothing_else() {
        assert_eq!(first_money("¤ 1,234,567\nSomePilot"), Some(1_234_567));
        assert_eq!(first_money("x 12.500\nHOME"), Some(12_500));
        assert_eq!(first_money("¤ 950"), Some(950));
        assert_eq!(first_money("Pilot2024 HOME"), None);
        assert_eq!(first_money("CONTRACTS 3 MAPS"), None);
        assert_eq!(first_money("¤ 1,23"), None);
        assert_eq!(first_money("¤ 45,000,000 extra 7,000"), Some(45_000_000));
    }

    #[test]
    fn region_is_the_wallet_strip_on_16_9_and_centred_on_wider_screens() {
        let (x, y, w, h) = region_px(2560, 1440);
        assert!(x <= 480 && x + w >= 800 && y <= 1270 && y + h >= 1350, "{x} {y} {w} {h}");
        let (x2, _, _, _) = region_px(3440, 1440); // ultrawide: same strip shifted by the side margin
        assert_eq!(x2, x + 440);
        let (_, y3, _, h3) = region_px(1920, 1080);
        assert!(y3 + h3 <= 1080);
        // 23 Nov: a smaller mobiGlas put the wallet at y 1384 of 1440 (0.961); the strip reaches the bottom edge.
        assert!(y + h >= 1430, "{}", y + h);
    }

    #[test]
    fn panel_is_right_of_the_list_and_above_the_bottom_bar() {
        let ((x, y, w, h), (ox, _, bw, bh)) = panel_px(2560, 1440);
        assert_eq!((ox, bw, bh), (0.0, 2560.0, 1440.0));
        assert!(x >= 840 && x <= 850 && y <= 90 && x + w >= 2450, "{x} {y} {w} {h}");
        assert!(y + h <= 1240, "must stop above the wallet bar (handle line): {}", y + h);
        let ((x2, _, w2, _), _) = panel_px(3440, 1440);
        assert_eq!((x2, w2), (x + 440, w));
    }

    #[test]
    fn contract_list_is_left_of_the_panel_and_above_the_bottom_bar() {
        let ((lx, ly, lw, lh), _) = area_px(2560, 1440, LIST);
        let ((px, _, _, _), _) = panel_px(2560, 1440);
        assert!(lx >= 150 && lx + lw <= px + 1 && ly >= 200 && ly + lh <= 1240, "{lx} {ly} {lw} {lh}");
    }

    #[test]
    fn green_bar_above_a_label_is_measured_and_grey_is_not() {
        let (w, h) = (100u32, 60u32);
        let mut px = vec![20u8; (w * h * 4) as usize];
        let put = |px: &mut Vec<u8>, x: u32, y: u32, bgr: (u8, u8, u8)| { let i = ((y * w + x) * 4) as usize; px[i] = bgr.0; px[i + 1] = bgr.1; px[i + 2] = bgr.2; };
        for x in 20..80 { put(&mut px, x, 30, (120, 210, 90)); } // green bar (B,G,R) at row 30, x 20..79
        for x in 20..80 { put(&mut px, x, 50, (200, 200, 200)); } // grey bar elsewhere
        let g = green_above(&px, w, h, 50.0, 36.0, 30.0, 10.0);
        assert!(g > 0.95, "{g}");
        assert_eq!(green_above(&px, w, h, 50.0, 56.0, 30.0, 5.0), 0.0);
        assert_eq!(green_above(&px, w, h, 50.0, 2.0, 30.0, 10.0), 0.0); // near the top edge: nothing to read, no panic
    }

    #[test]
    fn only_screenshots_in_a_screenshots_folder_are_opened() {
        assert!(is_screenshot(&PathBuf::from("C:/Games/StarCitizen/LIVE/screenshots/ScreenShot-2026-11-21_12-00-00-123.jpg")));
        assert!(!is_screenshot(&PathBuf::from("C:/Users/me/Pictures/ScreenShot-1.jpg")));
        assert!(!is_screenshot(&PathBuf::from("C:/Games/StarCitizen/LIVE/screenshots/notes.txt")));
    }
}
