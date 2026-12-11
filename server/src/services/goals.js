import { Goal } from '../models/Goal.js';
import { Problem } from '../models/Problem.js';
import { Project } from '../models/Project.js';
import { User } from '../models/User.js';
import { computeStreaks, dayStartUtc, dayEndUtc, toIntendedDayKey, safeTimeZone } from './streak.js';
import { normalizeTopic } from './topics.js';

function notFoundError(what) {
  const err = new Error(`${what} not found`);
  err.statusCode = 404;
  return err;
}

/** Progress is always computed on read from live data — never stored. */
export async function computeProgress(userId, goal) {
  let current = 0;
  if (goal.metric === 'problems') {
    const match = { user: goal.user, status: 'solved' };
    if (goal.filter?.difficulty) match.difficulty = goal.filter.difficulty;
    if (goal.filter?.topic) {
      const norm = normalizeTopic(goal.filter.topic);
      if (norm) match.topics = norm;
    }
    if (goal.startDate || goal.deadline) {
      const user = await User.findById(userId).select('timezone').lean();
      const tz = safeTimeZone(user?.timezone);
      match.solvedAt = {};
      if (goal.startDate) match.solvedAt.$gte = dayStartUtc(toIntendedDayKey(goal.startDate, tz), tz);
      if (goal.deadline) match.solvedAt.$lte = dayEndUtc(toIntendedDayKey(goal.deadline, tz), tz);
    }
    current = await Problem.countDocuments(match);
  } else if (goal.metric === 'streak') {
    const docs = await Problem.find({ user: goal.user, status: 'solved' }).select('solvedAt').lean();
    const user = await User.findById(userId).select('timezone').lean();
    current = computeStreaks(
      docs.map((d) => d.solvedAt),
      safeTimeZone(user?.timezone)
    ).currentStreak;
  } else if (goal.metric === 'projects') {
    current = await Project.countDocuments({ user: goal.user });
  }
  const percent = goal.target > 0 ? Math.min(100, Math.round((current / goal.target) * 100)) : 0;
  return { current, target: goal.target, percent };
}

export function withProgress(userId, goalDoc) {
  return computeProgress(userId, goalDoc).then((progress) => ({
    ...goalDoc,
    progress,
  }));
}

export async function listGoals(userId) {
  const goals = await Goal.find({ user: userId }).sort({ createdAt: -1 }).lean();
  return Promise.all(goals.map((g) => withProgress(userId, g)));
}

function sanitizeCreateData(data) {
  const clean = { ...data };
  if (!clean.startDate) delete clean.startDate;
  if (!clean.deadline) delete clean.deadline;
  if (clean.filter == null) {
    delete clean.filter;
  } else {
    const f = {};
    if (clean.filter.difficulty) f.difficulty = clean.filter.difficulty;
    const normTopic = clean.filter.topic ? normalizeTopic(clean.filter.topic) : '';
    if (normTopic) f.topic = normTopic;
    if (Object.keys(f).length > 0) clean.filter = f;
    else delete clean.filter;
  }
  return clean;
}

export async function createGoal(userId, data) {
  const doc = await Goal.create({ ...sanitizeCreateData(data), user: userId });
  return withProgress(userId, doc.toObject());
}

export async function getGoal(userId, id) {
  const doc = await Goal.findOne({ _id: id, user: userId }).lean();
  if (!doc) throw notFoundError('Goal');
  return withProgress(userId, doc);
}

export async function updateGoal(userId, id, data) {
  const $set = {};
  const $unset = {};
  for (const k of ['title', 'metric', 'target', 'status']) {
    if (data[k] !== undefined) $set[k] = data[k];
  }
  for (const k of ['startDate', 'deadline']) {
    if (data[k] === null || data[k] === '') $unset[k] = '';
    else if (data[k] !== undefined) $set[k] = new Date(data[k]);
  }
  if (data.filter === null) {
    $unset.filter = '';
  } else if (data.filter !== undefined) {
    if (data.filter.difficulty === null || data.filter.difficulty === '') {
      $unset['filter.difficulty'] = '';
    } else if (data.filter.difficulty !== undefined) {
      $set['filter.difficulty'] = data.filter.difficulty;
    }
    if (data.filter.topic === null || (typeof data.filter.topic === 'string' && !normalizeTopic(data.filter.topic))) {
      $unset['filter.topic'] = '';
    } else if (data.filter.topic !== undefined) {
      $set['filter.topic'] = normalizeTopic(data.filter.topic);
    }
  }
  const updateOp = {};
  if (Object.keys($set).length) updateOp.$set = $set;
  if (Object.keys($unset).length) updateOp.$unset = $unset;

  const doc = await Goal.findOneAndUpdate({ _id: id, user: userId }, updateOp, {
    new: true,
    runValidators: true,
  }).lean();
  if (!doc) throw notFoundError('Goal');
  return withProgress(userId, doc);
}

export async function deleteGoal(userId, id) {
  const doc = await Goal.findOneAndDelete({ _id: id, user: userId }).lean();
  if (!doc) throw notFoundError('Goal');
  return doc;
}
