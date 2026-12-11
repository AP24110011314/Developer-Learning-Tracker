import axios from 'axios';
import { normalizeTopics } from './topics.js';

const CF_API = 'https://codeforces.com/api';
const TIMEOUT_MS = 10000;
const CF_PAGE_SIZE = 1000;
const CF_MAX_PAGES = 100;

const cf = axios.create({ baseURL: CF_API, timeout: TIMEOUT_MS });

function cfError(err, handle) {
  const comment = err.response?.data?.comment || err.message;
  const e = new Error(`Codeforces sync failed for "${handle}": ${comment}`);
  // Handle-not-found and bad responses are client errors, not server crashes.
  e.statusCode = err.response?.status === 400 || /not found|no such handle/i.test(comment) ? 400 : 502;
  return e;
}

/** Pure mapper — exported for unit tests. */
export function mapSubmissionToProblem(sub) {
  const contestId = sub.contestId ?? 'unknown';
  const index = sub.problem?.index ?? '?';
  const rating = sub.problem?.rating;
  const difficulty = rating == null ? 'medium' : rating < 1200 ? 'easy' : rating < 1800 ? 'medium' : 'hard';
  return {
    platform: 'codeforces',
    externalId: `${contestId}-${index}`,
    title: `${contestId}${index} ${sub.problem?.name || 'Unknown'}`,
    url: sub.contestId ? `https://codeforces.com/problemset/problem/${contestId}/${index}` : '',
    difficulty,
    topics: normalizeTopics(sub.problem?.tags || []),
    status: 'solved',
    solvedAt: new Date(sub.creationTimeSeconds * 1000),
    source: 'sync',
  };
}

export async function fetchCodeforces(handle) {
  let info;
  const status = [];
  try {
    const [infoRes, firstStatusRes] = await Promise.all([
      cf.get('/user.info', { params: { handles: handle } }),
      cf.get('/user.status', { params: { handle, from: 1, count: CF_PAGE_SIZE } }),
    ]);
    if (infoRes.data?.status !== 'OK') throw new Error(infoRes.data?.comment || 'user.info failed');
    if (firstStatusRes.data?.status !== 'OK') throw new Error(firstStatusRes.data?.comment || 'user.status failed');
    info = infoRes.data.result[0];
    let batch = firstStatusRes.data.result || [];
    status.push(...batch);

    let page = 1;
    let from = 1 + CF_PAGE_SIZE;
    while (batch.length === CF_PAGE_SIZE && page < CF_MAX_PAGES) {
      const nextRes = await cf.get('/user.status', { params: { handle, from, count: CF_PAGE_SIZE } });
      if (nextRes.data?.status !== 'OK') throw new Error(nextRes.data?.comment || 'user.status failed');
      batch = nextRes.data.result || [];
      status.push(...batch);
      from += CF_PAGE_SIZE;
      page += 1;
    }
  } catch (err) {
    throw cfError(err, handle);
  }

  // Rating history is best-effort only — never fail the sync over it.
  let ratingHistory = [];
  try {
    const r = await cf.get('/user.rating', { params: { handle } });
    if (r.data?.status === 'OK') ratingHistory = r.data.result;
  } catch {
    ratingHistory = [];
  }

  // Dedupe accepted submissions per problem, keeping the earliest solve.
  const byProblem = new Map();
  for (const sub of status) {
    if (sub.verdict !== 'OK' || !sub.problem) continue;
    const key = `${sub.contestId}-${sub.problem.index}`;
    const prev = byProblem.get(key);
    if (!prev || sub.creationTimeSeconds < prev.creationTimeSeconds) byProblem.set(key, sub);
  }
  const problems = [...byProblem.values()].map(mapSubmissionToProblem);

  return {
    problems,
    stats: {
      rating: info.rating,
      maxRating: info.maxRating ?? (ratingHistory.length ? Math.max(...ratingHistory.map((x) => x.newRating)) : undefined),
      totalSolved: problems.length,
      contests: ratingHistory.length,
    },
  };
}
