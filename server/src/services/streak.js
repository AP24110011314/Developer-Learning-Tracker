// Timezone-aware streak computation.
// Streaks are NEVER stored — always derived from Problem.solvedAt,
// grouped by calendar day in the user's timezone.

const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

export function isValidTimeZone(tz) {
  if (typeof tz !== 'string' || !tz.trim()) return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function safeTimeZone(tz, fallback = DEFAULT_TIMEZONE) {
  return isValidTimeZone(tz) ? tz : fallback;
}

export function toDayKey(date, timeZone = DEFAULT_TIMEZONE) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTimeZone(timeZone),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(date));
}

export function weekdayOf(dayKey, timeZone = DEFAULT_TIMEZONE) {
  // 'Mon'..'Sun' short names in the given zone (noon UTC avoids date-edge issues)
  return new Intl.DateTimeFormat('en-US', { timeZone: safeTimeZone(timeZone), weekday: 'short' }).format(
    new Date(`${dayKey}T12:00:00Z`)
  );
}

export function shiftDay(dayKey, deltaDays) {
  const ms = Date.parse(`${dayKey}T00:00:00Z`) + deltaDays * DAY_MS;
  return new Date(ms).toISOString().slice(0, 10);
}

function tzOffsetMs(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = Number(p.value);
  }
  const asUtc = Date.UTC(map.year, map.month - 1, map.day, map.hour % 24, map.minute, map.second);
  return asUtc - date.getTime();
}

/** Exact UTC instant for 00:00:00.000 of `dayKey` ("YYYY-MM-DD") in `timeZone`. */
export function dayStartUtc(dayKey, timeZone = DEFAULT_TIMEZONE) {
  const tz = safeTimeZone(timeZone);
  const [y, m, d] = dayKey.split('-').map(Number);
  const base = Date.UTC(y, m - 1, d, 0, 0, 0, 0);
  // Two-pass offset refinement handles DST transitions accurately.
  const off1 = tzOffsetMs(new Date(base), tz);
  const off2 = tzOffsetMs(new Date(base - off1), tz);
  return new Date(base - off2);
}

/** Exact UTC instant for 23:59:59.999 of `dayKey` ("YYYY-MM-DD") in `timeZone`. */
export function dayEndUtc(dayKey, timeZone = DEFAULT_TIMEZONE) {
  return new Date(dayStartUtc(shiftDay(dayKey, 1), timeZone).getTime() - 1);
}

/**
 * Extract the intended calendar day ("YYYY-MM-DD") from a stored Date or date-only string.
 * Midnight-UTC Dates (e.g. from `<input type="date">`) keep their UTC date component.
 */
export function toIntendedDayKey(dateOrStr, timeZone = DEFAULT_TIMEZONE) {
  if (typeof dateOrStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateOrStr)) {
    return dateOrStr;
  }
  const d = new Date(dateOrStr);
  const iso = d.toISOString();
  if (iso.endsWith('T00:00:00.000Z')) return iso.slice(0, 10);
  return toDayKey(d, timeZone);
}

function dayDiff(aKey, bKey) {
  return Math.round((Date.parse(`${bKey}T00:00:00Z`) - Date.parse(`${aKey}T00:00:00Z`)) / DAY_MS);
}

/**
 * @param {Array<Date|string>} dates - solve timestamps (Problem.solvedAt values)
 * @param {string} timeZone - IANA zone, e.g. "Asia/Kolkata"
 * @param {Date|string} [now] - reference point for "current" streak (defaults to now)
 * @returns {{currentStreak:number, longestStreak:number, totalActiveDays:number}}
 */
export function computeStreaks(dates, timeZone = 'Asia/Kolkata', now = new Date()) {
  const days = new Set();
  for (const d of dates || []) {
    if (d == null) continue;
    days.add(toDayKey(d, timeZone));
  }
  if (days.size === 0) return { currentStreak: 0, longestStreak: 0, totalActiveDays: 0 };

  const sorted = [...days].sort();
  let longest = 1;
  let run = 1;
  for (let i = 1; i < sorted.length; i++) {
    run = dayDiff(sorted[i - 1], sorted[i]) === 1 ? run + 1 : 1;
    if (run > longest) longest = run;
  }

  // Current streak: consecutive days ending today. If today is empty but
  // yesterday has activity, the streak is still alive (counts from yesterday).
  const todayKey = toDayKey(now, timeZone);
  let cursor = days.has(todayKey) ? todayKey : shiftDay(todayKey, -1);
  let current = 0;
  while (days.has(cursor)) {
    current += 1;
    cursor = shiftDay(cursor, -1);
  }

  return { currentStreak: current, longestStreak: longest, totalActiveDays: days.size };
}

/** Group solve timestamps into per-local-day counts: { "YYYY-MM-DD": n } */
export function countByDay(dates, timeZone = 'Asia/Kolkata') {
  const counts = {};
  for (const d of dates || []) {
    if (d == null) continue;
    const key = toDayKey(d, timeZone);
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
}
