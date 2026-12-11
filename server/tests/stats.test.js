import request from 'supertest';
import { createApp } from '../src/app.js';
import { setupDB, clearDB, teardownDB, registerFixture } from './helpers.js';

const app = createApp();

beforeAll(async () => { await setupDB(); });
afterEach(async () => { await clearDB(); });
afterAll(async () => { await teardownDB(); });

describe('GET /api/stats/insights', () => {
  test('returns weakest topics, average time by difficulty, and 3 user-scoped problems to retry', async () => {
    const { token: tokenA } = await registerFixture(request, app, { username: 'ins_a', email: 'insa@example.com' });
    const { token: tokenB } = await registerFixture(request, app, { username: 'ins_b', email: 'insb@example.com' });

    const seed = [
      // graphs: 2/2 struggle -> 100%
      { title: 'G1', difficulty: 'hard', status: 'stuck', topics: ['graphs'], timeMinutes: 60, solvedAt: '2026-12-01T10:00:00.000Z' },
      { title: 'G2', difficulty: 'medium', status: 'revisit', topics: ['graphs'], timeMinutes: 40, solvedAt: '2026-12-02T10:00:00.000Z' },
      // dp: 1/2 struggle -> 50%
      { title: 'DP1', difficulty: 'hard', status: 'stuck', topics: ['dp'], timeMinutes: 80, solvedAt: '2026-12-03T10:00:00.000Z' },
      { title: 'DP2', difficulty: 'medium', status: 'solved', topics: ['dp'], timeMinutes: 20, solvedAt: '2026-12-04T10:00:00.000Z' },
      // arrays: 0/2 struggle -> should NOT appear in weakestTopics; timeMinutes=0 excluded from avg
      { title: 'A1', difficulty: 'easy', status: 'solved', topics: ['array'], timeMinutes: 10, solvedAt: '2026-12-05T10:00:00.000Z' },
      { title: 'A2', difficulty: 'easy', status: 'solved', topics: ['array'], timeMinutes: 0, solvedAt: '2026-12-06T10:00:00.000Z' },
    ];
    for (const p of seed) {
      await request(app).post('/api/problems').set('Authorization', `Bearer ${tokenA}`).send(p).expect(201);
    }

    // User B adds a problem that must not leak into A's insights
    await request(app)
      .post('/api/problems')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ title: 'B-Only', difficulty: 'easy', status: 'stuck', topics: ['trees'], timeMinutes: 999 })
      .expect(201);

    const resA = await request(app).get('/api/stats/insights').set('Authorization', `Bearer ${tokenA}`);
    expect(resA.status).toBe(200);

    expect(resA.body.weakestTopics).toEqual([
      { topic: 'graphs', total: 2, stuckCount: 1, revisitCount: 1, struggleCount: 2, sharePercent: 100 },
      { topic: 'dynamic programming', total: 2, stuckCount: 1, revisitCount: 0, struggleCount: 1, sharePercent: 50 },
    ]);

    expect(resA.body.avgTimeByDifficulty).toEqual({
      easy: { avgMinutes: 10, count: 1 },
      medium: { avgMinutes: 30, count: 2 },
      hard: { avgMinutes: 70, count: 2 },
    });

    expect(resA.body.retryProblems).toHaveLength(3);
    const retryTitles = resA.body.retryProblems.map((p) => p.title);
    expect(retryTitles).toEqual(['G1', 'DP1', 'G2']);
    expect(retryTitles).not.toContain('B-Only');
  });
});
