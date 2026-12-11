/** Return true only for safe http/https URLs (guards against javascript: links). */
export function isSafeHttpUrl(url) {
  const trimmed = String(url ?? '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
