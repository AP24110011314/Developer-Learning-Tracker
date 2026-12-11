const TOPIC_ALIASES = {
  array: 'array',
  arrays: 'array',
  dp: 'dynamic programming',
};

/**
 * Canonicalize a single topic tag (e.g. Array/arrays -> array, dp -> dynamic programming).
 */
export function normalizeTopic(raw) {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!cleaned) return '';
  return TOPIC_ALIASES[cleaned] || cleaned;
}

/**
 * Normalize and deduplicate a list of topic tags while preserving first-seen order.
 */
export function normalizeTopics(topics) {
  if (!Array.isArray(topics)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of topics) {
    const t = normalizeTopic(raw);
    if (t && !seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}
