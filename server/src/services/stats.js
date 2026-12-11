import mongoose from 'mongoose';
import { Problem } from '../models/Problem.js';
import { User } from '../models/User.js';
import { computeStreaks, countByDay, toDayKey, shiftDay, weekdayOf, safeTimeZone, dayStartUtc } from './streak.js';

async function getTimezone(userId) {
  const user = await User.findById(userId).select('timezone').lean();
  return safeTimeZone(user?.timezone);
}

async function solvedDates(userId) {
  const docs = await Problem.find({ user: userId, status: 'solved' }).select('solvedAt').lean();
  return docs.map((d) => d.solvedAt);
}

export async function getOverview(userId, now = new Date()) {
  const tz = await getTimezone(userId);
  const dates = await solvedDates(userId);
  const { currentStreak, longestStreak } = computeStreaks(dates, tz, now);

  // This-week count: Monday 00:00 (user tz) through now.
  const todayKey = toDayKey(now, tz);
  let monday = todayKey;
  while (weekdayOf(monday, tz) !== 'Mon') monday = shiftDay(monday, -1);
  const counts = countByDay(dates, tz);
  let thisWeek = 0;
  for (let d = monday; d <= todayKey; d = shiftDay(d, 1)) {
    thisWeek += counts[d] || 0;
  }

  return {
    totalSolved: dates.length,
    currentStreak,
    longestStreak,
    thisWeek,
    timezone: tz,
  };
}

export async function getHeatmap(userId, year) {
  const tz = await getTimezone(userId);
  const y = year || Number(toDayKey(new Date(), tz).slice(0, 4));
  const from = dayStartUtc(`${y}-01-01`, tz);
  const to = dayStartUtc(`${y + 1}-01-01`, tz);
  const docs = await Problem.find({
    user: userId,
    status: 'solved',
    solvedAt: { $gte: from, $lt: to },
  })
    .select('solvedAt')
    .lean();
  return { year: y, timezone: tz, counts: countByDay(docs.map((d) => d.solvedAt), tz) };
}

export async function getTopics(userId, limit = 20) {
  const rows = await Problem.aggregate([
    { $match: { user: new mongoose.Types.ObjectId(userId), status: 'solved' } },
    { $unwind: '$topics' },
    { $group: { _id: '$topics', count: { $sum: 1 } } },
    { $sort: { count: -1 } },
    { $limit: limit },
  ]);
  return rows.map((r) => ({ topic: r._id, count: r.count }));
}

export async function getDifficulty(userId) {
  const rows = await Problem.aggregate([
    { $match: { user: new mongoose.Types.ObjectId(userId), status: 'solved' } },
    { $group: { _id: '$difficulty', count: { $sum: 1 } } },
  ]);
  const out = { easy: 0, medium: 0, hard: 0 };
  for (const r of rows) out[r._id] = r.count;
  return out;
}

export async function getWeekly(userId, weeks = 12, now = new Date()) {
  const tz = await getTimezone(userId);
  const dates = await solvedDates(userId);
  const counts = countByDay(dates, tz);

  const todayKey = toDayKey(now, tz);
  let monday = todayKey;
  while (weekdayOf(monday, tz) !== 'Mon') monday = shiftDay(monday, -1);

  const result = [];
  for (let w = weeks - 1; w >= 0; w--) {
    const start = shiftDay(monday, -7 * w);
    let count = 0;
    for (let i = 0; i < 7; i++) count += counts[shiftDay(start, i)] || 0;
    result.push({ weekStart: start, count });
  }
  return { weeks: result, timezone: tz };
}

export async function getInsights(userId) {
  const uid = new mongoose.Types.ObjectId(String(userId));

  const [topicRows, timeRows, candidateProblems] = await Promise.all([
    Problem.aggregate([
      { $match: { user: uid } },
      { $unwind: '$topics' },
      {
        $group: {
          _id: '$topics',
          total: { $sum: 1 },
          stuckCount: { $sum: { $cond: [{ $eq: ['$status', 'stuck'] }, 1, 0] } },
          revisitCount: { $sum: { $cond: [{ $eq: ['$status', 'revisit'] }, 1, 0] } },
          struggleCount: { $sum: { $cond: [{ $in: ['$status', ['stuck', 'revisit']] }, 1, 0] } },
        },
      },
      { $match: { struggleCount: { $gt: 0 } } },
      {
        $addFields: {
          struggleRate: { $divide: ['$struggleCount', '$total'] },
          sharePercent: { $round: [{ $multiply: [{ $divide: ['$struggleCount', '$total'] }, 100] }, 0] },
        },
      },
      { $sort: { struggleRate: -1, struggleCount: -1, total: -1, _id: 1 } },
      { $limit: 5 },
    ]),
    Problem.aggregate([
      { $match: { user: uid, timeMinutes: { $gt: 0 } } },
      {
        $group: {
          _id: '$difficulty',
          avgMinutes: { $avg: '$timeMinutes' },
          count: { $sum: 1 },
        },
      },
    ]),
    Problem.find({ user: userId })
      .select('title platform url difficulty topics status timeMinutes solvedAt nextReviewAt reviewCount')
      .lean(),
  ]);

  const weakestTopics = topicRows.map((r) => ({
    topic: r._id,
    total: r.total,
    stuckCount: r.stuckCount,
    revisitCount: r.revisitCount,
    struggleCount: r.struggleCount,
    sharePercent: r.sharePercent,
  }));

  const avgTimeByDifficulty = {
    easy: { avgMinutes: null, count: 0 },
    medium: { avgMinutes: null, count: 0 },
    hard: { avgMinutes: null, count: 0 },
  };
  for (const r of timeRows) {
    if (avgTimeByDifficulty[r._id]) {
      avgTimeByDifficulty[r._id] = {
        avgMinutes: Math.round(r.avgMinutes),
        count: r.count,
      };
    }
  }

  const statusPriority = { stuck: 0, revisit: 1, solved: 2 };
  const diffPriority = { hard: 0, medium: 1, easy: 2 };
  const sortedCandidates = [...candidateProblems].sort((a, b) => {
    const sp = (statusPriority[a.status] ?? 2) - (statusPriority[b.status] ?? 2);
    if (sp !== 0) return sp;
    if (a.status !== 'solved' && b.status !== 'solved') {
      const aDue = a.nextReviewAt ? new Date(a.nextReviewAt).getTime() : 0;
      const bDue = b.nextReviewAt ? new Date(b.nextReviewAt).getTime() : 0;
      if (aDue !== bDue) return aDue - bDue;
    } else {
      const dp = (diffPriority[a.difficulty] ?? 1) - (diffPriority[b.difficulty] ?? 1);
      if (dp !== 0) return dp;
    }
    return new Date(a.solvedAt || 0).getTime() - new Date(b.solvedAt || 0).getTime();
  });

  const retryProblems = sortedCandidates.slice(0, 3).map((p) => ({
    ...p,
    retryReason:
      p.status === 'stuck'
        ? 'Marked stuck'
        : p.status === 'revisit'
          ? 'Marked revisit'
          : 'Old solve refresh',
  }));

  return {
    weakestTopics,
    avgTimeByDifficulty,
    retryProblems,
  };
}
