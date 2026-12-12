# BigO

> Code daily. Track everything. Share your journey.

A MERN full-stack app to track your coding practice: log solved problems, watch
streaks and charts grow, set goals, showcase projects, sync Codeforces/LeetCode
solves, and share a public profile.

## 📸 Screenshots

🖥️ Login Page

<div align="center">
  <img src="Screenshots/p1.png" alt="BigO Login Page" width="85%" />
</div>

📝 Dashboard

<div align="center">
  <img src="Screenshots/p2.png" alt="BigO Dashboard" width="85%" />
</div>

## Features

- **Auth** — register/login with short-lived JWT access tokens (15 min) +
  httpOnly refresh cookies (7 days), bcrypt hashing, auto-refresh interceptor.
- **Problem logging** — CRUD with filters (search, difficulty, topic, status,
  inclusive timezone-aware date range), sorting (date, difficulty, time spent),
  pagination, table/card views, and CSV export/import (preview, validation,
  duplicate skipping, formula-injection guard). Everything is scoped to the logged-in user.
- **Spaced-repetition revision queue** — problems marked `revisit` or `stuck`
  track `nextReviewAt` and `reviewCount` (`1, 3, 7, 21` days on review, resets
  to `1` day on forgot, without altering `solvedAt`) with a Dashboard **Due Today** card.
- **Stats, insights & streaks** — streaks computed from solve dates in your timezone
  (never stored); overview cards, difficulty donut, topic bar/radar, weekly area
  chart, GitHub-style activity heatmap, **Platform Stats** card (LeetCode difficulty
  breakdown + Codeforces rating separate from logged counts), and **Learning Insights**
  (weakest topics, average time by difficulty, 3 problems to retry).
- **Topic canonicalization** — normalizes casing/aliases (`Array` / `arrays` → `array`,
  `dp` → `dynamic programming`) across manual logging, CSV import, sync, and goals.
- **Goals** — CRUD; progress computed live on every read (problems matched by
  filter/date range, current streak, or project count).
- **Projects** — CRUD with stack tags, repo/live links, learnings, featured flag,
  plus one-click import from public GitHub repositories (with language detection
  and duplicate protection).
- **Platform sync** — one-click Codeforces + LeetCode import with upsert (no
  duplicates), per-user cooldown, daily cron job. Manual logging always works
  even if both platforms are down.
- **GitHub activity** — save a GitHub username (`name`, `@name`, or profile URL)
  to sync public profile stats, stars, followers, top languages, and a rolling
  1-year contribution heatmap (kept separate from problem totals, streaks, and goals).
- **Public profiles** — opt-in `/u/:username` page with per-section privacy
  flags (`showHeatmap`, `showProjects`, `showGithub`); reads stored data only
  and never leaks email, password hash, timezone, or GitHub data when off.

## Tech stack

| Layer  | Tech |
| ------ | ---- |
| Server | Node.js, Express, Mongoose, JWT, Zod, helmet, cors, express-rate-limit, node-cron, axios, bcryptjs, cookie-parser, dotenv |
| Client | React + Vite, React Router, Axios, Recharts, Tailwind CSS |
| Tests  | Jest + Supertest (+ mongodb-memory-server) |
| CI     | GitHub Actions (install → lint → test only, no deploy step) |

## Setup

Prerequisites: Node 20+, a MongoDB instance (local `mongod` or Atlas).

```bash
# 1. Server
cd server
cp .env.example .env   # fill in values (see table below)
npm install
npm run dev            # http://localhost:5000

# 2. Client (new terminal)
cd client
cp .env.example .env   # set VITE_API_URL=http://localhost:5000/api
npm install
npm run dev            # http://localhost:5173
```

Run tests: `npm test` inside `server/`.

### Topic cleanup migration (if upgrading existing data)

To normalize existing `Problem.topics` and `Goal.filter.topic` records (`Array`/`arrays` → `array`, `dp` → `dynamic programming`):

```bash
cd server
node src/scripts/normalizeTopics.js          # dry-run preview
node src/scripts/normalizeTopics.js --apply  # apply idempotent updates
```

## Environment variables

### Server (`server/.env`)

| Variable | Required | Description |
| -------- | -------- | ----------- |
| `PORT` | yes | Port the API listens on (e.g. `5000`) |
| `MONGODB_URI` | yes | MongoDB connection string |
| `JWT_ACCESS_SECRET` | yes | Secret for 15-min access tokens |
| `JWT_REFRESH_SECRET` | yes | Secret for 7-day refresh tokens |
| `CLIENT_URL` | yes | Frontend origin for CORS (e.g. `http://localhost:5173`) |
| `NODE_ENV` | yes | `development` or `production` (controls cookie `secure`/`sameSite`) |
| `GITHUB_TOKEN` | no | Fine-grained GitHub PAT with **Public Repositories (read-only)** scope for GraphQL/REST public sync (returns `503` on GitHub sync if omitted) |

The server fails fast on startup with a clear message if any variable is
missing. Never commit `.env` — only `.env.example` (empty values) is tracked.

### Client (`client/.env`)

| Variable | Required | Description |
| -------- | -------- | ----------- |
| `VITE_API_URL` | yes | Base API URL (e.g. `http://localhost:5000/api`) |

## API overview

All responses are `{ message, errors? }` on errors. Authenticated routes take
`Authorization: Bearer <accessToken>`.

| Method & path | Auth | Description |
| ------------- | ---- | ----------- |
| `POST /api/auth/register` | no | Register (rate-limited, Zod-validated) |
| `POST /api/auth/login` | no | Login |
| `POST /api/auth/refresh` | cookie | Rotate tokens |
| `POST /api/auth/logout` | no | Clear refresh cookie |
| `GET/PATCH /api/auth/me` | yes | Current user / update profile & handles |
| `GET/POST /api/problems` | yes | List (filters, sorting, pagination) / create |
| `GET /api/problems/due` | yes | List `revisit` / `stuck` problems due today |
| `POST /api/problems/:id/review` | yes | Record `reviewed` (`1,3,7,21`d) or `forgot` (`1`d) |
| `GET /api/problems/export` | yes | Export filtered problems as CSV (formula-safe) |
| `POST /api/problems/import/preview` | yes | Preview CSV import rows, duplicates & validation errors |
| `POST /api/problems/import` | yes | Import valid CSV rows, skipping duplicates |
| `GET/PUT/DELETE /api/problems/:id` | yes | Read / update / delete (owner only) |
| `GET /api/stats/overview` | yes | Totals, streaks, this-week |
| `GET /api/stats/heatmap?year=` | yes | Per-day solve counts |
| `GET /api/stats/topics` | yes | Topic counts |
| `GET /api/stats/weekly?weeks=` | yes | Solved per week |
| `GET /api/stats/difficulty` | yes | Counts by difficulty |
| `GET /api/stats/insights` | yes | Weakest topics, avg time by difficulty, 3 retry problems |
| `GET/POST /api/goals`, `GET/PUT/DELETE /api/goals/:id` | yes | Goals (progress computed on read) |
| `GET/POST /api/projects`, `GET/PUT/DELETE /api/projects/:id` | yes | Projects |
| `POST /api/sync/:platform` | yes | Sync `codeforces`, `leetcode`, or `github` (cooldown) |
| `GET /api/sync/status` | yes | Last-sync stats for Codeforces & LeetCode |
| `GET /api/github` | yes | Stored GitHub stats & rolling contribution heatmap |
| `GET /api/github/repos` | yes | List public GitHub repos & mark already imported (`?includeForks=`) |
| `POST /api/github/import` | yes | Import selected GitHub repo IDs as Projects (no overwrites) |
| `GET /api/public/:username` | no | Public profile (404 if private; rate-limited) |

## Deployment

- **Client** — deploy `client/` on Vercel. `client/vercel.json` contains the SPA
  rewrite (`/(.*)` → `/index.html`) so React Router routes work on refresh.
  If your backend is hosted on a different origin and Safari/Incognito blocks
  third-party refresh cookies, add a `/api/:path*` rewrite to your backend URL
  before the SPA rewrite in `client/vercel.json` and set `VITE_API_URL=/api`.
- **Server** — deploy `server/` on **Render or Railway** (Node service with the
  env vars above plus a MongoDB Atlas `MONGODB_URI`). `trust proxy` is enabled
  for 1 proxy hop, and the daily sync cron runs inside the server process.
