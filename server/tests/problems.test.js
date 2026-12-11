import { describe, test, expect, beforeAll, afterAll, beforeEach } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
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

async function twoUsers() {
  const a = await registerFixture(request, app, { username: 'userA', email: 'a@example.com' });
  const b = await registerFixture(request, app, { username: 'userB', email: 'b@example.com' });
  return { a, b };
}

describe('problems CRUD', () => {
  test('creates, reads, updates, and deletes a problem', async () => {
    const { a } = await twoUsers();
    const created = await request(app)
      .post('/api/problems')
      .set('Authorization', `Bearer ${a.token}`)
      .send({ title: 'Two Sum', difficulty: 'easy', topics: ['array'] });
    expect(created.status).toBe(201);
    expect(created.body.title).toBe('Two Sum');

    const id = created.body._id;
    const got = await request(app).get(`/api/problems/${id}`).set('Authorization', `Bearer ${a.token}`);
    expect(got.status).toBe(200);

    const updated = await request(app)
      .put(`/api/problems/${id}`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ status: 'revisit' });
    expect(updated.status).toBe(200);
    expect(updated.body.status).toBe('revisit');

    const deleted = await request(app).delete(`/api/problems/${id}`).set('Authorization', `Bearer ${a.token}`);
    expect(deleted.status).toBe(200);
    const gone = await request(app).get(`/api/problems/${id}`).set('Authorization', `Bearer ${a.token}`);
    expect(gone.status).toBe(404);
  });

  test('filters by difficulty/topic/status and paginates', async () => {
    const { a } = await twoUsers();
    const auth = (r) => r.set('Authorization', `Bearer ${a.token}`);
    for (let i = 1; i <= 5; i++) {
      await request(app).post('/api/problems').set('Authorization', `Bearer ${a.token}`).send({
        title: `P${i}`,
        difficulty: i <= 3 ? 'easy' : 'hard',
        topics: i % 2 ? ['array'] : ['dp'],
        status: 'solved',
      });
    }
    const easy = await auth(request(app).get('/api/problems?difficulty=easy'));
    expect(easy.body.total).toBe(3);
    const topic = await auth(request(app).get('/api/problems?topic=array'));
    expect(topic.body.total).toBe(3);
    const page = await auth(request(app).get('/api/problems?limit=2&page=2'));
    expect(page.body.items.length).toBe(2);
    expect(page.body.page).toBe(2);
    expect(page.body.totalPages).toBe(3);
  });

  test('rejects invalid difficulty with 400', async () => {
    const { a } = await twoUsers();
    const res = await request(app)
      .post('/api/problems')
      .set('Authorization', `Bearer ${a.token}`)
      .send({ title: 'X', difficulty: 'insane' });
    expect(res.status).toBe(400);
    expect(res.body.message).toBeDefined();
  });

  test('requires auth on all routes', async () => {
    expect((await request(app).get('/api/problems')).status).toBe(401);
    expect((await request(app).post('/api/problems').send({ title: 'X' })).status).toBe(401);
  });
});

describe('user scoping', () => {
  test('user A cannot read, update, or delete user B’s problem', async () => {
    const { a, b } = await twoUsers();
    const created = await request(app)
      .post('/api/problems')
      .set('Authorization', `Bearer ${a.token}`)
      .send({ title: 'A secret', difficulty: 'easy' });
    const id = created.body._id;

    expect((await request(app).get(`/api/problems/${id}`).set('Authorization', `Bearer ${b.token}`)).status).toBe(404);
    expect(
      (await request(app).put(`/api/problems/${id}`).set('Authorization', `Bearer ${b.token}`).send({ title: 'hijack' })).status
    ).toBe(404);
    expect((await request(app).delete(`/api/problems/${id}`).set('Authorization', `Bearer ${b.token}`)).status).toBe(404);

    // B's list is empty and A's problem is untouched.
    const listB = await request(app).get('/api/problems').set('Authorization', `Bearer ${b.token}`);
    expect(listB.body.total).toBe(0);
    const stillThere = await request(app).get(`/api/problems/${id}`).set('Authorization', `Bearer ${a.token}`);
    expect(stillThere.status).toBe(200);
    expect(stillThere.body.title).toBe('A secret');
  });
});

describe('Phase 2 bug fixes (clearing, date-only `to`, URL safety)', () => {
  test('Bug #2: allows explicitly clearing url, topics, and notes', async () => {
    const { a } = await twoUsers();
    const created = await request(app)
      .post('/api/problems')
      .set('Authorization', `Bearer ${a.token}`)
      .send({
        title: 'Clear Me',
        url: 'https://leetcode.com/problems/two-sum/',
        topics: ['array', 'dp'],
        notes: 'Initial note',
      });
    expect(created.status).toBe(201);

    const updated = await request(app)
      .put(`/api/problems/${created.body._id}`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ url: '', topics: [], notes: '' });
    expect(updated.status).toBe(200);
    expect(updated.body.url).toBe('');
    expect(updated.body.topics).toEqual([]);
    expect(updated.body.notes).toBe('');
  });

  test('Bug #5: date-only `from` and `to` filters are inclusive in the user timezone', async () => {
    const { a } = await twoUsers();
    // Default timezone is Asia/Kolkata (UTC+5:30).
    // 2026-12-01 01:00 IST == 2026-11-30T19:30:00Z (Dec 1 IST)
    // 2026-12-04 22:00 IST == 2026-12-04T16:30:00Z (Dec 4 IST)
    // 2026-12-05 00:30 IST == 2026-12-04T19:00:00Z (Dec 5 IST - excluded)
    await request(app).post('/api/problems').set('Authorization', `Bearer ${a.token}`).send({
      title: 'Dec1-EarlyIST',
      solvedAt: '2026-11-30T19:30:00.000Z',
    });
    await request(app).post('/api/problems').set('Authorization', `Bearer ${a.token}`).send({
      title: 'Dec4-NightIST',
      solvedAt: '2026-12-04T16:30:00.000Z',
    });
    await request(app).post('/api/problems').set('Authorization', `Bearer ${a.token}`).send({
      title: 'Dec5-EarlyIST',
      solvedAt: '2026-12-04T19:00:00.000Z',
    });

    const res = await request(app)
      .get('/api/problems?from=2026-12-01&to=2026-12-04')
      .set('Authorization', `Bearer ${a.token}`);
    expect(res.status).toBe(200);
    const titles = res.body.items.map((i) => i.title);
    expect(titles).toContain('Dec1-EarlyIST');
    expect(titles).toContain('Dec4-NightIST');
    expect(titles).not.toContain('Dec5-EarlyIST');
  });

  test('Bug #7: rejects javascript: URLs and allows http/https on problems', async () => {
    const { a } = await twoUsers();
    const bad = await request(app)
      .post('/api/problems')
      .set('Authorization', `Bearer ${a.token}`)
      .send({ title: 'XSS', url: 'javascript:alert(1)' });
    expect(bad.status).toBe(400);

    const good = await request(app)
      .post('/api/problems')
      .set('Authorization', `Bearer ${a.token}`)
      .send({ title: 'OK', url: 'https://example.com/prob' });
    expect(good.status).toBe(201);
  });
});

describe('Phase 3 Feature 1: Revision queue', () => {
  test('revisit and stuck problems get nextReviewAt and reviewCount, and review schedules 1, 3, 7, 21 then Forgot resets to 1 without changing solvedAt', async () => {
    const { a, b } = await twoUsers();
    const solvedAt = '2026-12-01T10:00:00.000Z';

    const solvedDoc = await request(app)
      .post('/api/problems')
      .set('Authorization', `Bearer ${a.token}`)
      .send({ title: 'Solved One', status: 'solved', solvedAt });
    expect(solvedDoc.status).toBe(201);
    expect(solvedDoc.body.nextReviewAt).toBeNull();
    expect(solvedDoc.body.reviewCount).toBe(0);

    const revDoc = await request(app)
      .post('/api/problems')
      .set('Authorization', `Bearer ${a.token}`)
      .send({ title: 'Revisit Me', status: 'revisit', solvedAt });
    expect(revDoc.status).toBe(201);
    expect(revDoc.body.nextReviewAt).toBeTruthy();
    expect(revDoc.body.reviewCount).toBe(0);

    // Transition solved -> stuck enters queue.
    const stuckDoc = await request(app)
      .put(`/api/problems/${solvedDoc.body._id}`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ status: 'stuck' });
    expect(stuckDoc.status).toBe(200);
    expect(stuckDoc.body.nextReviewAt).toBeTruthy();
    expect(stuckDoc.body.reviewCount).toBe(0);

    // Due endpoint returns both for A, nothing for B.
    const dueA = await request(app).get('/api/problems/due').set('Authorization', `Bearer ${a.token}`);
    expect(dueA.status).toBe(200);
    expect(dueA.body.items.map((p) => p._id)).toEqual(expect.arrayContaining([revDoc.body._id, stuckDoc.body._id]));

    const dueB = await request(app).get('/api/problems/due').set('Authorization', `Bearer ${b.token}`);
    expect(dueB.status).toBe(200);
    expect(dueB.body.items).toHaveLength(0);

    // B cannot review A's problem.
    const hijackReview = await request(app)
      .post(`/api/problems/${revDoc.body._id}/review`)
      .set('Authorization', `Bearer ${b.token}`)
      .send({ outcome: 'reviewed' });
    expect(hijackReview.status).toBe(404);

    // Progression: 1 -> 3 -> 7 -> 21 days, solvedAt preserved.
    const expectedDays = [1, 3, 7, 21, 21];
    for (let i = 0; i < expectedDays.length; i += 1) {
      const before = Date.now();
      const res = await request(app)
        .post(`/api/problems/${revDoc.body._id}/review`)
        .set('Authorization', `Bearer ${a.token}`)
        .send({ outcome: 'reviewed' });
      expect(res.status).toBe(200);
      expect(res.body.intervalDays).toBe(expectedDays[i]);
      expect(res.body.reviewCount).toBe(i + 1);
      expect(res.body.solvedAt).toBe(solvedAt);

      const diffDays = (new Date(res.body.nextReviewAt).getTime() - before) / 86400000;
      expect(diffDays).toBeGreaterThan(expectedDays[i] - 0.05);
      expect(diffDays).toBeLessThan(expectedDays[i] + 0.05);
    }

    // Reviewed problem is no longer due today.
    const dueAfter = await request(app).get('/api/problems/due').set('Authorization', `Bearer ${a.token}`);
    expect(dueAfter.body.items.map((p) => p._id)).not.toContain(revDoc.body._id);
    expect(dueAfter.body.items.map((p) => p._id)).toContain(stuckDoc.body._id);

    // "Forgot" resets interval to 1 day and reviewCount to 0 without altering solvedAt.
    const forgotBefore = Date.now();
    const forgotRes = await request(app)
      .post(`/api/problems/${revDoc.body._id}/review`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ outcome: 'forgot' });
    expect(forgotRes.status).toBe(200);
    expect(forgotRes.body.intervalDays).toBe(1);
    expect(forgotRes.body.reviewCount).toBe(0);
    expect(forgotRes.body.solvedAt).toBe(solvedAt);
    const forgotDiff = (new Date(forgotRes.body.nextReviewAt).getTime() - forgotBefore) / 86400000;
    expect(forgotDiff).toBeGreaterThan(0.95);
    expect(forgotDiff).toBeLessThan(1.05);

    // Marking solved clears nextReviewAt and prevents reviewing.
    const cleared = await request(app)
      .put(`/api/problems/${stuckDoc.body._id}`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ status: 'solved' });
    expect(cleared.status).toBe(200);
    expect(cleared.body.nextReviewAt).toBeNull();

    const invalidReview = await request(app)
      .post(`/api/problems/${stuckDoc.body._id}/review`)
      .set('Authorization', `Bearer ${a.token}`)
      .send({ outcome: 'reviewed' });
    expect(invalidReview.status).toBe(400);
  });
});

describe('Phase 3 Feature 2: Sorting and topic filtering', () => {
  test('sorts by date, difficulty (easy/medium/hard), and timeMinutes', async () => {
    const { a } = await twoUsers();
    await request(app).post('/api/problems').set('Authorization', `Bearer ${a.token}`).send({
      title: 'Medium-30m',
      difficulty: 'medium',
      timeMinutes: 30,
      topics: ['Array'],
      solvedAt: '2026-12-02T10:00:00.000Z',
    });
    await request(app).post('/api/problems').set('Authorization', `Bearer ${a.token}`).send({
      title: 'Hard-10m',
      difficulty: 'hard',
      timeMinutes: 10,
      topics: ['dp'],
      solvedAt: '2026-12-03T10:00:00.000Z',
    });
    await request(app).post('/api/problems').set('Authorization', `Bearer ${a.token}`).send({
      title: 'Easy-60m',
      difficulty: 'easy',
      timeMinutes: 60,
      topics: ['array'],
      solvedAt: '2026-12-01T10:00:00.000Z',
    });

    const diffAsc = await request(app)
      .get('/api/problems?sort=difficulty_asc')
      .set('Authorization', `Bearer ${a.token}`);
    expect(diffAsc.status).toBe(200);
    expect(diffAsc.body.items.map((p) => p.title)).toEqual(['Easy-60m', 'Medium-30m', 'Hard-10m']);

    const diffDesc = await request(app)
      .get('/api/problems?sort=difficulty_desc')
      .set('Authorization', `Bearer ${a.token}`);
    expect(diffDesc.body.items.map((p) => p.title)).toEqual(['Hard-10m', 'Medium-30m', 'Easy-60m']);

    const timeDesc = await request(app)
      .get('/api/problems?sort=time_desc')
      .set('Authorization', `Bearer ${a.token}`);
    expect(timeDesc.body.items.map((p) => p.title)).toEqual(['Easy-60m', 'Medium-30m', 'Hard-10m']);

    const timeAsc = await request(app)
      .get('/api/problems?sort=time_asc')
      .set('Authorization', `Bearer ${a.token}`);
    expect(timeAsc.body.items.map((p) => p.title)).toEqual(['Hard-10m', 'Medium-30m', 'Easy-60m']);

    const dateAsc = await request(app)
      .get('/api/problems?sort=date_asc')
      .set('Authorization', `Bearer ${a.token}`);
    expect(dateAsc.body.items.map((p) => p.title)).toEqual(['Easy-60m', 'Medium-30m', 'Hard-10m']);

    const byTopic = await request(app)
      .get('/api/problems?topic=array&sort=difficulty_asc')
      .set('Authorization', `Bearer ${a.token}`);
    expect(byTopic.body.items.map((p) => p.title)).toEqual(['Easy-60m', 'Medium-30m']);
  });
});

describe('Phase 3 Feature 5: CSV export and import', () => {
  test('export respects filters and escapes formula injection prefixes', async () => {
    const { a, b } = await twoUsers();

    await request(app).post('/api/problems').set('Authorization', `Bearer ${a.token}`).send({
      title: '=1+1',
      platform: 'leetcode',
      difficulty: 'hard',
      topics: ['dp'],
      status: 'revisit',
      notes: '@SUM(A1:A2)',
      solvedAt: '2026-12-10T10:00:00.000Z',
    }).expect(201);

    await request(app).post('/api/problems').set('Authorization', `Bearer ${a.token}`).send({
      title: 'Normal Easy',
      platform: 'leetcode',
      difficulty: 'easy',
      topics: ['array'],
      solvedAt: '2026-12-10T11:00:00.000Z',
    }).expect(201);

    await request(app).post('/api/problems').set('Authorization', `Bearer ${b.token}`).send({
      title: 'B Secret',
      difficulty: 'hard',
    }).expect(201);

    const exported = await request(app)
      .get('/api/problems/export?difficulty=hard')
      .set('Authorization', `Bearer ${a.token}`);
    expect(exported.status).toBe(200);
    expect(exported.headers['content-type']).toContain('text/csv');
    expect(exported.text).toContain("'=1+1");
    expect(exported.text).toContain("'@SUM(A1:A2)");
    expect(exported.text).not.toContain('Normal Easy');
    expect(exported.text).not.toContain('B Secret');
  });

  test('import previews rows, reports errors, skips duplicates, and guards formula cells', async () => {
    const { a } = await twoUsers();

    await request(app).post('/api/problems').set('Authorization', `Bearer ${a.token}`).send({
      title: 'Existing Problem',
      platform: 'leetcode',
    }).expect(201);

    const csv = [
      'title,platform,url,difficulty,topics,status,timeMinutes,solvedAt,notes',
      'New Valid,leetcode,https://leetcode.com/problems/two-sum/,easy,"array, hash map",revisit,15,2026-12-10,+safe-or-formula',
      'Existing Problem,leetcode,https://leetcode.com/problems/existing/,medium,dp,solved,20,2026-12-10,already in db',
      'New Valid,leetcode,https://leetcode.com/problems/two-sum/,easy,array,solved,15,2026-12-10,dup within csv',
      'Bad URL,other,javascript:alert(1),impossible,array,unknown,-5,not-a-date,bad row',
    ].join('\n');

    const preview = await request(app)
      .post('/api/problems/import/preview')
      .set('Authorization', `Bearer ${a.token}`)
      .send({ csv });
    expect(preview.status).toBe(200);
    expect(preview.body.totalRows).toBe(4);
    expect(preview.body.validCount).toBe(1);
    expect(preview.body.duplicateCount).toBe(2);
    expect(preview.body.errorCount).toBe(1);
    const badRow = preview.body.rows.find((r) => r.rowNumber === 5);
    expect(badRow.state).toBe('error');
    expect(badRow.errors.length).toBeGreaterThanOrEqual(4);

    const imported = await request(app)
      .post('/api/problems/import')
      .set('Authorization', `Bearer ${a.token}`)
      .send({ csv });
    expect(imported.status).toBe(201);
    expect(imported.body.imported).toBe(1);
    expect(imported.body.skippedDuplicates).toBe(2);
    expect(imported.body.errorCount).toBe(1);

    // Revisit problem from import gets queued for review, and re-exporting escapes +safe-or-formula
    const due = await request(app).get('/api/problems/due').set('Authorization', `Bearer ${a.token}`);
    expect(due.body.items.map((p) => p.title)).toContain('New Valid');

    const reExport = await request(app).get('/api/problems/export').set('Authorization', `Bearer ${a.token}`);
    expect(reExport.text).toContain("'+safe-or-formula");
  });
});
