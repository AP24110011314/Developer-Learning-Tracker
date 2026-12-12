import { jest } from '@jest/globals';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { validateEnv } from '../src/config/env.js';
import { ghClient } from '../src/services/github.js';
import { GithubStats } from '../src/models/GithubStats.js';
import { clearSyncCooldown } from '../src/middleware/syncCooldown.js';
import { runDailySync } from '../src/jobs/dailySync.js';
import { setupDB, teardownDB, clearDB, registerFixture } from './helpers.js';

const app = createApp();
const defaultAdapter = ghClient.defaults.adapter;

beforeAll(async () => {
  await setupDB();
});

afterEach(async () => {
  ghClient.defaults.adapter = defaultAdapter;
  clearSyncCooldown();
  delete process.env.GITHUB_TOKEN;
  await clearDB();
});

afterAll(async () => {
  await teardownDB();
});

function installGhMock(handler) {
  ghClient.defaults.adapter = async (config) => {
    const out = await handler(config);
    return {
      status: out.status ?? 200,
      statusText: 'OK',
      headers: out.headers || {},
      config,
      data: out.data,
    };
  };
}

function makeHttpErr(status, data = {}, headers = {}) {
  const err = new Error(`Request failed with status code ${status}`);
  err.response = { status, data, headers };
  return err;
}

describe('GitHub Integration — Setup & Phase 1', () => {
  test('app validates env cleanly without GITHUB_TOKEN and returns 503 on sync without leaking secrets', async () => {
    delete process.env.GITHUB_TOKEN;
    expect(() => validateEnv()).not.toThrow();

    const { token } = await registerFixture(request, app, { username: 'gh_notok', email: 'notok@example.com' });
    await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ handles: { github: '@octocat' } })
      .expect(200);

    const res = await request(app).post('/api/sync/github').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(503);
    expect(res.body.message).toMatch(/GITHUB_TOKEN/i);
  });

  test('handle validation rejects invalid GitHub usernames and URLs', async () => {
    const { token } = await registerFixture(request, app, { username: 'gh_val', email: 'val@example.com' });

    const bad = await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ handles: { github: 'https://github.com/octocat/repo' } });
    expect(bad.status).toBe(400);

    const badChars = await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ handles: { github: 'bad--name' } });
    expect(badChars.status).toBe(400);

    const good = await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ handles: { github: 'https://github.com/octocat/' } });
    expect(good.status).toBe(200);
    expect(good.body.user.handles.github).toBe('octocat');
  });

  test('syncs profile, paginated public repos (excluding private), and GraphQL calendar; keeps problems separate', async () => {
    process.env.GITHUB_TOKEN = 'ghp_test_secret_value_never_expose';
    const { token: tokenA } = await registerFixture(request, app, { username: 'gh_a', email: 'gha@example.com' });
    const { token: tokenB } = await registerFixture(request, app, { username: 'gh_b', email: 'ghb@example.com' });

    await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ handles: { github: '@octocat' } })
      .expect(200);

    installGhMock(async (config) => {
      // Ensure auth header stays server-side and uses configured token
      expect(config.headers?.Authorization).toBe('Bearer ghp_test_secret_value_never_expose');

      if (config.url === '/users/octocat') {
        return {
          data: {
            login: 'octocat',
            type: 'User',
            avatar_url: 'https://avatars.githubusercontent.com/u/583231?v=4',
            followers: 42,
            public_repos: 102,
          },
        };
      }
      if (config.url === '/users/octocat/repos') {
        const page = config.params?.page;
        if (page === 1) {
          const batch = [];
          for (let i = 1; i <= 100; i += 1) {
            batch.push({
              id: 1000 + i,
              name: `repo-${i}`,
              description: `Repo ${i}`,
              html_url: `https://github.com/octocat/repo-${i}`,
              homepage: i === 1 ? 'https://repo1.example.com' : '',
              language: i <= 60 ? 'JavaScript' : 'TypeScript',
              stargazers_count: i === 1 ? 15 : 1,
              forks_count: 2,
              fork: false,
              private: false,
              updated_at: '2026-12-01T00:00:00Z',
            });
          }
          return { data: batch };
        }
        return {
          data: [
            {
              id: 9999,
              name: 'secret-private-leak',
              html_url: 'https://github.com/octocat/secret',
              language: 'Rust',
              stargazers_count: 500,
              fork: false,
              private: true, // must be excluded!
            },
            {
              id: 2001,
              name: 'repo-101',
              html_url: 'https://github.com/octocat/repo-101',
              language: 'Python',
              stargazers_count: 10,
              fork: false,
              private: false,
            },
          ],
        };
      }
      if (config.url === '/graphql') {
        return {
          data: {
            data: {
              user: {
                login: 'octocat',
                contributionsCollection: {
                  contributionCalendar: {
                    totalContributions: 125,
                    weeks: [
                      {
                        contributionDays: [
                          { date: '2026-12-10', contributionCount: 4 },
                          { date: '2026-12-11', contributionCount: 6 },
                        ],
                      },
                    ],
                  },
                },
              },
            },
          },
        };
      }
      throw new Error(`Unexpected request ${config.url}`);
    });

    const syncRes = await request(app).post('/api/sync/github').set('Authorization', `Bearer ${tokenA}`);
    expect(syncRes.status).toBe(200);
    expect(syncRes.body.platform).toBe('github');
    expect(syncRes.body.handle).toBe('octocat');
    expect(syncRes.body.stats.followers).toBe(42);
    expect(syncRes.body.stats.publicRepos).toBe(102);
    // 15 + 99*1 + 10 = 124 (excludes private repo with 500 stars!)
    expect(syncRes.body.stats.totalStars).toBe(124);
    expect(syncRes.body.stats.totalContributions).toBe(125);
    expect(syncRes.body.stats.contributionsByDate).toEqual({ '2026-12-10': 4, '2026-12-11': 6 });
    expect(syncRes.body.stats.topLanguages[0]).toEqual({ name: 'JavaScript', count: 60 });
    expect(syncRes.body.stats.topRepos[0].name).toBe('repo-1');
    expect(JSON.stringify(syncRes.body)).not.toContain('ghp_test_secret_value_never_expose');
    expect(JSON.stringify(syncRes.body)).not.toContain('secret-private-leak');

    // GET /api/github returns stored stats for A and null for B (user isolation)
    const getA = await request(app).get('/api/github').set('Authorization', `Bearer ${tokenA}`);
    expect(getA.status).toBe(200);
    expect(getA.body.username).toBe('octocat');

    const getB = await request(app).get('/api/github').set('Authorization', `Bearer ${tokenB}`);
    expect(getB.status).toBe(200);
    expect(getB.body).toBeNull();

    // Repeat sync updates in place (still one doc)
    clearSyncCooldown();
    const repeatRes = await request(app).post('/api/sync/github').set('Authorization', `Bearer ${tokenA}`);
    expect(repeatRes.status).toBe(200);
    expect(await GithubStats.countDocuments()).toBe(1);

    // GitHub sync never adds to logged problems or problem overview stats
    const overviewA = await request(app).get('/api/stats/overview').set('Authorization', `Bearer ${tokenA}`);
    expect(overviewA.body.totalSolved).toBe(0);
    expect(overviewA.body.currentStreak).toBe(0);
  });

  test('error handling (unknown user 400, rate limit 429, down 502) keeps old GithubStats and never leaks token', async () => {
    process.env.GITHUB_TOKEN = 'ghp_top_secret_token_999';
    const { token, user } = await registerFixture(request, app, { username: 'gh_err', email: 'err@example.com' });

    await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ handles: { github: 'octocat' } })
      .expect(200);

    await GithubStats.create({
      user: user.id,
      username: 'octocat',
      followers: 10,
      totalContributions: 55,
    });

    // Unknown user -> 400
    installGhMock(async () => {
      throw makeHttpErr(404, { message: 'Not Found' });
    });
    const r404 = await request(app).post('/api/sync/github').set('Authorization', `Bearer ${token}`);
    expect(r404.status).toBe(400);

    // Rate limit with x-ratelimit-reset -> 429 with retry time
    const resetEpoch = Math.floor(Date.now() / 1000) + 600;
    installGhMock(async () => {
      throw makeHttpErr(403, { message: 'API rate limit exceeded' }, {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(resetEpoch),
      });
    });
    const r429 = await request(app).post('/api/sync/github').set('Authorization', `Bearer ${token}`);
    expect(r429.status).toBe(429);
    expect(r429.body.message).toMatch(/rate limit/i);
    expect(r429.body.message).toMatch(/Try again after/i);

    // GitHub down -> 502 without leaking token
    const logSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    installGhMock(async () => {
      throw new Error('connect ECONNREFUSED');
    });
    const r502 = await request(app).post('/api/sync/github').set('Authorization', `Bearer ${token}`);
    expect(r502.status).toBe(502);
    expect(JSON.stringify(r502.body)).not.toContain('ghp_top_secret_token_999');
    expect(logSpy.mock.calls.flat().map(String).join(' ')).not.toContain('ghp_top_secret_token_999');
    logSpy.mockRestore();

    // Old stored stats remain intact across all failed syncs
    const afterFails = await request(app).get('/api/github').set('Authorization', `Bearer ${token}`);
    expect(afterFails.status).toBe(200);
    expect(afterFails.body.totalContributions).toBe(55);
  });

  test('changing or clearing handles.github deletes old GithubStats, and dailySync includes github users', async () => {
    process.env.GITHUB_TOKEN = 'ghp_daily_token';
    const { token, user } = await registerFixture(request, app, { username: 'gh_chg', email: 'chg@example.com' });

    await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ handles: { github: 'octocat' } })
      .expect(200);

    installGhMock(async (config) => {
      if (config.url === '/users/octocat') {
        return { data: { login: 'octocat', type: 'User', avatar_url: 'https://avatars.githubusercontent.com/u/1', followers: 5, public_repos: 1 } };
      }
      if (config.url === '/users/octocat/repos') return { data: [] };
      return {
        data: {
          data: {
            user: {
              login: 'octocat',
              contributionsCollection: { contributionCalendar: { totalContributions: 12, weeks: [] } },
            },
          },
        },
      };
    });

    const daily = await runDailySync();
    expect(daily.ok).toBe(1);
    expect((await GithubStats.findOne({ user: user.id })).totalContributions).toBe(12);

    // Changing handle deletes old stats
    await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ handles: { github: 'torvalds' } })
      .expect(200);
    expect(await GithubStats.findOne({ user: user.id })).toBeNull();

    // Recreate stats then clear handle -> also deletes stats
    await GithubStats.create({ user: user.id, username: 'torvalds', totalContributions: 99 });
    await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ handles: { github: '' } })
      .expect(200);
    expect(await GithubStats.findOne({ user: user.id })).toBeNull();
  });
});

describe('GitHub Integration — Phase 2: Import repositories as projects', () => {
  test('lists public repos hiding forks by default, marks imported, ignores client payload tampering, and never overwrites edits', async () => {
    process.env.GITHUB_TOKEN = 'ghp_import_token';
    const { token: tokenA } = await registerFixture(request, app, { username: 'imp_a', email: 'impa@example.com' });
    const { token: tokenB } = await registerFixture(request, app, { username: 'imp_b', email: 'impb@example.com' });

    await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ handles: { github: 'octocat' } })
      .expect(200);
    await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ handles: { github: 'octocat' } })
      .expect(200);

    const longDesc = 'D'.repeat(2500);
    const mockRepos = [
      {
        id: 101,
        name: 'my-cli-tool',
        description: longDesc,
        html_url: 'https://github.com/octocat/my-cli-tool',
        homepage: 'javascript:alert(1)', // unsafe scheme must be dropped
        language: 'Go',
        stargazers_count: 25,
        forks_count: 3,
        fork: false,
        private: false,
        owner: { login: 'octocat' },
      },
      {
        id: 102,
        name: 'web-dashboard',
        description: 'Fullstack analytics',
        html_url: 'https://github.com/octocat/web-dashboard',
        homepage: 'https://dash.example.com',
        language: 'TypeScript',
        stargazers_count: 50,
        forks_count: 5,
        fork: false,
        private: false,
        owner: { login: 'octocat' },
      },
      {
        id: 103,
        name: 'forked-lib',
        description: 'Forked project',
        html_url: 'https://github.com/octocat/forked-lib',
        homepage: '',
        language: 'C++',
        stargazers_count: 1,
        forks_count: 0,
        fork: true,
        private: false,
        owner: { login: 'octocat' },
      },
      {
        id: 104,
        name: 'private-secret',
        description: 'Should never show',
        html_url: 'https://github.com/octocat/private-secret',
        private: true,
        fork: false,
        owner: { login: 'octocat' },
      },
    ];

    installGhMock(async (config) => {
      if (config.url === '/users/octocat/repos') return { data: mockRepos };
      if (config.url === '/repos/octocat/my-cli-tool/languages') {
        return { data: { Go: 12000, Shell: 500 } };
      }
      if (config.url === '/repos/octocat/web-dashboard/languages') {
        return { data: { TypeScript: 9000, CSS: 1000 } };
      }
      throw new Error(`Unexpected request ${config.url}`);
    });

    // Forks hidden by default, private always hidden
    const listDefault = await request(app).get('/api/github/repos').set('Authorization', `Bearer ${tokenA}`);
    expect(listDefault.status).toBe(200);
    expect(listDefault.body.repos.map((r) => r.repoId)).toEqual([101, 102]);
    expect(listDefault.body.repos.every((r) => r.imported === false)).toBe(true);

    // includeForks=true includes fork 103, still excludes private 104
    const listWithForks = await request(app)
      .get('/api/github/repos?includeForks=true')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(listWithForks.body.repos.map((r) => r.repoId)).toEqual([101, 102, 103]);

    // Import 101 & 102 while attempting to spoof fields from client
    const imp1 = await request(app)
      .post('/api/github/import')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        repoIds: [101, 102, 104], // 104 private must be ignored
        name: 'Spoofed Name',
        featured: true,
        repoUrl: 'https://evil.example.com',
      });
    expect(imp1.status).toBe(201);
    expect(imp1.body.imported).toBe(2);
    expect(imp1.body.skippedExisting).toBe(0);

    const cliProj = imp1.body.projects.find((p) => p.githubRepoId === 101);
    const webProj = imp1.body.projects.find((p) => p.githubRepoId === 102);
    expect(cliProj.name).toBe('my-cli-tool');
    expect(cliProj.description).toHaveLength(2000); // respects Project length limit
    expect(cliProj.stack).toEqual(['Go', 'Shell']);
    expect(cliProj.repoUrl).toBe('https://github.com/octocat/my-cli-tool');
    expect(cliProj.liveUrl).toBe(''); // javascript: stripped
    expect(cliProj.featured).toBe(false);

    expect(webProj.liveUrl).toBe('https://dash.example.com');
    expect(webProj.stack).toEqual(['TypeScript', 'CSS']);
    expect(webProj.featured).toBe(false);

    // Repo list now marks 101 & 102 as imported for A
    const listAfter = await request(app).get('/api/github/repos').set('Authorization', `Bearer ${tokenA}`);
    expect(listAfter.body.repos.find((r) => r.repoId === 101).imported).toBe(true);
    expect(listAfter.body.repos.find((r) => r.repoId === 102).imported).toBe(true);

    // User A edits cliProj; repeating import must not duplicate or overwrite edits
    await request(app)
      .put(`/api/projects/${cliProj._id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'My Custom CLI', featured: true, learnings: 'Custom notes' })
      .expect(200);

    const imp2 = await request(app)
      .post('/api/github/import')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ repoIds: [101, 102] });
    expect(imp2.status).toBe(201);
    expect(imp2.body.imported).toBe(0);
    expect(imp2.body.skippedExisting).toBe(2);

    const reloadedCli = await request(app)
      .get(`/api/projects/${cliProj._id}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(reloadedCli.body.name).toBe('My Custom CLI');
    expect(reloadedCli.body.featured).toBe(true);
    expect(reloadedCli.body.learnings).toBe('Custom notes');

    // User B importing the same repoId 101 succeeds independently (per-user unique index)
    // and multiple manual projects without githubRepoId still work
    await request(app).post('/api/projects').set('Authorization', `Bearer ${tokenA}`).send({ name: 'Manual 1' }).expect(201);
    await request(app).post('/api/projects').set('Authorization', `Bearer ${tokenA}`).send({ name: 'Manual 2' }).expect(201);
    const impB = await request(app)
      .post('/api/github/import')
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ repoIds: [101] });
    expect(impB.status).toBe(201);
    expect(impB.body.imported).toBe(1);
  });
});

describe('GitHub Integration — Phase 4: Public profile & privacy', () => {
  test('privacy.showGithub defaults to false and hides both GitHub stats and handle when off', async () => {
    process.env.GITHUB_TOKEN = 'ghp_pub_secret';
    const { token, user } = await registerFixture(request, app, { username: 'pub_gh', email: 'pubgh@example.com' });

    // Default showGithub is false
    expect(user.privacy.showGithub).toBe(false);

    // Enable public profile & save github handle + GithubStats, keeping showGithub=false
    await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({
        handles: { github: 'octocat', leetcode: 'lc_pub' },
        privacy: { profilePublic: true },
      })
      .expect(200);

    await GithubStats.create({
      user: user.id,
      username: 'octocat',
      avatarUrl: 'https://avatars.githubusercontent.com/u/1',
      followers: 50,
      publicRepos: 4,
      totalStars: 120,
      topLanguages: [{ name: 'TypeScript', count: 4 }],
      contributionsByDate: { '2026-12-10': 3 },
      totalContributions: 80,
      lastSyncedAt: new Date(),
    });

    // Visiting public profile must NEVER hit GitHub
    installGhMock(async () => {
      throw new Error('Public profile visit must not call GitHub API');
    });

    const hiddenRes = await request(app).get('/api/public/pub_gh');
    expect(hiddenRes.status).toBe(200);
    expect(hiddenRes.body.handles.leetcode).toBe('lc_pub');
    expect(hiddenRes.body.handles.github).toBeUndefined();
    expect(hiddenRes.body.github).toBeUndefined();
    expect(JSON.stringify(hiddenRes.body)).not.toContain('octocat');

    // Toggle showGithub ON -> both handles.github and stored github stats appear
    await request(app)
      .patch('/api/auth/me')
      .set('Authorization', `Bearer ${token}`)
      .send({ privacy: { showGithub: true } })
      .expect(200);

    const shownRes = await request(app).get('/api/public/pub_gh');
    expect(shownRes.status).toBe(200);
    expect(shownRes.body.handles.github).toBe('octocat');
    expect(shownRes.body.github.username).toBe('octocat');
    expect(shownRes.body.github.totalContributions).toBe(80);
    expect(shownRes.body.github.totalStars).toBe(120);
    expect(shownRes.body.github.followers).toBe(50);
    expect(shownRes.body.github.contributionsByDate).toEqual({ '2026-12-10': 3 });
    expect(JSON.stringify(shownRes.body)).not.toContain('ghp_pub_secret');
    expect(JSON.stringify(shownRes.body)).not.toContain('pubgh@example.com');
    expect(JSON.stringify(shownRes.body)).not.toContain('passwordHash');
    expect(JSON.stringify(shownRes.body)).not.toContain('Asia/Kolkata');

    // Verify GitHub contributions do not inflate problem stats
    expect(shownRes.body.stats).toEqual({ totalSolved: 0, currentStreak: 0, longestStreak: 0 });
  });
});
