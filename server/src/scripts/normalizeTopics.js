import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { Problem } from '../models/Problem.js';
import { Goal } from '../models/Goal.js';
import { normalizeTopic, normalizeTopics } from '../services/topics.js';

function arraysEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Normalize existing topics on problems and goal topic filters.
 * Defaults to dry-run (`apply: false`); pass `apply: true` to persist changes.
 */
export async function runTopicMigration({ apply = false } = {}) {
  const problems = await Problem.find({}).select('topics').lean();
  const problemOps = [];
  const sampleChanges = [];

  for (const doc of problems) {
    const before = Array.isArray(doc.topics) ? doc.topics : [];
    const after = normalizeTopics(before);
    if (!arraysEqual(before, after)) {
      problemOps.push({
        updateOne: {
          filter: { _id: doc._id },
          update: { $set: { topics: after } },
        },
      });
      if (sampleChanges.length < 10) {
        sampleChanges.push({ collection: 'problems', id: String(doc._id), before, after });
      }
    }
  }

  const goals = await Goal.find({ 'filter.topic': { $exists: true, $nin: [null, ''] } })
    .select('filter.topic')
    .lean();
  const goalOps = [];

  for (const g of goals) {
    const before = g.filter?.topic;
    if (typeof before !== 'string') continue;
    const after = normalizeTopic(before);
    if (before !== after) {
      goalOps.push({
        updateOne: {
          filter: { _id: g._id },
          update: after ? { $set: { 'filter.topic': after } } : { $unset: { 'filter.topic': '' } },
        },
      });
      if (sampleChanges.length < 10) {
        sampleChanges.push({ collection: 'goals', id: String(g._id), before, after });
      }
    }
  }

  if (apply) {
    if (problemOps.length > 0) await Problem.bulkWrite(problemOps, { ordered: false });
    if (goalOps.length > 0) await Goal.bulkWrite(goalOps, { ordered: false });
  }

  return {
    applied: apply,
    problemsScanned: problems.length,
    problemsModified: problemOps.length,
    goalsScanned: goals.length,
    goalsModified: goalOps.length,
    sampleChanges,
  };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI is required');
    process.exit(1);
  }
  const apply = process.argv.includes('--apply');
  mongoose
    .connect(uri)
    .then(async () => {
      const summary = await runTopicMigration({ apply });
      console.log(JSON.stringify(summary, null, 2));
      await mongoose.disconnect();
    })
    .catch(async (err) => {
      console.error(err);
      await mongoose.disconnect().catch(() => {});
      process.exit(1);
    });
}
