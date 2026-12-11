# BigO Phase 4 Final Test Report

- **Date:** 2026-12-11
- **Environment:** Local server (`http://localhost:5001/api`), local client (`http://localhost:5173`), local MongoDB database `bigo_test` (no production database touched).
- **Test accounts:**
  - User A (`user_a`, `usera@example.com`): seeded with 26 problems (24 `solved` including solves near midnight IST on Dec 9–11, 1 `revisit`, 1 `stuck`), goals, and 1 featured project (`BigO Tracker v2`).
  - User B (`user_b`, `userb@example.com`): empty account with private profile.
- **Note on Phase 4 scope:** Re-ran Phase 0 (`npm ci`, `npm run lint`, `npm test`, `npm run build`, and daemon startup) and Phase 1 API + UI checks after all Phase 2 fixes and Phase 3 Features 1–6 (Feature 7 dark mode was skipped per user choice).

---

## Phase 0: Baseline Checks

| Check | Command | Expected | Actual | Status |
| --- | --- | --- | --- | --- |
| Server install | `cd server && npm ci` | Exits 0 | Exits 0 (`added 440 packages`) | **PASS** |
| Server syntax lint | `cd server && npm run lint` | Exits 0 (`node --check`) | Exits 0 (`lint ok (syntax check)`) | **PASS** |
| Server test suite | `cd server && npm test` | All suites pass | **9 passed, 9 total suites; 52 passed, 52 total tests** | **PASS** |
| Client install | `cd client && npm ci` | Exits 0 | Exits 0 (`added 200 packages`) | **PASS** |
| Client production build | `cd client && npm run build` | Builds `dist/` cleanly | Built cleanly (`dist/` in 2.39s) | **PASS** |

---

## 1. Auth

| ID | Feature | Steps | Expected | Actual | Status |
| --- | --- | --- | --- | --- | --- |
| AUTH-01 | Register (API) | `POST /api/auth/register` for User A & B (`api_verify.mjs`) and Jest suite (`tests/auth.test.js`). | 201 with `accessToken`, HttpOnly `refreshToken` cookie, no `passwordHash`. | API returned `201` with `accessToken` and `refreshToken` cookie. *(UI `/register` form passed in Phase 1; not re-clicked in Phase 4 UI pass.)* | **PASS** (API) |
| AUTH-02 | Duplicate email & username (409) | Register with existing email and existing username via `api_verify.mjs` & `auth.test.js`. | 409 Conflict (`Email already in use` / `Username already taken`). | API returned `409` for both. | **PASS** |
| AUTH-03 | Short password rejected | Register with password `"123"` via API (`api_verify.mjs`, `auth.test.js`). | Rejected with 400. | API returned `400` (`Validation error`). | **PASS** |
| AUTH-04 | Login (valid credentials) | `POST /api/auth/login` and `/login` UI for User A & B. | 200 with `accessToken`; UI navigates to Dashboard. | API returned `200`; UI loaded Dashboard (`Good afternoon, user_a!`). | **PASS** |
| AUTH-05 | Wrong password error in UI | Submit `/login` UI with `usera@example.com` and `"WrongPassword!"` (and `POST /api/auth/login`). | 401 and UI displays `"Invalid credentials"`. | API returned `401`; UI displayed exact `"Invalid credentials"`. | **PASS** |
| AUTH-06 | Session survives page reload | Reload `http://localhost:5173/` and `/problems` while logged in as User A. | User stays logged in with data loaded. | Session survived reload on Dashboard and `/problems`. | **PASS** |
| AUTH-07 | Expired access token refreshes silently | API (`auth_expiry_verify.mjs`): expired JWT -> `401`, `/auth/refresh` -> `200`. Browser (`phase2-verify`): observed natural 15m access-token expiry during `POST /api/problems/import/preview` -> `401` -> `POST /api/auth/refresh [200]` -> retried `200`. | Transparent refresh and retry without logging out. | Both API and live browser refreshed silently and completed the request. | **PASS** |
| AUTH-08 | Expired refresh token sends user to login | API (`auth_expiry_verify.mjs`, `api_verify.mjs`): invalid/expired refresh cookie -> `401`. | `/auth/refresh` returns 401; UI clears `user` and redirects to `/login`. | API returned `401` (`Invalid or expired refresh token`); `setOnAuthFailure` wired in `AuthContext.jsx`. Forced mid-session cookie deletion in browser was not triggered manually. | **PASS** (API) / **NOT TESTED** (forced mid-session UI) |
| AUTH-09 | Logout | Click `Log out` in sidebar (User B); call `POST /api/auth/logout`. | Refresh cookie cleared; UI redirects to `/login`. | API returned `200` clearing `refreshToken`; UI redirected to `/login`. | **PASS** |
| AUTH-10 | Protected routes redirect | Visit `http://localhost:5173/problems` while logged out; call `GET /api/problems` unauthenticated. | UI redirects to `/login`; API returns 401. | UI redirected to `/login`; API returned `401`. | **PASS** |

---

## 2. Problems

| ID | Feature | Steps | Expected | Actual | Status |
| --- | --- | --- | --- | --- | --- |
| PROB-01 | Create, read, edit, delete | Full CRUD via `api_verify.mjs`, `tests/problems.test.js`, and `/problems` UI. | 201/200/404 and UI updates cleanly. | All CRUD calls and UI create/delete verified (`26 problems logged`). | **PASS** |
| PROB-02 | Edit `solvedAt` time shift preserved | Open Edit on `Seed-Dec11-EarlyIST` in IST (`phase2-verify`), click Update without changing time, reopen Edit. | Displays local IST (`2026-12-11T01:00`) and does not shift backwards. | Displayed `"2026-12-11T01:00"` before and after Update. | **PASS** |
| PROB-03 | Explicit clearing of URL, topics, notes | API `PUT` (`{ url: '', topics: [], notes: '' }`) and UI Edit modal clearing all 3 fields. | Cleared fields persist as empty. | API and UI both cleared `url`, `topics`, and `notes`. | **PASS** |
| PROB-04 | Quick status change & filter preservation | Activate `Hard` filter (`8 problems logged`), change status via row dropdown (`phase2-verify`). | Status updates and active filter remains applied (`8 problems logged`). | Status updated and list kept `"8 problems logged"`. | **PASS** |
| PROB-05 | Search, difficulty, status, topic, date filters | Test `?q=`, `?difficulty=`, `?status=`, `?topic=`, `?from=&to=` (inclusive in user timezone) via API & UI. | Matching subsets returned; date `to` inclusive in IST. | API (`api_verify.mjs`: `4` items for Dec 1–4) and UI (`dynamic programming` -> `5 problems logged`, `Reset` -> `26`) passed. | **PASS** |
| PROB-06 | Pagination with 25+ items | Page 1 (`limit=20`) and Page 2 on 26 problems via API and UI. | Page 1 = 20 items, Page 2 = 6 items, `Page 1 of 2` / `Page 2 of 2`. | API (`p1=20, p2=6`) and UI (`Next` -> `Page 2 of 2`, `Prev` -> `Page 1 of 2`) passed. | **PASS** |
| PROB-07 | Table and Card views | Switch `Table` <-> `Cards` on `/problems`. | Both views render cleanly. | Switched to `Cards` and back to `Table` cleanly. | **PASS** |
| PROB-08 | Shortcuts `N`, `/`, `Esc` | Press `/`, blur header and press `N`, then press `Esc`. | `/` focuses search; `N` opens modal; `Esc` closes modal. | All 3 shortcuts verified in `/problems`. | **PASS** |
| PROB-09 | Cross-user isolation (B vs A) | User B requests `GET`/`PUT`/`DELETE` on User A's problem (`api_verify.mjs`, `problems.test.js`). | 404 on all three; A's problem untouched. | Returned `404` / `404` / `404`. | **PASS** |

---

## 3. Dashboard

| ID | Feature | Steps | Expected | Actual | Status |
| --- | --- | --- | --- | --- | --- |
| DASH-01 | Overview stats & midnight IST solves | Seed 24 `solved` (incl. 23:55 IST Dec 9, 00:05 IST Dec 10, 01:00 IST Dec 11) + 2 non-solved; check API & UI. | `totalSolved=24`, `currentStreak=5`, `longestStreak=5`, `thisWeek=5`. | API and UI both showed `24`, `5d`, `5d`, `5`. | **PASS** |
| DASH-02 | Difficulty donut | Check `/stats/difficulty` and Dashboard donut. | `easy=9, medium=8, hard=7`, center `24 solved`. | API and UI matched (`Easy (9)`, `Medium (8)`, `Hard (7)`, `24 solved`). | **PASS** |
| DASH-03 | Topic bar & radar charts | Check `/stats/topics` and toggle `Bar` / `Radar` on Dashboard. | Canonical topics rendered; Bar/Radar switches cleanly. | API (`array: 12` top) and UI Bar/Radar toggle passed. | **PASS** |
| DASH-04 | Weekly chart & Heatmap | Check `/stats/weekly?weeks=12`, `/stats/heatmap?year=2026`, and Dashboard charts. | 12 weeks (`lastWeek=5`) and Dec 9/10/11 = 1. | API and UI charts/heatmap matched expected counts. | **PASS** |
| DASH-05 | Goal ring & Recent problem | View Dashboard Goal Ring and `"Continue Where You Left Off"`. | Shows goal progress and latest logged problem (`Revisit-DP-Problem`). | Rendered Goal Ring (`100% completed`) and `Revisit-DP-Problem` (`dynamic programming`). | **PASS** |
| DASH-06 | Empty state for new user (User B) | Check `/stats/overview` and Dashboard UI for User B. | All `0`s and empty states across cards/charts. | UI rendered `0`, `0d`, `0d`, `0`, `"No recent problem yet..."`, `"No solved problems yet"`, `"No topic data yet"`. | **PASS** |

---

## 4. Goals

| ID | Feature | Steps | Expected | Actual | Status |
| --- | --- | --- | --- | --- | --- |
| GOAL-01 | All three metrics | Create `problems`, `streak`, and `projects` goals (`api_verify.mjs`, `goals_projects.test.js`) and view `/goals`. | Live progress matches DB (`streak=5`, `projects=1`, `problems` filtered). | API & UI (`7-day streak` `5 / 7`) passed. | **PASS** |
| GOAL-02 | Difficulty, topic & inclusive startDate/deadline | Create `Dec DP Easy+All` (`topic: 'dp'`, Dec 1–4 inclusive) (`api_verify.mjs`, `goals_projects.test.js`). | Both Dec 1 and Dec 4 solves included (`current=2`). | API `GOAL-API-1` returned `current=2`. | **PASS** |
| GOAL-03 | Edit & explicit clearing of filter/dates | Clear difficulty filter, topic filter, `startDate`, and `deadline` via API & UI (`goals_projects.test.js`, `phase2-verify`). | Cleared filter & dates removed from DB and modal. | Passed in Jest, API (`GOAL-API-4`), and browser (`Temp-Goal-Fix`). | **PASS** |
| GOAL-04 | Status changes & delete | Update status (`completed`) and delete goal (`api_verify.mjs`, `phase2-verify`). | Status persists and delete removes goal. | Passed via API and UI. | **PASS** |

---

## 5. Projects

| ID | Feature | Steps | Expected | Actual | Status |
| --- | --- | --- | --- | --- | --- |
| PROJ-01 | Create, edit, delete, featured flag, stack, links | Full CRUD & featured toggle (`api_verify.mjs`, `goals_projects.test.js`, `/projects` UI). | Persists and renders `BigO Tracker v2` under `FEATURED`. | API and UI passed (`BigO Tracker v2` visible under `FEATURED`). | **PASS** |
| PROJ-02 | Safe URL validation (`repoUrl`/`liveUrl`) | Test `javascript:alert(1)` via API, Jest (`goals_projects.test.js`), and UI modal (`phase2-verify`). | Rejected with 400 (`URL must use http:// or https://`). | Returned `400` in API, Jest, and browser UI. | **PASS** |

---

## 6. Sync

| ID | Feature | Steps | Expected | Actual | Status |
| --- | --- | --- | --- | --- | --- |
| SYNC-01 | Valid handle & profile URL normalization (mocked) | Run `sync_mock_verify.mjs` & `tests/sync_integration.test.js` with URL handles. | Normalized handle, 200 with imported problems & stats. | Passed (`tourist`, `lee215`, full paginated CF history `1050` solves). | **PASS** |
| SYNC-02 | Missing & wrong handle; manual logging when down | Run `api_verify.mjs` & `sync_mock_verify.mjs` (`ECONNREFUSED` -> `502`, missing -> `400`, wrong -> `400`). | Error returned; manual `POST /api/problems` still returns `201`. | Passed in live API and mocked integration tests. | **PASS** |
| SYNC-03 | No duplicates & cooldown only on success | Run twice (mocked), verify 429 cooldown after success vs no cooldown after failure (`sync_integration.test.js`, `api_verify.mjs`). | Rerun `newProblems=0`; cooldown starts only after 2xx success. | Passed across Jest, `sync_mock_verify.mjs`, and `api_verify.mjs`. | **PASS** |
| SYNC-04 | LeetCode failed detail repair | Fail LC detail lookup then succeed on later sync (`sync_integration.test.js`). | Difficulty/topics repaired while `notes`/`status` stay intact. | Verified in `tests/sync_integration.test.js`. | **PASS** |

---

## 7. Public Profile

| ID | Feature | Steps | Expected | Actual | Status |
| --- | --- | --- | --- | --- | --- |
| PUB-01 | Private profile gives 404 | `GET /api/public/user_a` when private & `/u/user_b` in UI. | 404 API and `"Profile not found"` UI. | API returned `404`; UI rendered `"Profile not found"`. | **PASS** |
| PUB-02 | Public works logged out & toggles respected | Visit `/u/user_a` logged out, reload, test `showHeatmap`/`showProjects` flags (`api_verify.mjs`). | Public profile renders without auth; toggles respected. | Rendered `@user_a`, heatmap, `BigO Tracker v2`; flags respected. | **PASS** |
| PUB-03 | No email, passwordHash, or timezone leaks | Inspect `GET /api/public/user_a` JSON and `/u/user_a` UI. | Never exposes `email`, `passwordHash`, or `timezone`. | Verified `leaks=false` in API and absent in UI. | **PASS** |

---

## 8. Settings

| ID | Feature | Steps | Expected | Actual | Status |
| --- | --- | --- | --- | --- | --- |
| SET-01 | Persistence after reload & invalid timezone validation | Reload `/settings` (`phase4-steps4-6`); submit `"India"` (`phase2-verify`, `api_verify.mjs`, `auth.test.js`). | Valid settings persist; `"India"` rejected with `400` and `/stats/overview` stays `200`. | Bio `"Competitive programmer"`, `"Asia/Kolkata"`, and 3 privacy switches persisted on reload; `"India"` returned `400` (`Invalid IANA timezone`). | **PASS** |

---

## 9. UI & Phase 3 New Features

| ID | Feature | Steps | Expected | Actual | Status |
| --- | --- | --- | --- | --- | --- |
| UI-01 | Viewports (`375px`, `768px`, `1440px`) | Resize `/problems` and `/` to `375x812`, `768x1024`, `1440x900` (`phase4-steps4-6`). | Clean mobile bottom-nav / tablet / desktop sidebar layout. | All 3 viewports rendered cleanly with zero broken overlays. | **PASS** |
| UI-02 | Console errors & SPA route refresh | Check `list_console_messages` and reload `/problems` & `/u/user_a`. | Zero runtime JS errors; both routes reload cleanly. | `0` JS errors across authenticated pages; `/problems` and `/u/user_a` reloaded cleanly. | **PASS** |
| P3-01 | Revision queue (`Due Today`) | Test `GET /api/problems/due`, `POST /api/problems/:id/review`, `solvedAt` preservation (`problems.test.js`, Dashboard UI). | `1,3,7,21` days on Reviewed, `1` day reset on Forgot, `solvedAt` unchanged. | Passed in Jest and Dashboard UI (`"Reviewed! Next review in 1 day"`). | **PASS** |
| P3-02 | Better problem filters & sorting | Test Topic, Date range, `sort` (`date`, `difficulty`, `timeMinutes`) via Jest & `/problems` UI. | Accurate ordering (`easy < medium < hard`, time, date). | Passed in Jest and `/problems` UI. | **PASS** |
| P3-03 | Platform Stats card | Test `GET /api/sync/status` & Dashboard `"Platform Stats"` card (`sync_integration.test.js`, UI). | Shows LC difficulty counts + CF rating + last synced separate from logged totals. | Passed in Jest and Dashboard UI. | **PASS** |
| P3-04 | Learning Insights | Test `GET /api/stats/insights` & Dashboard `"Learning Insights"` card (`stats.test.js`, UI). | Weakest topics, avg time by difficulty, 3 retry problems. | Passed in Jest and Dashboard UI. | **PASS** |
| P3-05 | CSV export & import | Test filtered export, preview, duplicate skip, row errors, formula-injection escaping (`problems.test.js`, UI). | Export filters & escapes `[=+\-@\t\r]`; import previews & skips duplicates. | Passed in Jest and `/problems` UI. | **PASS** |
| P3-06 | Topic cleanup & migration | Test canonicalizer + `--dry-run` / `--apply` (`topics.test.js`, `bigo_test`, `/problems` UI). | `Array`/`arrays`->`array`, `dp`->`dynamic programming`. | Passed in Jest; migrated `5` `dp` docs in `bigo_test`; re-run modified `0`. | **PASS** |
| P3-07 | Dark mode | Asked user before implementing. | — | Skipped per user preference (light mode retained). | **SKIPPED** |
| DEP-12 | Live cross-site Vercel/Safari/Incognito cookie check | Check deployed site refresh persistence in Safari & Incognito. | Session survives reload (or add `/api` proxy rewrite in `client/vercel.json`). | No deployed live URL configured locally; `client/vercel.json` left unchanged pending live verification. | **NOT TESTED** |

**Manual steps for NOT TESTED Deployment Check (`DEP-12`):**
1. Open the deployed Vercel URL in **Safari** and in **Incognito/Private** mode, log in, navigate to `/problems`, and reload.
2. If login does not survive reload due to cross-site third-party cookie blocking, add a `/api/:path*` rewrite pointing to your backend URL before the `/(.*)` SPA rewrite in `client/vercel.json` and set `VITE_API_URL=/api`.
