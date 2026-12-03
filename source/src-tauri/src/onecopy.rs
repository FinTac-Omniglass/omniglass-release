// One OmniGlass at a time, installed or dev build. Two copies would both react to F3 and F5 to F8 and undo each other (one opens the
// window, the other closes it, so it looks like the keys do nothing). At start a named lock is taken; if another copy already holds it,
// that copy is asked to show its window and this one quits. Windows drops the lock when a process ends, so a crash never leaves it stuck.
// The only message sent goes to OmniGlass's own hidden key window (class OmniGlassKeys); no other program is touched.

/// True when another copy of OmniGlass is already running (it has been asked to show its window; this copy should quit).
pub fn another_copy_running() -> bool { sys::another_copy_running() }

#[cfg(windows)]
mod sys {
    use crate::winfocus::{KEYS_CLASS, WM_APP_WAKE};
    #[link(name = "kernel32")]
    extern "system" {
        fn CreateMutexW(attrs: isize, initial_owner: i32, name: *const u16) -> isize;
        fn GetLastError() -> u32;
        fn CloseHandle(h: isize) -> i32;
    }
    #[link(name = "user32")]
    extern "system" {
        fn FindWindowExW(parent: isize, after: isize, class: *const u16, title: *const u16) -> isize;
        fn PostMessageW(h: isize, msg: u32, wparam: usize, lparam: isize) -> i32;
        fn AllowSetForegroundWindow(pid: u32) -> i32;
    }
    const ERROR_ALREADY_EXISTS: u32 = 183;
    const HWND_MESSAGE: isize = -3;
    const ASFW_ANY: u32 = u32::MAX;
    /// One name for every build. Not the app identifier: the dev build has its own, and it must not run beside the installed app either.
    const LOCK: &str = "Local\\OmniGlassDesktop.one-copy";
    fn wide(s: &str) -> Vec<u16> { s.encode_utf16().chain(std::iter::once(0)).collect() }

    pub fn another_copy_running() -> bool {
        let name = wide(LOCK);
        unsafe {
            let lock = CreateMutexW(0, 0, name.as_ptr());
            if lock == 0 || GetLastError() != ERROR_ALREADY_EXISTS { return false; } // the first copy: the lock stays held until it exits
            CloseHandle(lock);
            // wake the running copy through its own hidden key window, and let it take the foreground (this copy was just started, so it may)
            let class = wide(KEYS_CLASS);
            let w = FindWindowExW(HWND_MESSAGE, 0, class.as_ptr(), std::ptr::null());
            if w != 0 { AllowSetForegroundWindow(ASFW_ANY); PostMessageW(w, WM_APP_WAKE, 0, 0); }
        }
        true
    }
}

#[cfg(not(windows))]
mod sys {
    pub fn another_copy_running() -> bool { false }
}
