import axios from 'axios';
import { env } from '../config/env.js';
import { isHttpUrl } from '../middleware/validate.js';
import { GithubStats } from '../models/GithubStats.js';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { normalizeHandle } from './handles.js';

const GH_API = 'https://api.github.com';
const TIMEOUT_MS = 10000;
const PER_PAGE = 100;
const MAX_PAGES = 20;

const CONTRIBUTIONS_QUERY = `
  query($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      login
      contributionsCollection(from: $from, to: $to) {
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              date
              contributionCount
            }
          }
        }
      }
    }
  }
`;

// Exported so integration tests can mock network transport cleanly.
export const ghClient = axios.create({
  baseURL: GH_API,
  timeout: TIMEOUT_MS,
  headers: {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'BigO-App',
  },
});

function requireGithubToken() {
  const token = env.GITHUB_TOKEN;
  if (!token) {
    const err = new Error('GitHub integration is not configured on the server (missing GITHUB_TOKEN).');
    err.statusCode = 503;
    throw err;
  }
  return token;
}

function authHeaders(token) {
  return { Authorization: `Bearer ${token}` };
}

function formatRetryMessage(headers = {}) {
  const retryAfterRaw = headers['retry-after'];
  if (retryAfterRaw !== undefined) {
    const secs = Number(retryAfterRaw);
    if (Number.isFinite(secs) && secs > 0) {
      const retryAt = new Date(Date.now() + secs * 1000).toISOString();
      return `GitHub API rate limit exceeded. Retry after ${secs}s (${retryAt}).`;
    }
  }
  const resetRaw = headers['x-ratelimit-reset'];
  if (resetRaw !== undefined) {
    const resetEpoch = Number(resetRaw);
    if (Number.isFinite(resetEpoch) && resetEpoch > 0) {
      const resetMs = resetEpoch * 1000;
      const waitMins = Math.max(1, Math.ceil((resetMs - Date.now()) / 60000));
      return `GitHub API rate limit exceeded. Try again after ${new Date(resetMs).toISOString()} (in ~${waitMins} min).`;
    }
  }
  return 'GitHub API rate limit exceeded. Please try again later.';
}

function isRateLimitResponse(status, headers = {}, data = {}) {
  if (status === 429) return true;
  if (status === 403) {
    if (String(headers['x-ratelimit-remaining']) === '0') return true;
    if (headers['retry-after'] !== undefined) return true;
    const msg = String(data?.message || '');
    if (/rate limit/i.test(msg)) return true;
  }
  return false;
}

function buildGithubError(err, username) {
  if (err?.statusCode) return err;

  const status = err?.response?.status;
  const headers = err?.response?.headers || {};
  const data = err?.response?.data || {};

  // Build fresh Errors without attaching raw axios errors so Authorization headers never leak in logs.
  if (status === 404) {
    const e = new Error(`GitHub user "${username}" not found.`);
    e.statusCode = 400;
    return e;
  }
  if (isRateLimitResponse(status, headers, data)) {
    const e = new Error(formatRetryMessage(headers));
    e.statusCode = 429;
    return e;
  }
  if (status === 401) {
    const e = new Error('GitHub authentication failed on server.');
    e.statusCode = 502;
    return e;
  }
  const e = new Error(`GitHub sync is temporarily unavailable for "${username}". Please try again later.`);
  e.statusCode = 502;
  return e;
}

export async function fetchPublicRepos(username, token = requireGithubToken()) {
  const repos = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    let res;
    try {
      res = await ghClient.get(`/users/${encodeURIComponent(username)}/repos`, {
        headers: authHeaders(token),
        params: { type: 'owner', sort: 'updated', per_page: PER_PAGE, page },
      });
    } catch (err) {
      throw buildGithubError(err, username);
    }

    const batch = Array.isArray(res.data) ? res.data : [];
    for (const r of batch) {
      if (r && r.private === false) repos.push(r);
    }
    if (batch.length < PER_PAGE) break;
  }
  return repos;
}

/**
 * Pure mapper & aggregator from public GitHub API responses — exported for unit tests.
 */
export function buildGithubStatsPayload(profile, publicRepos, calendar) {
  const langCounts = new Map();
  let totalStars = 0;

  for (const r of publicRepos) {
    totalStars += Number(r.stargazers_count) || 0;
    if (!r.fork && r.language) {
      langCounts.set(r.language, (langCounts.get(r.language) || 0) + 1);
    }
  }
  if (langCounts.size === 0) {
    for (const r of publicRepos) {
      if (r.language) langCounts.set(r.language, (langCounts.get(r.language) || 0) + 1);
    }
  }

  const topLanguages = [...langCounts.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, 8);

  const topRepos = publicRepos
    .filter((r) => !r.fork)
    .sort((a, b) => (Number(b.stargazers_count) || 0) - (Number(a.stargazers_count) || 0))
    .slice(0, 6)
    .map((r) => ({
      repoId: Number(r.id),
      name: String(r.name || ''),
      description: String(r.description || '').slice(0, 2000),
      url: isHttpUrl(r.html_url) ? r.html_url : '',
      homepage: isHttpUrl(r.homepage) ? r.homepage : '',
      language: r.language || '',
      stars: Number(r.stargazers_count) || 0,
      forks: Number(r.forks_count) || 0,
      updatedAt: r.updated_at ? new Date(r.updated_at) : undefined,
    }));

  const contributionsByDate = {};
  let summed = 0;
  for (const week of calendar?.weeks || []) {
    for (const day of week?.contributionDays || []) {
      if (day?.date) {
        const count = Number(day.contributionCount) || 0;
        contributionsByDate[day.date] = count;
        summed += count;
      }
    }
  }

  return {
    username: profile.login,
    avatarUrl: isHttpUrl(profile.avatar_url) ? profile.avatar_url : '',
    followers: Number(profile.followers) || 0,
    publicRepos: profile.public_repos != null ? Number(profile.public_repos) : publicRepos.length,
    totalStars,
    topLanguages,
    contributionsByDate,
    totalContributions: Number(calendar?.totalContributions ?? summed) || 0,
    topRepos,
  };
}

export async function fetchGithub(username) {
  const token = requireGithubToken();
  const headers = authHeaders(token);

  let profileRes;
  try {
    profileRes = await ghClient.get(`/users/${encodeURIComponent(username)}`, { headers });
  } catch (err) {
    throw buildGithubError(err, username);
  }

  const profile = profileRes.data;
  if (!profile?.login || profile.type === 'Organization') {
    const err = new Error(`GitHub user "${username}" not found.`);
    err.statusCode = 400;
    throw err;
  }

  const to = new Date();
  const from = new Date(to.getTime() - 364 * 24 * 60 * 60 * 1000);

  const [publicRepos, gqlRes] = await Promise.all([
    fetchPublicRepos(profile.login, token),
    ghClient
      .post(
        '/graphql',
        {
          query: CONTRIBUTIONS_QUERY,
          variables: { login: profile.login, from: from.toISOString(), to: to.toISOString() },
        },
        { headers }
      )
      .catch((err) => {
        throw buildGithubError(err, profile.login);
      }),
  ]);

  const gqlErrors = gqlRes.data?.errors;
  if (Array.isArray(gqlErrors) && gqlErrors.length > 0) {
    const rateErr = gqlErrors.find(
      (e) => e.type === 'RATE_LIMITED' || /rate limit/i.test(String(e.message || ''))
    );
    if (rateErr) {
      const e = new Error(formatRetryMessage(gqlRes.headers || {}));
      e.statusCode = 429;
      throw e;
    }
    const notFoundErr = gqlErrors.find((e) => e.type === 'NOT_FOUND');
    if (notFoundErr) {
      const e = new Error(`GitHub user "${profile.login}" not found.`);
      e.statusCode = 400;
      throw e;
    }
    const e = new Error(`GitHub sync is temporarily unavailable for "${profile.login}". Please try again later.`);
    e.statusCode = 502;
    throw e;
  }

  const gqlUser = gqlRes.data?.data?.user;
  if (!gqlUser) {
    const e = new Error(`GitHub user "${profile.login}" not found.`);
    e.statusCode = 400;
    throw e;
  }

  const calendar = gqlUser.contributionsCollection?.contributionCalendar;
  return buildGithubStatsPayload(profile, publicRepos, calendar);
}

export async function getGithubStats(userId) {
  return GithubStats.findOne({ user: userId }).lean();
}

async function githubHandleOf(userId) {
  const user = await User.findById(userId).select('handles.github').lean();
  const handle = normalizeHandle('github', user?.handles?.github);
  if (!handle) {
    const err = new Error('No GitHub handle saved. Add it in Settings first.');
    err.statusCode = 400;
    throw err;
  }
  return handle;
}

function safeHttpUrl(raw) {
  const s = String(raw || '').trim();
  if (!s || s.length > 2000) return '';
  return isHttpUrl(s) ? s : '';
}

async function fetchRepoLanguages(owner, repoName, token, fallbackLanguage) {
  try {
    const res = await ghClient.get(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/languages`,
      { headers: authHeaders(token) }
    );
    const langs = Object.keys(res.data || {})
      .map((l) => String(l).trim().slice(0, 50))
      .filter(Boolean)
      .slice(0, 30);
    if (langs.length > 0) return langs;
  } catch (err) {
    // Re-throw rate limits; fall back to primary language for non-fatal per-repo lookup issues.
    if (isRateLimitResponse(err?.response?.status, err?.response?.headers, err?.response?.data)) {
      throw buildGithubError(err, owner);
    }
  }
  const fb = String(fallbackLanguage || '').trim().slice(0, 50);
  return fb ? [fb] : [];
}

export async function listGithubRepos(userId, { includeForks = false } = {}) {
  const handle = await githubHandleOf(userId);
  const [publicRepos, importedDocs] = await Promise.all([
    fetchPublicRepos(handle),
    Project.find({ user: userId, githubRepoId: { $type: 'number' } }).select('githubRepoId').lean(),
  ]);
  const importedIds = new Set(importedDocs.map((d) => Number(d.githubRepoId)));

  const repos = publicRepos
    .filter((r) => includeForks || !r.fork)
    .map((r) => ({
      repoId: Number(r.id),
      name: String(r.name || ''),
      description: String(r.description || ''),
      url: safeHttpUrl(r.html_url),
      homepage: safeHttpUrl(r.homepage),
      language: r.language || '',
      stars: Number(r.stargazers_count) || 0,
      forks: Number(r.forks_count) || 0,
      fork: Boolean(r.fork),
      updatedAt: r.updated_at || null,
      imported: importedIds.has(Number(r.id)),
    }));

  return { username: handle, repos };
}

export async function importGithubRepos(userId, repoIds) {
  const token = requireGithubToken();
  const handle = await githubHandleOf(userId);
  const publicRepos = await fetchPublicRepos(handle, token);

  const selectedSet = new Set(repoIds.map((id) => Number(id)));
  const candidates = publicRepos.filter((r) => r && r.private === false && selectedSet.has(Number(r.id)));
  if (candidates.length === 0) {
    return { imported: 0, skippedExisting: 0, projects: [] };
  }

  const stacks = await Promise.all(
    candidates.map((r) => fetchRepoLanguages(r.owner?.login || handle, r.name, token, r.language))
  );

  const docs = candidates.map((r, idx) => ({
    user: userId,
    githubRepoId: Number(r.id),
    name: (String(r.name || 'Untitled Repo').trim() || 'Untitled Repo').slice(0, 200),
    description: String(r.description || '').trim().slice(0, 2000),
    stack: stacks[idx],
    repoUrl: safeHttpUrl(r.html_url),
    liveUrl: safeHttpUrl(r.homepage),
    status: 'in-progress',
    featured: false,
  }));

  const ops = docs.map((doc) => ({
    updateOne: {
      filter: { user: userId, githubRepoId: doc.githubRepoId },
      update: { $setOnInsert: doc },
      upsert: true,
    },
  }));

  const result = await Project.bulkWrite(ops, { ordered: false });
  const projects = await Project.find({
    user: userId,
    githubRepoId: { $in: docs.map((d) => d.githubRepoId) },
  })
    .sort({ createdAt: -1 })
    .lean();

  return {
    imported: result.upsertedCount || 0,
    skippedExisting: docs.length - (result.upsertedCount || 0),
    projects,
  };
}
