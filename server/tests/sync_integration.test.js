import { describe, test, expect, beforeAll, afterAll, beforeEach, jest } from '@jest/globals';
import request from 'supertest';
import { Problem } from '../src/models/Problem.js';
import { setupDB, teardownDB, clearDB, registerFixture } from './helpers.js';

let cfGetMock = jest.fn();
let lcPostMock = jest.fn();

jest.unstable_mockModule('axios', () => ({
  default: {
    create: jest.fn((config = {}) => {
      if ((config.baseURL || '').includes('codeforces')) {
        return { get: (...args) => cfGetMock(...args) };
      }
      if ((config.baseURL || '').includes('leetcode')) {
        return { post: (...args) => lcPostMock(...args) };
      }
      return { get: jest.fn(), post: jest.fn() };
    }),
  },
}));

const { createApp } = await import('../src/app.js');
const { clearSyncCooldown } = await import('../src/middleware/syncCooldown.js');

let app;

beforeAll(async () => {
  await setupDB();
  app = createApp();
}, 120000);

afterAll(async () => {
  await teardownDB();
});

beforeEach(async () => {
  await clearDB();
  clearSyncCooldown();
  cfGetMock = jest.fn();
  lcPostMock = jest.fn();
});

describe('Sync bug fixes (Bugs #8, #10, #11)', () => {
  test('Bug #8: failed sync does not start 3-minute cooldown; parallel syncs are blocked', async () => {
    const { token } = await registerFixture(request, app, { username: 'syncu1', email: 'syncu1@example.com' });

    // Missing handle fails with 400 and must NOT trigger 429 on retry.
    const r1 = await request(app).post('/api/sync/codeforces').set('Authorization', `Bearer ${token}`);
    expect(r1.status).toBe(400);
    const r2 = await request(app).post('/api/sync/codeforces').set('Authorization', `Bearer ${token}`);
    expect(r2.status).toBe(400);

    // Save handle and simulate platform failure -> still must NOT trigger cooldown.
    await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ handles: { codeforces: 'tourist' } });

    cfGetMock.mockRejectedValue(new Error('network down'));
    const fail1 = await request(app).post('/api/sync/codeforces').set('Authorization', `Bearer ${token}`);
    expect(fail1.status).toBe(502);

    // Next attempt succeeds immediately (no 429) because previous attempt failed.
    let releaseFirst;
    const gate = new Promise((resolve) => {
      releaseFirst = resolve;
    });
    cfGetMock.mockImplementation(async (path) => {
      if (path === '/user.info') {
        await gate;
        return { data: { status: 'OK', result: [{ handle: 'tourist', rating: 3500, maxRating: 3800 }] } };
      }
      if (path === '/user.status') return { data: { status: 'OK', result: [] } };
      return { data: { status: 'OK', result: [] } };
    });

    // Launch two parallel requests while first is in-flight
    let inFlightStarted;
    const startedPromise = new Promise((resolve) => {
      inFlightStarted = resolve;
    });
    cfGetMock.mockImplementation(async (path) => {
      if (path === '/user.info') {
        inFlightStarted();
        await gate;
        return { data: { status: 'OK', result: [{ handle: 'tourist', rating: 3500, maxRating: 3800 }] } };
      }
      if (path === '/user.status') return { data: { status: 'OK', result: [] } };
      return { data: { status: 'OK', result: [] } };
    });

    const p1 = new Promise((resolve, reject) => {
      request(app)
        .post('/api/sync/codeforces')
        .set('Authorization', `Bearer ${token}`)
        .end((err, res) => (err ? reject(err) : resolve(res)));
    });
    await startedPromise;
    const p2 = await request(app).post('/api/sync/codeforces').set('Authorization', `Bearer ${token}`);
    expect(p2.status).toBe(429);

    releaseFirst();
    const res1 = await p1;
    expect(res1.status).toBe(200);

    // After SUCCESS, 3-minute cooldown IS active.
    const afterSuccess = await request(app).post('/api/sync/codeforces').set('Authorization', `Bearer ${token}`);
    expect(afterSuccess.status).toBe(429);
  });

  test('Bug #10: Codeforces sync fetches full paginated history beyond 100 submissions', async () => {
    const { token } = await registerFixture(request, app, { username: 'cfuser', email: 'cf@example.com' });
    await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ handles: { codeforces: 'bigaccount' } });

    cfGetMock.mockImplementation(async (path, { params } = {}) => {
      if (path === '/user.info') {
        return { data: { status: 'OK', result: [{ handle: 'bigaccount', rating: 2000, maxRating: 2100 }] } };
      }
      if (path === '/user.rating') {
        return { data: { status: 'OK', result: [] } };
      }
      if (path === '/user.status') {
        const from = params.from;
        const count = params.count;
        // Simulate 1050 submissions total across 2 pages when page size <= 1000
        const total = 1050;
        const end = Math.min(total, from + count - 1);
        const batch = [];
        for (let i = from; i <= end; i++) {
          batch.push({
            contestId: 1000 + i,
            creationTimeSeconds: 1700000000 + i,
            verdict: 'OK',
            problem: { index: 'A', name: `Prob ${i}`, rating: 1200, tags: ['math'] },
          });
        }
        return { data: { status: 'OK', result: batch } };
      }
      throw new Error(`Unexpected path ${path}`);
    });

    const res = await request(app).post('/api/sync/codeforces').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.imported).toBe(1050);
    expect(res.body.newProblems).toBe(1050);
    expect(res.body.stats.totalSolved).toBe(1050);
  });

  test('Bug #11: failed LeetCode detail lookup is repaired on a later sync without overwriting notes or status', async () => {
    const { token, user } = await registerFixture(request, app, { username: 'lcuser', email: 'lc@example.com' });
    await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ handles: { leetcode: 'lc_dev' } });

    // First sync: question detail lookup fails -> stored as medium with empty topics
    lcPostMock.mockImplementation(async (_url, body) => {
      if (body.query.includes('matchedUser')) {
        return {
          data: {
            data: {
              matchedUser: {
                username: 'lc_dev',
                submitStatsGlobal: { acSubmissionNum: [{ difficulty: 'Hard', count: 1 }] },
              },
              recentAcSubmissionList: [
                { id: '1', title: 'Median of Two Sorted Arrays', titleSlug: 'median-of-two-sorted-arrays', timestamp: '1700000000' },
              ],
            },
          },
        };
      }
      throw new Error('LeetCode detail rate limited');
    });

    const sync1 = await request(app).post('/api/sync/leetcode').set('Authorization', `Bearer ${token}`);
    expect(sync1.status).toBe(200);
    expect(sync1.body.newProblems).toBe(1);

    const doc1 = await Problem.findOne({ user: user.id, externalId: 'median-of-two-sorted-arrays' });
    expect(doc1.difficulty).toBe('medium');
    expect(doc1.topics).toEqual([]);

    // User adds notes and changes status to 'revisit'
    await request(app)
      .put(`/api/problems/${doc1._id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ notes: 'Binary search partition', status: 'revisit' });

    // Second sync: detail lookup succeeds -> difficulty becomes 'hard', topics populated, notes & status preserved!
    clearSyncCooldown();
    lcPostMock.mockImplementation(async (_url, body) => {
      if (body.query.includes('matchedUser')) {
        return {
          data: {
            data: {
              matchedUser: {
                username: 'lc_dev',
                submitStatsGlobal: { acSubmissionNum: [{ difficulty: 'Hard', count: 1 }] },
              },
              recentAcSubmissionList: [
                { id: '1', title: 'Median of Two Sorted Arrays', titleSlug: 'median-of-two-sorted-arrays', timestamp: '1700000000' },
              ],
            },
          },
        };
      }
      return {
        data: {
          data: {
            question: { difficulty: 'Hard', topicTags: [{ name: 'Binary Search' }, { name: 'Array' }] },
          },
        },
      };
    });

    const sync2 = await request(app).post('/api/sync/leetcode').set('Authorization', `Bearer ${token}`);
    expect(sync2.status).toBe(200);
    expect(sync2.body.newProblems).toBe(0);

    const doc2 = await Problem.findById(doc1._id).lean();
    expect(doc2.difficulty).toBe('hard');
    expect(doc2.topics).toEqual(['binary search', 'array']);
    expect(doc2.notes).toBe('Binary search partition');
    expect(doc2.status).toBe('revisit');
  });

  test('Phase 3 Feature 3: GET /api/sync/status returns LeetCode difficulty totals & Codeforces rating separately from logged counts', async () => {
    const { token: tokenA } = await registerFixture(request, app, { username: 'stat_a', email: 'stata@example.com' });
    const { token: tokenB } = await registerFixture(request, app, { username: 'stat_b', email: 'statb@example.com' });

    await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ handles: { leetcode: 'lc_stat', codeforces: 'cf_stat' } });

    lcPostMock.mockImplementation(async (_url, body) => {
      if (body.query.includes('matchedUser')) {
        return {
          data: {
            data: {
              matchedUser: {
                username: 'lc_stat',
                submitStatsGlobal: {
                  acSubmissionNum: [
                    { difficulty: 'All', count: 150 },
                    { difficulty: 'Easy', count: 70 },
                    { difficulty: 'Medium', count: 60 },
                    { difficulty: 'Hard', count: 20 },
                  ],
                },
              },
              recentAcSubmissionList: [],
            },
          },
        };
      }
      return { data: { data: { question: null } } };
    });

    cfGetMock.mockImplementation(async (path) => {
      if (path === '/user.info') {
        return { data: { status: 'OK', result: [{ handle: 'cf_stat', rating: 1620, maxRating: 1710 }] } };
      }
      return { data: { status: 'OK', result: [] } };
    });

    await request(app).post('/api/sync/leetcode').set('Authorization', `Bearer ${tokenA}`).expect(200);
    await request(app).post('/api/sync/codeforces').set('Authorization', `Bearer ${tokenA}`).expect(200);

    const statusA = await request(app).get('/api/sync/status').set('Authorization', `Bearer ${tokenA}`);
    expect(statusA.status).toBe(200);
    const lc = statusA.body.find((s) => s.platform === 'leetcode');
    const cf = statusA.body.find((s) => s.platform === 'codeforces');
    expect(lc.totalSolved).toBe(150);
    expect(lc.byDifficulty).toEqual({ easy: 70, medium: 60, hard: 20 });
    expect(lc.lastSyncedAt).toBeTruthy();
    expect(cf.rating).toBe(1620);
    expect(cf.maxRating).toBe(1710);
    expect(cf.lastSyncedAt).toBeTruthy();

    // Logged stats remain 0 (PlatformStats are kept separate from logged problems)
    const overviewA = await request(app).get('/api/stats/overview').set('Authorization', `Bearer ${tokenA}`);
    expect(overviewA.body.totalSolved).toBe(0);

    // User B does not see A's PlatformStats
    const statusB = await request(app).get('/api/sync/status').set('Authorization', `Bearer ${tokenB}`);
    expect(statusB.status).toBe(200);
    expect(statusB.body).toEqual([]);
  });
});
