// Where the embedded web view goes: the full window width, from the bottom of the title bar to the bottom of the window (logical pixels).
export function embedRect(top, width, height) {
  const y = Math.max(0, Math.round(Number(top) || 0));
  return { x: 0, y, w: Math.max(1, Math.round(Number(width) || 0)), h: Math.max(1, Math.round((Number(height) || 0) - y)) };
}

/** Show the web view; try twice before giving up (the first try can come before the window is ready).
 *  invoke is Tauri's invoke; args is { mode: 'web', x, y, w, h }. Returns { ok: true } or { ok: false, error } with a short plain message. */
export async function openWeb({ invoke, args, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let error = '';
  for (let i = 0; i < 2; i++) {
    try { await invoke('os_view', args); return { ok: true }; }
    catch (e) { error = String((e && e.message) || e || 'unknown error').replace(/[\u0000-\u001f]+/g, ' ').slice(0, 160); }
    if (i === 0) await wait(300);
  }
  return { ok: false, error };
}
