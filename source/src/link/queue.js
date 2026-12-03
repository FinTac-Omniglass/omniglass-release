// The upload queue: events waiting to be sent, plus a record of ids already sent. The record is what keeps a re-read of
// the log (a restart, a window reload) from sending the same events again, and from bringing back a blueprint you removed.
// Plain data in and out, so it can be saved to disk as JSON and checked in tests.

export const MAX_PENDING = 5000;
export const MAX_SENT = 8000;
export const BATCH = 50;

const ID = /^[A-Za-z0-9._:-]{1,64}$/;
const okEvent = (e) => e && typeof e === 'object' && ID.test(String(e.id)) && typeof e.kind === 'string' && Number.isFinite(e.at) && e.data && typeof e.data === 'object';

export class Queue {
  constructor(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    this.pending = (Array.isArray(src.pending) ? src.pending : []).filter(okEvent).slice(-MAX_PENDING);
    this.sent = (Array.isArray(src.sent) ? src.sent : []).filter((id) => ID.test(String(id))).slice(-MAX_SENT);
    this.pendingIds = new Set(this.pending.map((e) => e.id));
    this.sentIds = new Set(this.sent);
  }

  has(id) { return this.sentIds.has(id) || this.pendingIds.has(id); }

  // true when the event was new and is now waiting
  add(ev) {
    if (!okEvent(ev) || this.has(ev.id)) return false;
    this.pending.push(ev); this.pendingIds.add(ev.id);
    if (this.pending.length > MAX_PENDING) {
      // Offline for a very long time: lose the oldest of the less precious kinds first, blueprints last.
      let i = this.pending.findIndex((e) => e.kind !== 'blueprint');
      if (i < 0) i = 0;
      const [gone] = this.pending.splice(i, 1);
      this.pendingIds.delete(gone.id);
    }
    return true;
  }

  next(n = BATCH) { return this.pending.slice(0, n); }

  // Sent (or refused for good): leave the queue and join the record.
  done(ids) {
    const set = new Set(ids);
    this.pending = this.pending.filter((e) => !set.has(e.id));
    for (const id of set) {
      this.pendingIds.delete(id);
      if (!this.sentIds.has(id)) { this.sent.push(id); this.sentIds.add(id); }
    }
    if (this.sent.length > MAX_SENT) {
      for (const id of this.sent.splice(0, this.sent.length - MAX_SENT)) this.sentIds.delete(id);
    }
  }

  clear() { this.pending = []; this.sent = []; this.pendingIds.clear(); this.sentIds.clear(); }
  toJSON() { return { pending: this.pending, sent: this.sent }; }
}
