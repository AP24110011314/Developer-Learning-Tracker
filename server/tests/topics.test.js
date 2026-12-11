import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Problem } from '../src/models/Problem.js';
import { Goal } from '../src/models/Goal.js';
import { normalizeTopic, normalizeTopics } from '../src/services/topics.js';
import { runTopicMigration } from '../src/scripts/normalizeTopics.js';
import { setupDB, clearDB, teardownDB, registerFixture } from './helpers.js';

const app = createApp();

beforeAll(async () => { await setupDB(); });
afterEach(async () => { await clearDB(); });
afterAll(async () => { await teardownDB(); });

describe('Phase 3 Feature 6: Topic cleanup & migration', () => {
  test('canonicalizes Array/arrays/array and dp -> dynamic programming and deduplicates', () => {
    expect(normalizeTopic('Array')).toBe('array');
    expect(normalizeTopic(' arrays ')).toBe('array');
    expect(normalizeTopic('dp')).toBe('dynamic programming');
    expect(normalizeTopic('  DP  ')).toBe('dynamic programming');
    expect(normalizeTopics(['Array', 'arrays', 'array', 'dp', 'Dynamic Programming', '  Two   Pointers ']))
      .toEqual(['array', 'dynamic programming', 'two pointers']);
  });

  test('normalizes new problems, goal topic filters, and query topic filters', async () => {
    const { token } = await registerFixture(request, app, { username: 'top_u', email: 'topu@example.com' });

    const created = await request(app)
      .post('/api/problems')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'House Robber', topics: ['Array', 'arrays', 'dp'] });
    expect(created.status).toBe(201);
    expect(created.body.topics).toEqual(['array', 'dynamic programming']);

    const byArrays = await request(app)
      .get('/api/problems?topic=arrays')
      .set('Authorization', `Bearer ${token}`);
    expect(byArrays.body.items).toHaveLength(1);

    const byDp = await request(app)
      .get('/api/problems?topic=dp')
      .set('Authorization', `Bearer ${token}`);
    expect(byDp.body.items).toHaveLength(1);

    const goal = await request(app)
      .post('/api/goals')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'DP Goal', metric: 'problems', target: 5, filter: { topic: 'dp' } });
    expect(goal.status).toBe(201);
    expect(goal.body.filter.topic).toBe('dynamic programming');
    expect(goal.body.progress.current).toBe(1);
  });

  test('migration script dry-run previews and apply normalizes legacy data idempotently', async () => {
    const { user } = await registerFixture(request, app, { username: 'mig_u', email: 'migu@example.com' });
    const uid = new mongoose.Types.ObjectId(user.id);

    await Problem.collection.insertMany([
      { user: uid, title: 'Legacy1', topics: ['Array', 'arrays', 'dp'], status: 'solved', difficulty: 'easy', solvedAt: new Date() },
      { user: uid, title: 'Clean1', topics: ['array', 'graphs'], status: 'solved', difficulty: 'medium', solvedAt: new Date() },
    ]);
    await Goal.collection.insertOne({
      user: uid,
      title: 'Legacy Goal',
      metric: 'problems',
      target: 3,
      filter: { topic: 'Arrays' },
      status: 'active',
    });

    const dry = await runTopicMigration({ apply: false });
    expect(dry.applied).toBe(false);
    expect(dry.problemsModified).toBe(1);
    expect(dry.goalsModified).toBe(1);

    const applied = await runTopicMigration({ apply: true });
    expect(applied.applied).toBe(true);
    expect(applied.problemsModified).toBe(1);
    expect(applied.goalsModified).toBe(1);

    const p = await Problem.findOne({ title: 'Legacy1' }).lean();
    expect(p.topics).toEqual(['array', 'dynamic programming']);
    const g = await Goal.findOne({ title: 'Legacy Goal' }).lean();
    expect(g.filter.topic).toBe('array');

    const second = await runTopicMigration({ apply: true });
    expect(second.problemsModified).toBe(0);
    expect(second.goalsModified).toBe(0);
  });
});
