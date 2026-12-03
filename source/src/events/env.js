// Which game environment a Game.log came from. The header carries `[Trace] Environment:   PUB` for the live game and
// `PTU` (or another tag) for test servers; verified on a LIVE log (PUB) and a PTU log (PTU), 2026-11-16.
// The rule is "not PUB", never "is LIVE": the live game does not say LIVE.
const ENV = /\[Trace\]\s+Environment:\s+([A-Za-z0-9_-]{1,24})\s*$/;

/** The environment tag from one log line, or null when the line is not the Environment line. */
export function envOf(line) {
  const m = ENV.exec(String(line ?? '').replace(/\r$/, ''));
  return m ? m[1].toUpperCase() : null;
}

/** True for a known environment that is not the live game. An unknown environment (null) is never treated as a test server. */
export const isTestEnv = (env) => !!env && env !== 'PUB';

export const envLabel = (env) => !env ? 'not known yet' : env === 'PUB' ? 'live game' : `${env} (test server)`;

/** Saved choice: true unless the stored text says false. */
export const parseSkipTest = (text) => text !== 'false';
