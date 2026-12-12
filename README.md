# NTPU FitPulse

Real-time sports center capacity and public-hour management. Students check how crowded each venue is before leaving the dorm; front-desk staff check people in and out, and students can join a waitlist when a venue is full.

NTPU Software Engineering — Team 03 Scrum project. **All data in this app is fictional demo data**; it is not connected to any NTPU system.

## Team

| Role | Member |
| --- | --- |
| Product Owner | 陳泓青 |
| Scrum Master | 彭權毅 |
| Developers | All members |

## Links

- Jira (space key `FP`): https://100063isoroku.atlassian.net/jira/software/projects/FP/boards/35
- [Product rules](docs/design.md)
- [Working Agreement](docs/working-agreement.md)
- [Definition of Done](docs/definition-of-done.md)
- [Test record](docs/test-record.md)
- [Daily Scrum notes](docs/daily-scrum.md)

## Tech stack

- Node.js + Express 5
- EJS templates (server-rendered pages)
- SQLite via `better-sqlite3`
- GitHub Actions runs `npm test` on every pull request

The project skeleton, styles and login approach are reused from this team's earlier CampusFix project.

## Setup and run

Requirements: [Node.js](https://nodejs.org/) 20 or later and Git.

```bash
git clone https://github.com/isoroku41226971/NTPU_FitPulse_Team03.git
cd NTPU_FitPulse_Team03
npm install
npm start
```

Open http://localhost:3000. To use another port: `PORT=3001 npm start` (PowerShell: `$env:PORT=3001; npm start`).

- `npm run dev` restarts the server automatically when files change.
- `npm test` runs the automated tests.
- The database is created automatically at `data/fitpulse.db`. To start fresh, stop the server and delete `data/`.
- http://localhost:3000/health returns `{"status":"ok"}`.

## Render 網頁版使用 Windows PC/SC 讀卡機

本機版讀卡和鍵盤型 USB 讀卡機仍可依原方式操作。透過 Render 網頁使用 EZ100PU 等 PC/SC 讀卡機時，請在**同一台插著讀卡機的 Windows 電腦**安裝 Node.js、讀卡機驅動並取得這個專案。

1. 在專案目錄執行 `npm install`，再執行 `npm run reader:local`。將視窗保持開啟。
2. 用桌面 Chrome 開啟 FitPulse Render 網站，以登記站帳號登入。輸入連線程式顯示的配對碼並按「連接本機讀卡機」。若 Chrome 詢問本機網路權限，允許 FitPulse 存取。
3. 選擇進場、離場或綁卡，再插入相容的晶片卡。關閉連線程式後，重新啟動會產生新配對碼。

連線程式只在 `127.0.0.1:43197` 接受這個 FitPulse Render 網址的配對請求。請勿分享配對碼。EZ100PU 只能讀接觸式晶片卡。

## Staff peak-hour chart (FP-57)

Run `npm run seed:peak-hours` to populate the previous four complete Taipei calendar weeks with fictional check-in and check-out times. The command replaces only the chart's synthetic history. Sign in as staff and open **尖峰人潮圖** in the staff portal (`/staff/peak-hours`). Select a venue to see average concurrent attendance by weekday and hour. The page shows an empty state before seeding.

## Project structure

```
src/
  server.js   starts the HTTP server
  app.js      Express setup and routes
  db.js       SQLite connection and schema
  users.js    demo accounts, password hashing and seed
  venues.js   venue seed and the dashboard's venue list
  visits.js   check-in / check-out (visits + venues.current_count in one transaction)
  staff.js    front-desk routes under /staff
  live.js     live dashboard updates (GET /events, Server-Sent Events)
  waitlist.js student waitlist (join, cancel, queue position, notices) and the dashboard page
  holds.js    held places for the first student in line (S8)
  fair-use.js daily check-in count shared by check-in, waitlist and holds (S9)
  auth.js     login/logout sessions and the staff-only check
views/        EJS pages (partials/ holds the shared header and footer)
public/       static files (css/, js/dashboard.js)
test/         automated tests (node --test)
docs/         product rules, working agreement, DoD, test record, Daily Scrum
```

## Venue dashboard (FP-5)

The public home page reads occupancy from SQLite on every request. First startup seeds
重訓室 (30), 羽球場 (24), 桌球室 (16), 排球場 (12), initially empty.
Restarts only add missing venues and preserve existing counts and capacities.
Crowd colours use exact occupancy: green <60%, yellow >=60% and <90%, red >=90%.
Text labels accompany colours, and all information is labelled Demo data.

Integration: `venues.venue_id` is the stable key; `capacity` and `current_count` are integers.
Future staff check-in/out work must update `current_count` in the same transaction as visits.
Since FP-23 the dashboard updates itself (see below); reloading still works.
Run `node --test test/venues.test.js` for threshold, restart/persistence and seed tests.

## Staff check-in (FP-19)

Staff log in and open `/staff`, pick a student and a venue, and press Check-in. A check-in is
refused when the venue is full (the student should join the waitlist) or when the student is
already inside a venue. Each check-in inserts a `visits` row and adds 1 to
`venues.current_count` in one transaction; `checkIn()` and `listOpenVisits()` live in `src/visits.js`.

## Daily check-in limit (S9)

Each student can be checked in at most 3 times per day, across all venues (`DAILY_CHECK_IN_LIMIT`
in `src/visits.js`). `checkIn()` counts the student's visits whose `checked_in_at` is today
(server local date) inside the check-in transaction; a 4th attempt returns `daily-limit` and the
front desk shows the reason. Checking out does not give a check-in back; the count starts again
the next day. Run `node --test test/daily-limit.test.js` for these rules.

## Staff check-out (S4 / FP-7, FP-21)

On `/staff`, press Check-out beside the student's current visit. The staff-only
`POST /staff/check-out` accepts `visit_id`, records `checked_out_at` and subtracts
one from the venue count in a single immediate transaction. A missing or closed
visit is rejected; submitting an old form cannot close a newer visit. Departure
is allowed even when the venue is closed or its temporary capacity is reduced.
After commit, all open dashboards receive the new count through SSE. Success
redirects to the desk with the departure time, so refreshing does not repeat it.

Run `node --test test/check-out.test.js test/live.test.js` for S4 integration checks.
## Last place only once (FP-25)

Check-in reads the count and saves the visit inside one `BEGIN IMMEDIATE` transaction, so
when two front desks take the last place at the same moment, one succeeds and the other is
told the venue is full; this also holds for a temporary capacity. `test/concurrency.test.js`
runs check-ins in parallel from separate database connections (worker threads) to prove it;
replacing `.immediate` with an ordinary transaction makes those tests fail.

## Waitlist (S7 / FP-10, FP-51)

A logged-in student sees **加入候補** on a venue card when that venue is open and full
(the temporary capacity counts). After joining, the card shows **你排第 N 位** and a
**取消候補** button; everyone sees the waitlist length (**候補 N 人**). Joining is refused,
with the reason, when the venue still has room, is closed, the student is already inside
it, or is already in its queue. A student may wait for several venues. When staff check
a waiting student in, that entry ends. Routes (students only): `POST /waitlist`,
`POST /waitlist/cancel` (both take `venue_id`) and `GET /waitlist/mine` (JSON positions,
used by the dashboard script after each live update). Rows live in `waitlist_entries`.
Tests: `test/waitlist.test.js`.

## Held places (S8 / FP-11, FP-53)

When a place frees up (check-out, a higher temporary capacity, or a venue opening again),
it is held for the first student in line for 10 minutes. That student sees
**排球場的名額保留給你，請在 HH:MM 前到櫃台 check-in** at the top of the dashboard and on
the venue card; everyone else sees **1 個名額保留給候補中** and the venue counts as full.
The front desk cannot check anyone else in to a held place and is told who it is held for
and until when. After 10 minutes the hold passes to the next student (the first one is
told it expired); with nobody left, the place is free again. A student at the daily limit
(S9) leaves the queue; a student inside another venue is passed over but keeps their
position. There is no timer: expiry is checked when a page or the desk is viewed, and in
tests the clock is replaced (`holds.clock.now`). Code: `src/holds.js`; the daily count is
shared with S9 in `src/fair-use.js`. Tests: `test/holds.test.js`.

## Live dashboard updates (FP-23)

The home page opens `GET /events` (Server-Sent Events, no login needed). Each connection
first receives the current venue list, then a new list whenever a check-in (or check-out)
commits: call `notifyVenuesChanged()` from `src/live.js` after the transaction. The browser
script `public/js/dashboard.js` updates the cards in place; the crowd colour and label come
from the server, so the thresholds stay in `src/venues.js`. If the server restarts, the
browser reconnects after 2 seconds and receives the current counts again.

## Demo account credentials

All accounts are fictional and created automatically on first start (passwords are stored only as hashes).

| Username | Password | Role |
| --- | --- | --- |
| `student01` … `student06` | `student-demo` | Student — views the dashboard, joins waitlists |
| `staff01`, `staff02` | `staff-demo` | Front-desk staff — checks students in and out (`/staff`) |

Pages under `/staff` require a staff login: not logged in → login page; a student account → 403.

## Contributing

- Branch: `feature/FP-xx-short-name`; PR title starts with the Jira key, e.g. `FP-12 Add staff check-in`.
- `main` is protected: every change needs a pull request approved by another member, and CI must pass.
- Fill in the PR template's test card before requesting review.
