// System upkeep helpers (pure, so they can be tested): turn the game's per-build shader folders into labelled rows for Settings.
// The game names each folder like "starcitizen_(sc-alpha-4.10.2)_6kj0hb_0": the build, then a short id. Nothing here touches files.
export const shaderVersion = (name) => { const m = String(name ?? '').match(/\(sc-alpha-(\d+(?:\.\d+)+)\)/i); return m ? m[1] : ''; };
export const shaderId = (name) => { const m = String(name ?? '').match(/\)_([a-z0-9]+)_\d+$/i); return m ? m[1] : ''; };

export function formatBytes(n) {
  const b = Number(n);
  if (!Number.isFinite(b) || b <= 0) return '0 MB';
  if (b < 1024 * 1024) return '<1 MB';
  const mb = b / (1024 * 1024);
  return mb < 1024 ? `${Math.round(mb)} MB` : `${(mb / 1024).toFixed(1)} GB`;
}

/** dirs: [{name, bytes}] from the app; installed: the versions the launcher log says are installed. */
export function shaderRows(dirs, installed = []) {
  const have = new Set(installed.filter(Boolean));
  return (Array.isArray(dirs) ? dirs : []).filter((d) => d && typeof d.name === 'string').map((d) => {
    const version = shaderVersion(d.name), id = shaderId(d.name);
    return { name: d.name, bytes: Number(d.bytes) || 0, size: formatBytes(d.bytes), current: !!version && have.has(version), label: `Alpha ${version || 'unknown build'}${id ? ' · ' + id : ''}` };
  });
}

export const SHADER_WARNING = 'Deleting a shader cache cannot be undone. The game has to rebuild it, so the next start takes a long time and stutters for a while. Only do this if the game is running very poorly, for example after a patch.';
