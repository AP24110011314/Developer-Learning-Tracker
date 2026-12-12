const CF_PROFILE_RE = /codeforces\.com\/profile\/([^/?#]+)/i;
const LC_PROFILE_RE = /leetcode\.com\/(?:u\/)?([^/?#]+)/i;
const LC_HAS_U_PREFIX = /leetcode\.com\/u\//i;
const GH_PROFILE_RE = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^?#]+)/i;
const GH_USERNAME_RE = /^[a-zA-Z\d](?:[a-zA-Z\d]|-(?=[a-zA-Z\d])){0,38}$/;

// First path segments that are LeetCode site sections, never usernames.
const LC_RESERVED = new Set([
  'problems', 'problemset', 'contest', 'contests', 'discuss', 'explore',
  'study', 'interview', 'assessment', 'submissions', 'articles',
  'playground', 'certificates', 'u',
]);

// Top-level GitHub paths that are not user profiles.
const GH_RESERVED = new Set([
  'about', 'collections', 'codespaces', 'customer-stories', 'enterprise',
  'events', 'explore', 'features', 'issues', 'join', 'login', 'marketplace',
  'mobile', 'notifications', 'orgs', 'organizations', 'pricing', 'pulls',
  'readme', 'search', 'security', 'settings', 'signup', 'sponsors', 'team',
  'topics', 'trending',
]);

function extractGithubCandidate(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(GH_PROFILE_RE);
  if (urlMatch) {
    const segments = urlMatch[1].split('/').filter(Boolean);
    if (segments.length !== 1) return null;
    const candidate = segments[0].replace(/^@+/, '');
    if (GH_RESERVED.has(candidate.toLowerCase())) return null;
    return candidate;
  }
  if (/:\/\/|[/\\]/.test(trimmed)) return null;
  const bare = trimmed.replace(/^@+/, '');
  if (!bare || GH_RESERVED.has(bare.toLowerCase())) return null;
  return bare;
}

export function isValidGithubUsername(raw) {
  const candidate = extractGithubCandidate(raw);
  return candidate === '' ? false : Boolean(candidate && GH_USERNAME_RE.test(candidate));
}

export function isValidGithubHandleInput(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return true;
  return isValidGithubUsername(trimmed);
}

/**
 * Accept either a bare handle or a pasted profile URL and return the handle.
 * Pure function — safe to use on save and at sync time.
 * For GitHub, rejects invalid usernames or non-profile URLs with a 400 error.
 */
export function normalizeHandle(platform, raw) {
  if (platform === 'github') {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) return '';
    const candidate = extractGithubCandidate(trimmed);
    if (!candidate || !GH_USERNAME_RE.test(candidate)) {
      const err = new Error('Invalid GitHub username or profile URL');
      err.statusCode = 400;
      throw err;
    }
    return candidate;
  }

  let h = String(raw ?? '').trim().replace(/^@+/, '');
  if (!h) return '';
  if (platform === 'codeforces') {
    const m = h.match(CF_PROFILE_RE);
    return m ? m[1] : h;
  }
  if (platform === 'leetcode') {
    const m = h.match(LC_PROFILE_RE);
    if (m && (LC_HAS_U_PREFIX.test(h) || !LC_RESERVED.has(m[1].toLowerCase()))) {
      return m[1];
    }
    return h;
  }
  return h;
}
