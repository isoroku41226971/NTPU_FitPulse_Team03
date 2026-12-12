// FP-19 (T5): staff check-in — visits table, venues.current_count and the capacity limit.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { checkIn, listOpenVisits } = require('../src/visits');
const { listVenues } = require('../src/venues');

let server;
let base;
let staff01;
let staff02;
let student;

const form = (fields, cookie) => ({
  method: 'POST',
  redirect: 'manual',
  headers: {
    'Content-Type': 'application/x-www-form-urlencoded',
    ...(cookie ? { Cookie: cookie } : {}),
  },
  body: new URLSearchParams(fields),
});

const login = async (username, password) => {
  const response = await fetch(base + '/login', form({ username, password }));
  return response.headers.getSetCookie().find(value => value.startsWith('sid=')).split(';')[0];
};

const get = (path, cookie) =>
  fetch(base + path, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });

const postCheckIn = (fields, cookie = staff01) => fetch(base + '/staff/check-in', form(fields, cookie));

before(async () => {
  server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  base = 'http://127.0.0.1:' + server.address().port;
  staff01 = await login('staff01', 'staff-demo');
  staff02 = await login('staff02', 'staff-demo');
  student = await login('student01', 'student-demo');
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  db.close();
});

// Every test starts with empty venues.
beforeEach(() => {
  db.prepare('DELETE FROM visits').run();
  db.prepare('UPDATE venues SET current_count = 0').run();
});

const VENUE = { weights: 1, badminton: 2, tableTennis: 3, volleyball: 4 };

const venue = id => listVenues().find(v => v.venue_id === id);
const visitCount = () => db.prepare('SELECT COUNT(*) AS n FROM visits').get().n;

// The invariant from the design rules: for every venue, current_count equals
// the number of visits that have not been checked out.
function assertCountsMatchVisits() {
  const rows = db
    .prepare(`
      SELECT n.venue_id, n.current_count,
             (SELECT COUNT(*) FROM visits v WHERE v.venue_id = n.venue_id AND v.checked_out_at IS NULL) AS inside
      FROM venues n ORDER BY n.venue_id
    `)
    .all();
  for (const row of rows) assert.equal(row.current_count, row.inside, 'venue ' + row.venue_id);
}

// Fill a venue to `count` people with extra students that exist only in this test.
function fillVenue(venueId, count) {
  const addUser = db.prepare(
    "INSERT OR IGNORE INTO users (username, display_name, role, password_hash) VALUES (?, ?, 'student', 'x')"
  );
  for (let i = 1; i <= count; i += 1) {
    const username = `filler${venueId}-${i}`;
    addUser.run(username, '測試學生 ' + username);
    assert.ok(checkIn(username, venueId).visit, username);
  }
}

test('visits table has the agreed columns', () => {
  const columns = db.prepare("SELECT name FROM pragma_table_info('visits')").all().map(c => c.name);
  assert.deepEqual(columns, ['visit_id', 'user_id', 'venue_id', 'checked_in_at', 'checked_out_at', 'created_at']);
});

test('staff check-in adds one open visit and raises current_count by 1', async () => {
  const response = await postCheckIn({ username: 'student01', venue_id: VENUE.weights });
  assert.equal(response.status, 303);
  const visits = db.prepare('SELECT * FROM visits').all();
  assert.equal(visits.length, 1);
  assert.equal(response.headers.get('location'), '/staff?checked_in=' + visits[0].visit_id);
  assert.equal(visits[0].venue_id, VENUE.weights);
  assert.equal(visits[0].checked_out_at, null);
  assert.ok(visits[0].checked_in_at);
  assert.equal(venue(VENUE.weights).current_count, 1);
  assertCountsMatchVisits();

  // The front desk confirms it and lists the student as inside.
  const page = await (await get(response.headers.get('location'), staff01)).text();
  assert.ok(page.includes('已為 示範學生 01（student01）check-in 到重訓室'));
  assert.ok(page.includes('目前場內（1 人）'));

  // The public dashboard shows the new count without a login.
  const dashboard = await (await get('/')).text();
  assert.match(dashboard, /aria-label="重訓室：1 \/ 30 人"/);
});

test('current_count equals the number of people inside after several check-ins', async () => {
  const plan = [
    ['student01', VENUE.weights], ['student02', VENUE.weights], ['student03', VENUE.badminton],
    ['student04', VENUE.volleyball], ['student05', VENUE.weights],
  ];
  for (const [username, venue_id] of plan) {
    assert.equal((await postCheckIn({ username, venue_id })).status, 303, username);
    assertCountsMatchVisits();
  }
  // Rejected attempts must not change either side.
  await postCheckIn({ username: 'student01', venue_id: VENUE.badminton });
  await postCheckIn({ username: 'nobody', venue_id: VENUE.badminton });
  assertCountsMatchVisits();
  assert.deepEqual(listVenues().map(v => v.current_count), [3, 1, 0, 1]);
  assert.equal(listOpenVisits().length, 5);
});

test('a full venue rejects check-in with a "full" message and saves nothing', async () => {
  fillVenue(VENUE.volleyball, 12);
  assert.equal(venue(VENUE.volleyball).current_count, 12);
  const before = visitCount();

  const response = await postCheckIn({ username: 'student01', venue_id: VENUE.volleyball });
  assert.equal(response.status, 409);
  const html = await response.text();
  assert.ok(html.includes('排球場已滿，可加入候補'));
  assert.equal(visitCount(), before);
  assert.equal(venue(VENUE.volleyball).current_count, 12);
  assertCountsMatchVisits();

  // The student was not checked in anywhere, so another venue still works.
  assert.equal((await postCheckIn({ username: 'student01', venue_id: VENUE.weights })).status, 303);
});

// HTTP level: the two responses are 303 and 409. Requests in one Node process run one
// after the other, so the real parallel case (separate connections) is covered by
// test/concurrency.test.js (FP-25).
test('two staff taking the last place at the same time: only one succeeds', async () => {
  fillVenue(VENUE.volleyball, 11);
  const [a, b] = await Promise.all([
    postCheckIn({ username: 'student01', venue_id: VENUE.volleyball }, staff01),
    postCheckIn({ username: 'student02', venue_id: VENUE.volleyball }, staff02),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [303, 409]);
  assert.equal(venue(VENUE.volleyball).current_count, 12);
  assert.equal(listOpenVisits().filter(v => v.venue_id === VENUE.volleyball).length, 12);
  assertCountsMatchVisits();
});

test('a student who is already inside cannot be checked in again', async () => {
  assert.equal((await postCheckIn({ username: 'student01', venue_id: VENUE.weights })).status, 303);
  for (const venue_id of [VENUE.weights, VENUE.badminton]) {
    const response = await postCheckIn({ username: 'student01', venue_id });
    assert.equal(response.status, 409);
    assert.ok((await response.text()).includes('目前已在重訓室'));
  }
  assert.equal(visitCount(), 1);
  assert.deepEqual(listVenues().map(v => v.current_count), [1, 0, 0, 0]);
  // The database also refuses a second open visit for the same student.
  const { user_id } = db.prepare("SELECT user_id FROM users WHERE username = 'student01'").get();
  assert.throws(() => db.prepare('INSERT INTO visits (user_id, venue_id) VALUES (?, ?)').run(user_id, VENUE.badminton));
});

test('missing or unknown student or venue is rejected and saves nothing', async () => {
  const attempts = [
    [{}, '請選擇學生和場地'],
    [{ username: 'student01' }, '請選擇學生和場地'],
    [{ venue_id: VENUE.weights }, '請選擇學生和場地'],
    [{ username: 'student01', venue_id: 'abc' }, '請選擇學生和場地'],
    [{ username: 'student01', venue_id: '99' }, '找不到這個場地'],
    [{ username: 'nobody', venue_id: VENUE.weights }, '查無此學生帳號'],
    [{ username: 'staff02', venue_id: VENUE.weights }, '查無此學生帳號'],
  ];
  for (const [fields, message] of attempts) {
    const response = await postCheckIn(fields);
    assert.equal(response.status, 400, JSON.stringify(fields));
    assert.ok((await response.text()).includes(message), JSON.stringify(fields));
  }
  assert.equal(visitCount(), 0);
  assertCountsMatchVisits();
});

test('only staff can check in: students get 403 and visitors go to the login page', async () => {
  const fields = { username: 'student02', venue_id: VENUE.weights };
  assert.equal((await postCheckIn(fields, student)).status, 403);
  const visitor = await postCheckIn(fields, null);
  assert.equal(visitor.status, 302);
  assert.ok(visitor.headers.get('location').startsWith('/login'));
  assert.equal(visitCount(), 0);
  assert.equal(venue(VENUE.weights).current_count, 0);
});

test('the front-desk page shows the form, the venues and an empty list', async () => {
  const response = await get('/staff/check', staff01);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.ok(html.includes('action="/staff/check-in"'));
  for (const text of ['student01', 'student06', '重訓室（0 / 30 人）', '排球場（0 / 12 人）', '目前沒有人在場內。']) {
    assert.ok(html.includes(text), text);
  }
  assert.ok(!html.includes('staff02）'));
});
