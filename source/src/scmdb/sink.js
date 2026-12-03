// scmdb live sync, window side. The Rust listener hands us each POST body as text; everything else happens here, as plain functions.
// Schema 1 (https://scmdb.net/docs/sync-sink-schema.md): an envelope { schema, event_id, event, user, ts, payload }.
// We use two events. Everything else (profile, missions, removals) is ignored on purpose: ownership here only ever grows.
export const DEFAULT_PORT = 47231;
const MAX_SEEN = 500, MAX_NAMES = 5000;

const clip = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);

/** Saved settings: on/off, the secret token and the port. Anything odd gives the safe defaults (off, no token). */
export function parseConfig(text) {
  let j; try { j = JSON.parse(text); } catch { j = null; }
  const token = typeof j?.token === 'string' && /^[A-Za-z0-9_-]{32,64}$/.test(j.token) ? j.token : '';
  const port = Number.isInteger(j?.port) && j.port >= 1024 && j.port <= 65535 ? j.port : DEFAULT_PORT;
  return { on: j?.on === true && !!token, token, port };
}
export const serializeConfig = (c) => JSON.stringify({ on: !!c.on, token: c.token || '', port: c.port || DEFAULT_PORT });

/** A new secret: 32 random bytes as URL-safe text (43 characters). `rand` is crypto.getRandomValues, passed in so tests can supply bytes. */
export function makeToken(rand = (a) => crypto.getRandomValues(a)) {
  const b = rand(new Uint8Array(32));
  let s = ''; for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The address to paste into scmdb's sync settings. */
export const sinkUrl = (port, token) => `http://127.0.0.1:${port}/ingest/${token}`;

/** Reads event bodies one by one, remembering event ids so a repeat adds nothing. Returns { kind, names }. */
export function createSinkReader() {
  const seen = new Set();
  const remember = (id) => { seen.add(id); if (seen.size > MAX_SEEN) seen.delete(seen.values().next().value); };
  return {
    read(text) {
      let j; try { j = JSON.parse(text); } catch { return { kind: 'bad', names: [] }; }
      if (!j || typeof j !== 'object' || j.schema !== 1) return { kind: 'ignored', names: [] };
      const id = clip(j.event_id, 100);
      if (id) { if (seen.has(id)) return { kind: 'duplicate', names: [] }; remember(id); }
      const p = j.payload && typeof j.payload === 'object' ? j.payload : {};
      if (j.event === 'blueprint.owned.added') { const n = clip(p.product_name, 100); return n ? { kind: 'added', names: [n] } : { kind: 'ignored', names: [] }; }
      if (j.event === 'blueprint.snapshot') {
        const names = (Array.isArray(p.owned) ? p.owned : []).map((o) => clip(o?.product_name, 100)).filter(Boolean).slice(0, MAX_NAMES);
        return { kind: 'snapshot', names };
      }
      return { kind: 'ignored', names: [] };
    }
  };
}
