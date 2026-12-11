// Per-user sync cooldown: one successful sync per platform every few minutes,
// plus an in-flight lock so parallel syncs are blocked without penalizing failures.
// (In-memory; a restart simply resets the cooldowns.)
const lastSync = new Map();
const inFlight = new Set();
export const SYNC_COOLDOWN_MS = 3 * 60 * 1000;

export function syncCooldown(req, res, next) {
  const key = `${req.user.id}:${req.params.platform}`;
  if (inFlight.has(key)) {
    return res.status(429).json({ message: 'Sync already in progress. Please wait.' });
  }
  const prev = lastSync.get(key);
  const now = Date.now();
  if (prev && now - prev < SYNC_COOLDOWN_MS) {
    const waitSec = Math.ceil((SYNC_COOLDOWN_MS - (now - prev)) / 1000);
    return res.status(429).json({ message: `Sync cooldown: try again in ${waitSec}s.` });
  }
  inFlight.add(key);

  let settled = false;
  const cleanup = () => {
    if (settled) return;
    settled = true;
    inFlight.delete(key);
  };
  res.on('finish', () => {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      lastSync.set(key, Date.now());
    }
    cleanup();
  });
  res.on('close', cleanup);

  next();
}

export function clearSyncCooldown() {
  lastSync.clear();
  inFlight.clear();
}
