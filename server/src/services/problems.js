import mongoose from 'mongoose';
import { Problem } from '../models/Problem.js';
import { User } from '../models/User.js';
import { dayStartUtc, dayEndUtc, safeTimeZone, toDayKey } from './streak.js';
import { serializeProblemsToCsv, parseImportRows } from './csv.js';
import { normalizeTopic, normalizeTopics } from './topics.js';

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const NEEDS_REVIEW_STATUSES = new Set(['revisit', 'stuck']);
export const REVIEW_INTERVAL_DAYS = [1, 3, 7, 21];

const SORT_MAP = {
  date_desc: { solvedAt: -1, createdAt: -1 },
  date_asc: { solvedAt: 1, createdAt: 1 },
  time_desc: { timeMinutes: -1, solvedAt: -1, createdAt: -1 },
  time_asc: { timeMinutes: 1, solvedAt: -1, createdAt: -1 },
};

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function notFoundError() {
  const err = new Error('Problem not found');
  err.statusCode = 404;
  return err;
}

async function buildProblemFilter(userId, { q, difficulty, topic, status, from, to }) {
  const filter = { user: userId };
  if (difficulty) filter.difficulty = difficulty;
  if (status) filter.status = status;
  if (topic && topic.trim()) {
    const norm = normalizeTopic(topic);
    if (norm) filter.topics = new RegExp(`^${escapeRegex(norm)}$`, 'i');
  }
  if (q && q.trim()) {
    const regex = new RegExp(escapeRegex(q.trim()), 'i');
    filter.$or = [
      { title: regex },
      { topics: regex },
      { platform: regex },
    ];
  }
  if (from || to) {
    const user = await User.findById(userId).select('timezone').lean();
    const tz = safeTimeZone(user?.timezone);
    filter.solvedAt = {};
    if (from) filter.solvedAt.$gte = DATE_ONLY_RE.test(from) ? dayStartUtc(from, tz) : new Date(from);
    if (to) filter.solvedAt.$lte = DATE_ONLY_RE.test(to) ? dayEndUtc(to, tz) : new Date(to);
  }
  return filter;
}

function findSortedProblems(userId, filter, sort = 'date_desc', pagination = null) {
  if (sort === 'difficulty_asc' || sort === 'difficulty_desc') {
    const dir = sort === 'difficulty_asc' ? 1 : -1;
    const matchFilter = { ...filter, user: new mongoose.Types.ObjectId(String(userId)) };
    const pipeline = [
      { $match: matchFilter },
      {
        $addFields: {
          _diffOrder: {
            $switch: {
              branches: [
                { case: { $eq: ['$difficulty', 'easy'] }, then: 1 },
                { case: { $eq: ['$difficulty', 'medium'] }, then: 2 },
                { case: { $eq: ['$difficulty', 'hard'] }, then: 3 },
              ],
              default: 2,
            },
          },
        },
      },
      { $sort: { _diffOrder: dir, solvedAt: -1, createdAt: -1 } },
    ];
    if (pagination) {
      pipeline.push({ $skip: pagination.skip }, { $limit: pagination.limit });
    }
    pipeline.push({ $project: { _diffOrder: 0 } });
    return Problem.aggregate(pipeline);
  }

  const sortSpec = SORT_MAP[sort] || SORT_MAP.date_desc;
  let query = Problem.find(filter).sort(sortSpec);
  if (pagination) {
    query = query.skip(pagination.skip).limit(pagination.limit);
  }
  return query.lean();
}

export async function listProblems(userId, { q, difficulty, topic, status, from, to, sort = 'date_desc', page, limit }) {
  const filter = await buildProblemFilter(userId, { q, difficulty, topic, status, from, to });
  const pg = Math.max(1, page || 1);
  const lim = Math.min(100, Math.max(1, limit || 20));
  const skip = (pg - 1) * lim;

  const [items, total] = await Promise.all([
    findSortedProblems(userId, filter, sort, { skip, limit: lim }),
    Problem.countDocuments(filter),
  ]);

  return { items, page: pg, limit: lim, total, totalPages: Math.ceil(total / lim) };
}

export async function exportProblemsCsv(userId, params) {
  const filter = await buildProblemFilter(userId, params);
  const items = await findSortedProblems(userId, filter, params.sort || 'date_desc', null);
  return serializeProblemsToCsv(items);
}

export async function previewProblemsCsv(userId, csvText) {
  const [user, existing] = await Promise.all([
    User.findById(userId).select('timezone').lean(),
    Problem.find({ user: userId }).select('title platform externalId').lean(),
  ]);
  const { validPayloads: _unused, ...preview } = parseImportRows(csvText, existing, user?.timezone);
  return preview;
}

export async function importProblemsCsv(userId, csvText) {
  const [user, existing] = await Promise.all([
    User.findById(userId).select('timezone').lean(),
    Problem.find({ user: userId }).select('title platform externalId').lean(),
  ]);
  const parsed = parseImportRows(csvText, existing, user?.timezone);
  const now = new Date();
  const docs = parsed.validPayloads.map((p) => ({
    ...p,
    user: userId,
    nextReviewAt: NEEDS_REVIEW_STATUSES.has(p.status) ? now : null,
    reviewCount: 0,
  }));

  if (docs.length > 0) {
    await Problem.insertMany(docs, { ordered: true });
  }

  return {
    imported: docs.length,
    skippedDuplicates: parsed.duplicateCount,
    errorCount: parsed.errorCount,
    errors: parsed.rows.filter((r) => r.state === 'error'),
  };
}

function stripEmptyExternalId(data) {
  if (data && !data.externalId) delete data.externalId;
  return data;
}

export async function createProblem(userId, data) {
  const payload = stripEmptyExternalId({ ...data });
  if (Array.isArray(payload.topics)) payload.topics = normalizeTopics(payload.topics);
  const status = payload.status || 'solved';
  if (NEEDS_REVIEW_STATUSES.has(status)) {
    payload.nextReviewAt = new Date();
    payload.reviewCount = 0;
  } else {
    payload.nextReviewAt = null;
    payload.reviewCount = 0;
  }
  const doc = await Problem.create({ ...payload, user: userId });
  return doc.toObject();
}

export async function getProblem(userId, id) {
  const doc = await Problem.findOne({ _id: id, user: userId }).lean();
  if (!doc) throw notFoundError();
  return doc;
}

export async function updateProblem(userId, id, data) {
  const existing = await Problem.findOne({ _id: id, user: userId }).lean();
  if (!existing) throw notFoundError();

  const payload = stripEmptyExternalId({ ...data });
  if (Array.isArray(payload.topics)) payload.topics = normalizeTopics(payload.topics);
  if (payload.status !== undefined) {
    if (NEEDS_REVIEW_STATUSES.has(payload.status)) {
      if (!NEEDS_REVIEW_STATUSES.has(existing.status) || !existing.nextReviewAt) {
        payload.nextReviewAt = new Date();
        payload.reviewCount = 0;
      }
    } else {
      payload.nextReviewAt = null;
      payload.reviewCount = 0;
    }
  }

  const doc = await Problem.findOneAndUpdate(
    { _id: id, user: userId },
    payload,
    {
      new: true,
      runValidators: true,
    }
  ).lean();
  if (!doc) throw notFoundError();
  return doc;
}

export async function getDueProblems(userId) {
  const user = await User.findById(userId).select('timezone').lean();
  const tz = safeTimeZone(user?.timezone);
  const endOfToday = dayEndUtc(toDayKey(new Date(), tz), tz);

  const items = await Problem.find({
    user: userId,
    status: { $in: ['revisit', 'stuck'] },
    $or: [
      { nextReviewAt: { $lte: endOfToday } },
      { nextReviewAt: null },
    ],
  })
    .sort({ nextReviewAt: 1, solvedAt: -1 })
    .lean();

  return { items, total: items.length };
}

export async function reviewProblem(userId, id, outcome) {
  const doc = await Problem.findOne({ _id: id, user: userId }).lean();
  if (!doc) throw notFoundError();

  if (!NEEDS_REVIEW_STATUSES.has(doc.status)) {
    const err = new Error('Only problems marked revisit or stuck can be reviewed');
    err.statusCode = 400;
    throw err;
  }

  const currentCount = Number(doc.reviewCount) || 0;
  let intervalDays;
  let nextReviewCount;
  if (outcome === 'forgot') {
    intervalDays = 1;
    nextReviewCount = 0;
  } else {
    intervalDays = REVIEW_INTERVAL_DAYS[Math.min(currentCount, REVIEW_INTERVAL_DAYS.length - 1)];
    nextReviewCount = currentCount + 1;
  }

  const nextReviewAt = new Date(Date.now() + intervalDays * 24 * 60 * 60 * 1000);
  const updated = await Problem.findOneAndUpdate(
    { _id: id, user: userId },
    { $set: { nextReviewAt, reviewCount: nextReviewCount } },
    { new: true, runValidators: true }
  ).lean();

  return { ...updated, intervalDays };
}

export async function deleteProblem(userId, id) {
  const doc = await Problem.findOneAndDelete({ _id: id, user: userId }).lean();
  if (!doc) throw notFoundError();
  return doc;
}
