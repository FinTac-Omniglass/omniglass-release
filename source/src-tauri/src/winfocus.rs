// Window focus for the in-game overlay. Star Citizen runs Borderless Windowed, which sits on the desktop compositor, so the overlay can stay on
// top, but two things go wrong without help: the game's window can climb above the overlay when it gains focus, and the overlay's search box
// can leave the keyboard stranded on the overlay after it closes. This module fixes both using ordinary window calls on OUR OWN window and on
// the window that had the keyboard. It reads no game memory, injects nothing and sends no input.
//   * The overlay gets WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, so showing or clicking it never steals focus. NOACTIVATE is lifted only while the
//     search box is open (it needs the keyboard) and put back when it closes.
//   * A foreground-change listener (SetWinEventHook, EVENT_SYSTEM_FOREGROUND) re-asserts HWND_TOPMOST on the overlay whenever
//     StarCitizen.exe becomes the foreground window. SetWindowPos with SWP_NOACTIVATE never takes focus.
//   * Before the search box takes the keyboard the window that had it is remembered; closing the search puts the keyboard straight back there.
use std::sync::atomic::{AtomicIsize, Ordering};

/// The window that had the keyboard before the overlay search took it (0 = none).
static PREV: AtomicIsize = AtomicIsize::new(0);
/// The overlay's own window handle (0 = not set yet).
static OVERLAY: AtomicIsize = AtomicIsize::new(0);

/// Remember `fg` as the window to hand the keyboard back to. None (our own window, or nothing) keeps what is already remembered.
fn remember(fg: Option<isize>) { if let Some(h) = fg { if h != 0 { PREV.store(h, Ordering::SeqCst); } } }
/// Take the remembered window (and forget it).
fn take() -> Option<isize> { match PREV.swap(0, Ordering::SeqCst) { 0 => None, h => Some(h) } }

/// Call when a hotkey is pressed, before the overlay can take the keyboard.
pub fn remember_foreground() { remember(sys::foreground_foreign()); }
/// Put the keyboard back on the window that had it. False when there is none (or it has gone), so the caller can fall back.
pub fn restore_foreground() -> bool { match take() { Some(h) => sys::restore(h), None => false } }
/// Forget the remembered window without using it (the player clicked another program on purpose).
pub fn forget_foreground() { let _ = take(); }

/// Bring our own window in front of the game and give it the keyboard (F5). False-safe: if Windows refuses, the window still shows.
pub fn bring_to_front(hwnd: isize) { sys::bring_to_front(hwnd); }

/// Watch the keyboard for the OmniGlass keys while Star Citizen has the keyboard (F3, F5 to F8), the way Arkanis Overlay does: a game can
/// keep ordinary hotkeys from arriving, a low-level keyboard watch still sees them. The watch only reads which key went down, always passes
/// the key on unchanged, and calls `on_key` with the key code on its own thread (never inside the watch, so typing is never slowed).
/// A second listener takes raw keyboard input in the background, for when the game blocks hotkeys or Windows drops the watch;
/// `on_key` gets "game" (watch) or "raw" (raw input) as the second value.
pub fn start_key_watch(on_key: impl Fn(u32, &'static str) + Send + 'static) { sys::start_key_watch(Box::new(on_key)); }
/// Key codes the watch reacts to.
pub const VK_F3: u32 = 0x72; pub const VK_F5: u32 = 0x74; pub const VK_F6: u32 = 0x75; pub const VK_F7: u32 = 0x76; pub const VK_F8: u32 = 0x77;
pub fn watched(vk: u32) -> bool { matches!(vk, VK_F3 | VK_F5 | VK_F6 | VK_F7 | VK_F8) }
/// The hidden key window's class name and the message a second copy of OmniGlass sends to it, asking this copy to show its window.
pub const KEYS_CLASS: &str = "OmniGlassKeys"; pub const WM_APP_WAKE: u32 = 0x8000 + 0x4F; // WM_APP + 79

/// Set up the overlay window once it exists: tool-window + no-activate styles and the keep-on-top listener.
pub fn init_overlay(hwnd: isize) {
    OVERLAY.store(hwnd, Ordering::SeqCst);
    sys::set_overlay_styles(hwnd, true);
    sys::start_topmost_guard();
}
/// The search box needs the keyboard, so the no-activate style comes off while it is open and goes back on when it closes.
/// Raise the overlay to the top again and make Windows redraw it, without activating it.
/// The overlay search box needs the keyboard: take it from the game the way Windows allows, and keep the overlay on top.
pub fn focus_overlay() { let h = OVERLAY.load(Ordering::SeqCst); if h != 0 { sys::take_keyboard(h, true); } }
pub fn nudge_overlay() { let h = OVERLAY.load(Ordering::SeqCst); if h != 0 { sys::nudge(h); } }
pub fn overlay_takes_keys(on: bool) { let h = OVERLAY.load(Ordering::SeqCst); if h != 0 { sys::set_overlay_styles(h, !on); } }

#[cfg(windows)]
mod sys {
    use super::{OVERLAY, Ordering};
    #[repr(C)]
    struct Msg { hwnd: isize, message: u32, wparam: usize, lparam: isize, time: u32, pt_x: i32, pt_y: i32, private: u32 }
    type HookProc = unsafe extern "system" fn(isize, u32, isize, i32, i32, u32, u32);
    type KeyProc = unsafe extern "system" fn(i32, usize, isize) -> isize;
    #[repr(C)]
    struct KbdLl { vk: u32, scan: u32, flags: u32, time: u32, extra: usize }
    #[link(name = "user32")]
    extern "system" {
        fn GetForegroundWindow() -> isize;
        fn SetForegroundWindow(h: isize) -> i32;
        fn IsWindow(h: isize) -> i32;
        fn IsIconic(h: isize) -> i32;
        fn ShowWindow(h: isize, cmd: i32) -> i32;
        fn BringWindowToTop(h: isize) -> i32;
        fn AttachThreadInput(from: u32, to: u32, attach: i32) -> i32;
        fn GetWindowThreadProcessId(h: isize, pid: *mut u32) -> u32;
        fn GetWindowLongPtrW(h: isize, index: i32) -> isize;
        fn SetWindowLongPtrW(h: isize, index: i32, value: isize) -> isize;
        fn SetWindowPos(h: isize, after: isize, x: i32, y: i32, cx: i32, cy: i32, flags: u32) -> i32;
        fn RedrawWindow(h: isize, rect: *const u8, region: isize, flags: u32) -> i32;
        fn SetWinEventHook(min: u32, max: u32, module: isize, cb: Option<HookProc>, pid: u32, tid: u32, flags: u32) -> isize;
        fn GetMessageW(msg: *mut Msg, h: isize, min: u32, max: u32) -> i32;
        fn SetWindowsHookExW(id: i32, cb: Option<KeyProc>, module: isize, tid: u32) -> isize;
        fn CallNextHookEx(hook: isize, code: i32, wparam: usize, lparam: isize) -> isize;
        fn GetAsyncKeyState(vk: i32) -> i16;
        fn UnhookWindowsHookEx(hook: isize) -> i32;
        fn SetTimer(h: isize, id: usize, ms: u32, cb: isize) -> usize;
        fn RegisterClassExW(class: *const WndClassExW) -> u16;
        fn CreateWindowExW(ex: u32, class: *const u16, title: *const u16, style: u32, x: i32, y: i32, w: i32, h: i32, parent: isize, menu: isize, instance: isize, param: *mut u8) -> isize;
        fn DefWindowProcW(h: isize, msg: u32, wparam: usize, lparam: isize) -> isize;
        fn RegisterRawInputDevices(devices: *const RawInputDevice, count: u32, size: u32) -> i32;
        fn GetRawInputData(input: isize, cmd: u32, data: *mut u8, size: *mut u32, header_size: u32) -> u32;
        fn TranslateMessage(msg: *const Msg) -> i32;
        fn DispatchMessageW(msg: *const Msg) -> isize;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(access: u32, inherit: i32, pid: u32) -> isize;
        fn GetCurrentThreadId() -> u32;
        fn GetModuleHandleW(name: *const u16) -> isize;
        fn GetCurrentThread() -> isize;
        fn SetThreadPriority(thread: isize, priority: i32) -> i32;
        fn CloseHandle(h: isize) -> i32;
        fn QueryFullProcessImageNameW(h: isize, flags: u32, buf: *mut u16, size: *mut u32) -> i32;
    }
    const GWL_EXSTYLE: i32 = -20;
    const WS_EX_TOOLWINDOW: isize = 0x80;
    const WS_EX_NOACTIVATE: isize = 0x0800_0000;
    const HWND_TOPMOST: isize = -1;
    const HWND_NOTOPMOST: isize = -2;
    const SW_SHOW: i32 = 5; const SW_RESTORE: i32 = 9;
    const SWP_NOSIZE: u32 = 0x1; const SWP_NOMOVE: u32 = 0x2; const SWP_NOZORDER: u32 = 0x4; const SWP_NOACTIVATE: u32 = 0x10; const SWP_FRAMECHANGED: u32 = 0x20;
    const SWP_SHOWWINDOW: u32 = 0x40;
    const RDW_INVALIDATE: u32 = 0x1; const RDW_ERASE: u32 = 0x4; const RDW_ALLCHILDREN: u32 = 0x80; const RDW_UPDATENOW: u32 = 0x100; const RDW_FRAME: u32 = 0x400;
    const EVENT_SYSTEM_FOREGROUND: u32 = 0x0003;
    const WINEVENT_SKIPOWNPROCESS: u32 = 0x0002; // out-of-context (flag 0): the callback runs on our own thread
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;

    fn pid_of(h: isize) -> u32 { let mut pid = 0u32; unsafe { GetWindowThreadProcessId(h, &mut pid); } pid }

    /// The window that has the keyboard, unless it belongs to this program.
    pub fn foreground_foreign() -> Option<isize> {
        let h = unsafe { GetForegroundWindow() };
        if h == 0 || pid_of(h) == std::process::id() { None } else { Some(h) }
    }

    /// Raise our window over the game. Joining the foreground window's input queue lets SetForegroundWindow succeed from a background hotkey.
    pub fn bring_to_front(h: isize) { take_keyboard(h, false); }
    /// Give `h` the keyboard even while a game has it (joining the game's input queue for the moment it takes). `stay_on_top` keeps
    /// it topmost afterwards: the overlay must stay over the game, the main window should not.
    pub fn take_keyboard(h: isize, stay_on_top: bool) {
        unsafe {
            let fg = GetForegroundWindow();
            let me = GetCurrentThreadId();
            let fg_thread = if fg != 0 { GetWindowThreadProcessId(fg, std::ptr::null_mut()) } else { 0 };
            let attached = fg_thread != 0 && fg_thread != me && AttachThreadInput(me, fg_thread, 1) != 0;
            ShowWindow(h, if IsIconic(h) != 0 { SW_RESTORE } else { SW_SHOW });
            SetWindowPos(h, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE);
            BringWindowToTop(h);
            SetForegroundWindow(h);
            if !stay_on_top { SetWindowPos(h, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE); }
            if attached { AttachThreadInput(me, fg_thread, 0); }
        }
    }

    pub fn restore(h: isize) -> bool { unsafe { IsWindow(h) != 0 && SetForegroundWindow(h) != 0 } }

    pub fn set_overlay_styles(h: isize, noactivate: bool) {
        unsafe {
            let cur = GetWindowLongPtrW(h, GWL_EXSTYLE);
            let mut want = cur | WS_EX_TOOLWINDOW;
            if noactivate { want |= WS_EX_NOACTIVATE; } else { want &= !WS_EX_NOACTIVATE; }
            if want != cur {
                SetWindowLongPtrW(h, GWL_EXSTYLE, want);
                SetWindowPos(h, 0, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
            }
        }
    }

    fn is_star_citizen(h: isize) -> bool {
        unsafe {
            let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid_of(h));
            if p == 0 { return false; }
            let mut buf = [0u16; 520]; let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(p, 0, buf.as_mut_ptr(), &mut len) != 0;
            CloseHandle(p);
            ok && String::from_utf16_lossy(&buf[..len as usize]).to_ascii_lowercase().ends_with("\\starcitizen.exe")
        }
    }

    fn raise() { let o = OVERLAY.load(Ordering::SeqCst); if o != 0 { unsafe { SetWindowPos(o, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE); } } }

    unsafe extern "system" fn on_foreground(_hook: isize, _event: u32, hwnd: isize, _obj: i32, _child: i32, _thread: u32, _ms: u32) {
        if hwnd != 0 && is_star_citizen(hwnd) {
            raise();
            // the game can finish its own window changes a moment after it gains focus, so assert once more shortly after
            std::thread::spawn(|| { std::thread::sleep(std::time::Duration::from_millis(300)); raise(); });
        }
    }

    const WH_KEYBOARD_LL: i32 = 13;
    const WM_KEYDOWN: usize = 0x100; const WM_KEYUP: usize = 0x101; const WM_SYSKEYDOWN: usize = 0x104; const WM_SYSKEYUP: usize = 0x105;
    const VK_SHIFT: i32 = 0x10; const VK_CONTROL: i32 = 0x11; const VK_MENU: i32 = 0x12;
    /// Keys being held now (one bit per watched key and per listener), so holding a key down counts as one press.
    static HELD_HOOK: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    static HELD_RAW: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    static KEY_TX: std::sync::OnceLock<std::sync::Mutex<std::sync::mpsc::Sender<(u32, u8)>>> = std::sync::OnceLock::new();
    fn bit(vk: u32) -> u32 { 1 << (vk - 0x70) }
    fn down(vk: i32) -> bool { unsafe { (GetAsyncKeyState(vk) as u16 & 0x8000) != 0 } }
    /// One key going down or up, from either listener (via 0 = keyboard watch, 1 = raw input). Cheap: a bit test and a channel send.
    fn key_event(vk: u32, is_down: bool, via: u8) {
        if !super::watched(vk) { return; }
        let held = if via == 0 { &HELD_HOOK } else { &HELD_RAW };
        if !is_down { held.fetch_and(!bit(vk), Ordering::SeqCst); return; }
        if held.fetch_or(bit(vk), Ordering::SeqCst) & bit(vk) != 0 { return; } // key repeat while held
        if down(VK_SHIFT) || down(VK_CONTROL) || down(VK_MENU) { return; }
        if let Some(tx) = KEY_TX.get() { if let Ok(tx) = tx.lock() { let _ = tx.send((vk, via)); } }
    }

    unsafe extern "system" fn on_key(code: i32, wparam: usize, lparam: isize) -> isize {
        if code >= 0 && lparam != 0 {
            let vk = (*(lparam as *const KbdLl)).vk;
            if wparam == WM_KEYUP || wparam == WM_SYSKEYUP { key_event(vk, false, 0); }
            else if wparam == WM_KEYDOWN || wparam == WM_SYSKEYDOWN { key_event(vk, true, 0); }
        }
        CallNextHookEx(0, code, wparam, lparam) // the key always goes on to the game unchanged
    }

    // Raw input: the second listener. Windows hands keyboard input to a background window that asks for it (input sink); this keeps
    // working when a game blocks ordinary hotkeys and when Windows has dropped the keyboard watch. Read only, nothing is captured away.
    const WM_INPUT: u32 = 0x00FF; const WM_TIMER: u32 = 0x0113;
    const RIDEV_INPUTSINK: u32 = 0x0000_0100; const RID_INPUT: u32 = 0x1000_0003; const RIM_TYPEKEYBOARD: u32 = 1; const RI_KEY_BREAK: u16 = 1;
    const HWND_MESSAGE: isize = -3;
    const THREAD_PRIORITY_TIME_CRITICAL: i32 = 15;
    #[repr(C)]
    struct RawInputDevice { usage_page: u16, usage: u16, flags: u32, target: isize }
    #[repr(C)]
    struct RawInputHeader { kind: u32, size: u32, device: isize, wparam: usize }
    #[repr(C)]
    struct RawKeyboard { make_code: u16, flags: u16, reserved: u16, vkey: u16, message: u32, extra: u32 }
    #[repr(C)]
    struct RawInputKb { header: RawInputHeader, kb: RawKeyboard }
    #[repr(C)]
    struct WndClassExW { size: u32, style: u32, proc_: Option<WndProc>, cls_extra: i32, wnd_extra: i32, instance: isize, icon: isize, cursor: isize, background: isize, menu_name: *const u16, class_name: *const u16, icon_sm: isize }
    type WndProc = unsafe extern "system" fn(isize, u32, usize, isize) -> isize;

    /// Sent by a second copy of OmniGlass to this one's hidden key window (see onecopy.rs): show the OmniGlass window.
    const WM_APP_WAKE: u32 = super::WM_APP_WAKE;

    unsafe extern "system" fn on_raw(hwnd: isize, msg: u32, wparam: usize, lparam: isize) -> isize {
        if msg == WM_APP_WAKE {
            if let Some(tx) = KEY_TX.get() { if let Ok(tx) = tx.lock() { let _ = tx.send((0, 2)); } }
            return 0;
        }
        if msg == WM_INPUT {
            let mut buf = std::mem::MaybeUninit::<RawInputKb>::zeroed();
            let mut size = std::mem::size_of::<RawInputKb>() as u32;
            let got = GetRawInputData(lparam, RID_INPUT, buf.as_mut_ptr() as *mut u8, &mut size, std::mem::size_of::<RawInputHeader>() as u32);
            if got != u32::MAX && got as usize >= std::mem::size_of::<RawInputKb>() {
                let r = buf.assume_init();
                if r.header.kind == RIM_TYPEKEYBOARD { key_event(r.kb.vkey as u32, r.kb.flags & RI_KEY_BREAK == 0, 1); }
            }
        }
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    pub fn start_key_watch(on_key_cb: Box<dyn Fn(u32, &'static str) + Send>) {
        let (tx, rx) = std::sync::mpsc::channel::<(u32, u8)>();
        if KEY_TX.set(std::sync::Mutex::new(tx)).is_err() { return; } // started once only
        // the work happens here, never inside a listener: only while Star Citizen has the keyboard
        // via 2 is a second copy of OmniGlass asking this one to show its window (see another_copy_running)
        std::thread::spawn(move || { for (vk, via) in rx { if via == 2 { on_key_cb(0, "wake"); continue; } let fg = unsafe { GetForegroundWindow() }; if fg != 0 && is_star_citizen(fg) { on_key_cb(vk, if via == 0 { "game" } else { "raw" }); } } });
        // listener 1: the keyboard watch. Windows silently removes a watch that answers too slowly (a world load can starve this
        // thread), so it runs at the highest thread priority and is put back every 2 seconds.
        std::thread::spawn(|| unsafe {
            SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_TIME_CRITICAL);
            let module = GetModuleHandleW(std::ptr::null());
            let mut hook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(on_key), module, 0);
            if hook == 0 { eprintln!("in-game key watch not started"); }
            SetTimer(0, 0, 2000, 0);
            let mut msg = Msg { hwnd: 0, message: 0, wparam: 0, lparam: 0, time: 0, pt_x: 0, pt_y: 0, private: 0 };
            while GetMessageW(&mut msg, 0, 0, 0) > 0 {
                if msg.message == WM_TIMER && msg.hwnd == 0 {
                    if hook != 0 { UnhookWindowsHookEx(hook); }
                    hook = SetWindowsHookExW(WH_KEYBOARD_LL, Some(on_key), module, 0);
                    continue;
                }
                TranslateMessage(&msg); DispatchMessageW(&msg);
            }
        });
        // listener 2: raw keyboard input to a hidden message-only window
        std::thread::spawn(|| unsafe {
            let module = GetModuleHandleW(std::ptr::null());
            let name: Vec<u16> = "OmniGlassKeys\0".encode_utf16().collect();
            let class = WndClassExW { size: std::mem::size_of::<WndClassExW>() as u32, style: 0, proc_: Some(on_raw), cls_extra: 0, wnd_extra: 0, instance: module, icon: 0, cursor: 0, background: 0, menu_name: std::ptr::null(), class_name: name.as_ptr(), icon_sm: 0 };
            if RegisterClassExW(&class) == 0 { eprintln!("raw key listener: class not registered"); return; }
            let hwnd = CreateWindowExW(0, name.as_ptr(), name.as_ptr(), 0, 0, 0, 0, 0, HWND_MESSAGE, 0, module, std::ptr::null_mut());
            if hwnd == 0 { eprintln!("raw key listener: window not created"); return; }
            let dev = RawInputDevice { usage_page: 0x01, usage: 0x06, flags: RIDEV_INPUTSINK, target: hwnd }; // generic desktop / keyboard
            if RegisterRawInputDevices(&dev, 1, std::mem::size_of::<RawInputDevice>() as u32) == 0 { eprintln!("raw key listener not started"); return; }
            let mut msg = Msg { hwnd: 0, message: 0, wparam: 0, lparam: 0, time: 0, pt_x: 0, pt_y: 0, private: 0 };
            while GetMessageW(&mut msg, 0, 0, 0) > 0 { TranslateMessage(&msg); DispatchMessageW(&msg); }
        });
    }

    /// Back on top (no activation) and a full redraw of the overlay window.
    pub fn nudge(h: isize) {
        unsafe {
            if IsWindow(h) == 0 { return; }
            SetWindowPos(h, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOSIZE | SWP_NOMOVE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
            RedrawWindow(h, std::ptr::null(), 0, RDW_INVALIDATE | RDW_ERASE | RDW_FRAME | RDW_ALLCHILDREN | RDW_UPDATENOW);
        }
    }
    pub fn start_topmost_guard() {
        std::thread::spawn(|| unsafe {
            let hook = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, 0, Some(on_foreground), 0, 0, WINEVENT_SKIPOWNPROCESS);
            if hook == 0 { eprintln!("overlay keep-on-top listener not started"); return; }
            let mut msg = Msg { hwnd: 0, message: 0, wparam: 0, lparam: 0, time: 0, pt_x: 0, pt_y: 0, private: 0 };
            while GetMessageW(&mut msg, 0, 0, 0) > 0 { TranslateMessage(&msg); DispatchMessageW(&msg); }
        });
    }
}

#[cfg(not(windows))]
mod sys {
    pub fn foreground_foreign() -> Option<isize> { None }
    pub fn restore(_h: isize) -> bool { false }
    pub fn bring_to_front(_h: isize) {}
    pub fn take_keyboard(_h: isize, _stay_on_top: bool) {}
    pub fn set_overlay_styles(_h: isize, _noactivate: bool) {}
    pub fn start_topmost_guard() {}
    pub fn nudge(_h: isize) {}
    pub fn start_key_watch(_on_key: Box<dyn Fn(u32, &'static str) + Send>) {}
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn remembers_the_last_foreign_window_and_hands_it_back_once() {
        forget_foreground();
        assert_eq!(take(), None);
        remember(Some(42)); remember(None); remember(Some(0)); // our own window or nothing never replaces it
        assert_eq!(take(), Some(42));
        assert_eq!(take(), None);
        remember(Some(7)); remember(Some(9)); forget_foreground(); // a newer window wins; forgetting clears it
        assert!(!restore_foreground());
    }
}
