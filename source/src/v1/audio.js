// Short synthesized WebAudio cockpit chirps (from the OmniGlass OS v1.0 desktop package). No sound files.
export function playCockpitChirp(kind = "watchlist", muted = false) {
  if (muted || typeof window === "undefined") return;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;

  const presets = {
    watchlist: { freq: 1180, endFreq: 1480, duration: 0.045 },
    timer:     { freq: 880,  endFreq: 660,  duration: 0.060 },
    shard:     { freq: 420,  endFreq: 300,  duration: 0.080 },
    nemesis:   { freq: 520,  endFreq: 980,  duration: 0.055 },
  };
  const cfg = presets[kind] || presets.watchlist;
  const ctx = new AudioCtx();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = "triangle";
  osc.frequency.setValueAtTime(cfg.freq, ctx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(cfg.endFreq, ctx.currentTime + cfg.duration);

  gain.gain.setValueAtTime(0.06, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + cfg.duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + cfg.duration);
}
