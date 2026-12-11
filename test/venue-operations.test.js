const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { listVenues } = require('../src/venues');
const { checkIn } = require('../src/visits');

let server;
let base;
let staff;
let student;

function request(path, cookie, fields) {
  return fetch(base + path, {
    redirect: 'manual',
    headers: cookie ? { Cookie: cookie } : {},
    ...(fields ? { method: 'POST', body: new URLSearchParams(fields) } : {})
  });
}

async function login(username, password) {
  const response = await request('/login', null, { username, password });
  assert.equal(response.status, 303);
  return response.headers.getSetCookie()[0].split(';')[0];
}

before(async () => {
  server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  base = 'http://127.0.0.1:' + server.address().port;
  staff = await login('staff01', 'staff-demo');
  student = await login('student01', 'student-demo');
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  db.close();
});

test('capacity can be reduced below occupancy without changing the headcount', async () => {
  const path = '/staff/venues/1/capacity';
  for (const username of ['student01', 'student02']) assert.ok(checkIn(username, 1).visit);
  assert.equal((await request(path, student, { temporary_capacity: 1 })).status, 403);
  assert.equal((await request(path, staff, { temporary_capacity: 31 })).status, 400);
  assert.equal((await request(path, staff, { temporary_capacity: 1 })).status, 303);
  const venue = listVenues()[0];
  assert.equal(venue.capacity, 1);
  assert.equal(venue.current_count, 2);
  assert.equal(venue.canEnter, false);
  assert.equal(checkIn('student03', 1).error, 'full');
  const html = await (await request('/')).text();
  assert.match(html, /data-venue-id="1" data-can-enter="false"/);
  assert.match(html, /重訓室：2 \/ 1 人/);
  assert.equal((await request(path, staff, { temporary_capacity: '' })).status, 303);
  assert.equal(listVenues()[0].capacity, 30);
  assert.equal(listVenues()[0].canEnter, true);
});

test('public announcement is staff-only, replaceable, and excluded at expiry', async () => {
  const path = '/staff/venues/2/announcement';
  const tomorrowInTaipei = new Date(Date.now() + 32 * 3600000).toISOString().slice(0, 16);
  const notice = { message: '羽球場只開放 A 區', expires_at: tomorrowInTaipei };
  assert.equal((await request(path, student, notice)).status, 403);
  assert.equal((await request(path, staff, { ...notice, expires_at: '2000-02-01T12:00' })).status, 400);
  assert.equal((await request(path, staff, notice)).status, 303);
  assert.match(await (await request('/')).text(), /羽球場只開放 A 區/);
  assert.equal((await request(path, staff, { ...notice, message: '已開放 B 區' })).status, 303);
  assert.equal(listVenues()[1].announcement, '已開放 B 區');
  db.prepare('UPDATE venue_announcements SET expires_at = ? WHERE venue_id = 2').run(Date.now());
  assert.doesNotMatch(await (await request('/')).text(), /已開放 B 區/);
  assert.equal((await request(path, staff, { action: 'remove' })).status, 303);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM venue_announcements').get().count, 0);
});

test('student report increments a staff-only notification and can be resolved', async () => {
  const report = { venue_id: 3, category: '器材故障', message: '桌球網鬆脫' };
  const count = '/staff/reports/pending-count';
  assert.equal((await request('/reports', null, report)).status, 302);
  assert.equal((await request('/reports', student, { ...report, category: '無效分類' })).status, 400);
  assert.equal((await request('/reports', student, report)).status, 303);
  assert.equal((await request(count, student)).status, 403);
  assert.deepEqual(await (await request(count, staff)).json(), { count: 1 });
  assert.match(await (await request('/staff/reports', staff)).text(), /桌球網鬆脫/);
  assert.doesNotMatch(await (await request('/')).text(), /桌球網鬆脫/);
  const id = db.prepare('SELECT report_id FROM venue_reports').get().report_id;
  assert.equal((await request('/staff/reports/' + id + '/resolve', student, {})).status, 403);
  assert.equal((await request('/staff/reports/' + id + '/resolve', staff, {})).status, 303);
  assert.deepEqual(await (await request(count, staff)).json(), { count: 0 });
});
