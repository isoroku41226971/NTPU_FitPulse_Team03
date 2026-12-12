// S9: each student can check in at most 3 times per day (fair use).
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { DAILY_CHECK_IN_LIMIT, checkIn, checkOut } = require('../src/visits');

let server;
let base;
let staff;

const form = (fields, cookie) => ({
  method: 'POST',
  redirect: 'manual',
  headers: {
    'Content-Type': 'application/x-www-form-urlencoded',
    ...(cookie ? { Cookie: cookie } : {}),
  },
  body: new URLSearchParams(fields),
});

before(async () => {
  server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  base = 'http://127.0.0.1:' + server.address().port;
  const response = await fetch(base + '/login', form({ username: 'staff01', password: 'staff-demo' }));
  staff = response.headers.getSetCookie().find(value => value.startsWith('sid=')).split(';')[0];
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  db.close();
});

// Every test starts with empty venues and no visit history.
beforeEach(() => {
  db.prepare('DELETE FROM visits').run();
  db.prepare('UPDATE venues SET current_count = 0').run();
});

const VENUE = { weights: 1, badminton: 2, tableTennis: 3, volleyball: 4 };

const postCheckIn = fields => fetch(base + '/staff/check-in', form(fields, staff));
const visitCount = username =>
  db.prepare('SELECT COUNT(*) AS n FROM visits v JOIN users u ON u.user_id = v.user_id WHERE u.username = ?')
    .get(username).n;
const headcount = venueId => db.prepare('SELECT current_count FROM venues WHERE venue_id = ?').get(venueId).current_count;

// One complete visit: check in, then check out again.
function visitOnce(username, venueId) {
  const result = checkIn(username, venueId);
  assert.ok(result.visit, `${username} -> venue ${venueId}: ${result.error}`);
  assert.ok(checkOut(result.visit.visit_id).visit);
  return result.visit;
}

// Move every visit of a student back by whole days, as if it happened earlier.
function moveVisitsBack(username, days) {
  db.prepare(`
    UPDATE visits
    SET checked_in_at = datetime(checked_in_at, ?),
        checked_out_at = datetime(checked_out_at, ?)
    WHERE user_id = (SELECT user_id FROM users WHERE username = ?)
  `).run(`-${days} days`, `-${days} days`, username);
}

test('the limit is 3 check-ins per day', () => {
  assert.equal(DAILY_CHECK_IN_LIMIT, 3);
});

test('AC1: the 4th check-in on the same day is rejected with the reason', async () => {
  // Three visits through the front-desk form, to different venues.
  for (const venue_id of [VENUE.weights, VENUE.badminton, VENUE.weights]) {
    const response = await postCheckIn({ username: 'student01', venue_id });
    assert.equal(response.status, 303, 'venue ' + venue_id);
    const { visit_id } = db.prepare('SELECT visit_id FROM visits ORDER BY visit_id DESC').get();
    assert.ok(checkOut(visit_id).visit);
  }

  const fourth = await postCheckIn({ username: 'student01', venue_id: VENUE.tableTennis });
  assert.equal(fourth.status, 409);
  const html = await fourth.text();
  assert.ok(html.includes('示範學生 01 今天已 check-in 3 次，已達每日上限 3 次，明天才能再 check-in'));

  // Nothing was saved: no 4th visit, and nobody was added to the venue.
  assert.equal(visitCount('student01'), 3);
  assert.equal(headcount(VENUE.tableTennis), 0);

  // The limit is per student: another student can still check in.
  assert.equal((await postCheckIn({ username: 'student02', venue_id: VENUE.tableTennis })).status, 303);
});

test('AC2: the count starts again the next day', () => {
  for (let i = 0; i < 3; i += 1) visitOnce('student01', VENUE.weights);
  assert.equal(checkIn('student01', VENUE.weights).error, 'daily-limit');

  // The same three visits, but made yesterday: today starts from zero.
  moveVisitsBack('student01', 1);
  for (let i = 0; i < 3; i += 1) visitOnce('student01', VENUE.badminton);
  assert.equal(checkIn('student01', VENUE.badminton).error, 'daily-limit');
  assert.equal(visitCount('student01'), 6);
});

test('AC2: visits from earlier days do not count towards today', () => {
  for (let i = 0; i < 3; i += 1) visitOnce('student01', VENUE.weights);
  moveVisitsBack('student01', 7);
  assert.ok(checkIn('student01', VENUE.weights).visit);
});

test('AC3: checking out does not give a check-in back', () => {
  visitOnce('student01', VENUE.weights);
  visitOnce('student01', VENUE.weights);
  const third = checkIn('student01', VENUE.weights);
  assert.ok(third.visit);

  // Still inside after the 3rd check-in: the reason is "already inside".
  assert.equal(checkIn('student01', VENUE.badminton).error, 'already-inside');

  // After checking out, the three uses are still counted.
  assert.ok(checkOut(third.visit.visit_id).visit);
  const again = checkIn('student01', VENUE.badminton);
  assert.equal(again.error, 'daily-limit');
  assert.equal(again.used, 3);
  assert.equal(again.limit, 3);
  assert.equal(headcount(VENUE.badminton), 0);
});

test('rejected check-ins do not use up the daily count', () => {
  // Full venue, unknown venue: rejected, so nothing is counted.
  db.prepare('UPDATE venues SET current_count = capacity WHERE venue_id = ?').run(VENUE.volleyball);
  assert.equal(checkIn('student01', VENUE.volleyball).error, 'full');
  assert.equal(checkIn('student01', 99).error, 'unknown-venue');
  db.prepare('UPDATE venues SET current_count = 0 WHERE venue_id = ?').run(VENUE.volleyball);

  for (let i = 0; i < 3; i += 1) visitOnce('student01', VENUE.weights);
  assert.equal(checkIn('student01', VENUE.weights).error, 'daily-limit');
  // Being refused by the limit does not add to it either.
  assert.equal(checkIn('student01', VENUE.weights).used, 3);
});

test('a student at the limit is told about the limit even when the venue is full', () => {
  for (let i = 0; i < 3; i += 1) visitOnce('student01', VENUE.weights);
  db.prepare('UPDATE venues SET current_count = capacity WHERE venue_id = ?').run(VENUE.volleyball);
  assert.equal(checkIn('student01', VENUE.volleyball).error, 'daily-limit');
  db.prepare('UPDATE venues SET current_count = 0 WHERE venue_id = ?').run(VENUE.volleyball);
});
