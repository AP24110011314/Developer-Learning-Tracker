import { describe, test, expect, beforeAll, afterAll, beforeEach } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { User } from '../src/models/User.js';
import { setupDB, teardownDB, clearDB, registerFixture } from './helpers.js';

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
});

describe('Goals date inclusivity and clearing (Bugs #2 & #5)', () => {
  test('startDate and deadline are both inclusive in the user timezone (IST)', async () => {
    const { token } = await registerFixture(request, app, { username: 'goaluser', email: 'goal@example.com' });
    // User default timezone is Asia/Kolkata (UTC+5:30).
    // Seed problems:
    // 1. 2026-12-01 01:00 IST == 2026-11-30T19:30:00Z (on startDate)
    // 2. 2026-12-04 22:00 IST == 2026-12-04T16:30:00Z (on deadline day!)
    // 3. 2026-12-05 00:30 IST == 2026-12-04T19:00:00Z (day AFTER deadline in IST - must be excluded)
    const dates = [
      '2026-11-30T19:30:00.000Z',
      '2026-12-04T16:30:00.000Z',
      '2026-12-04T19:00:00.000Z',
    ];
    for (let i = 0; i < dates.length; i++) {
      await request(app)
        .post('/api/problems')
        .set('Authorization', `Bearer ${token}`)
        .send({ title: `G${i}`, difficulty: 'easy', topics: ['dp'], status: 'solved', solvedAt: dates[i] });
    }

    const goal = await request(app)
      .post('/api/goals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Dec 1-4 DP',
        metric: 'problems',
        target: 5,
        filter: { difficulty: 'easy', topic: 'dp' },
        startDate: '2026-12-01T00:00:00.000Z',
        deadline: '2026-12-04T00:00:00.000Z',
      });
    expect(goal.status).toBe(201);
    expect(goal.body.progress.current).toBe(2);
  });

  test('can explicitly clear goal filter, startDate, and deadline on update', async () => {
    const { token } = await registerFixture(request, app, { username: 'goalclr', email: 'goalclr@example.com' });
    const created = await request(app)
      .post('/api/goals')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Clear Test',
        metric: 'problems',
        target: 5,
        filter: { difficulty: 'easy', topic: 'dp' },
        startDate: '2026-12-01T00:00:00.000Z',
        deadline: '2026-12-10T00:00:00.000Z',
      });
    expect(created.status).toBe(201);

    const updated = await request(app)
      .put(`/api/goals/${created.body._id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        filter: { difficulty: null, topic: null },
        startDate: null,
        deadline: null,
      });
    expect(updated.status).toBe(200);
    expect(updated.body.filter?.difficulty).toBeUndefined();
    expect(updated.body.filter?.topic).toBeUndefined();
    expect(updated.body.startDate).toBeUndefined();
    expect(updated.body.deadline).toBeUndefined();
  });
});

describe('Projects URL validation (Bug #7)', () => {
  test('rejects javascript: URLs in repoUrl and liveUrl, allows http/https', async () => {
    const { token } = await registerFixture(request, app, { username: 'projuser', email: 'proj@example.com' });
    const badRepo = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'XSS1', repoUrl: 'javascript:alert(1)' });
    expect(badRepo.status).toBe(400);

    const badLive = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'XSS2', liveUrl: 'javascript:alert(2)' });
    expect(badLive.status).toBe(400);

    const good = await request(app)
      .post('/api/projects')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Good', repoUrl: 'https://github.com/a/b', liveUrl: 'http://localhost:3000', featured: true });
    expect(good.status).toBe(201);
  });
});

describe('Timezone validation and fallback (Bug #6)', () => {
  test('rejects invalid timezone on PATCH /api/auth/me', async () => {
    const { token } = await registerFixture(request, app, { username: 'tzuser', email: 'tz@example.com' });
    const res = await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ timezone: 'India' });
    expect(res.status).toBe(400);
  });

  test('/stats/overview falls back safely if DB already has an invalid timezone', async () => {
    const { token, user } = await registerFixture(request, app, { username: 'badtz', email: 'badtz@example.com' });
    await User.updateOne({ _id: user.id }, { $set: { timezone: 'India' } });
    await request(app)
      .post('/api/problems')
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'P1', status: 'solved' });

    const ov = await request(app).get('/api/stats/overview').set('Authorization', `Bearer ${token}`);
    expect(ov.status).toBe(200);
    expect(ov.body.totalSolved).toBe(1);
  });
});
