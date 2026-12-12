// S4 / FP-7, implementation FP-21: check-out and its integration with S3/S5/S12.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { checkIn, checkOut, getVisit, listOpenVisits } = require('../src/visits');

let server;
let base;
let staff01;
let staff02;
let student;
const form = (fields, cookie) => ({
  method: 'POST', redirect: 'manual',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...(cookie ? { Cookie: cookie } : {}) },
  body: new URLSearchParams(fields),
});
const post = (visitId, cookie = staff01) => fetch(base + '/staff/check-out', form({ visit_id: visitId }, cookie));
const count = id => db.prepare('SELECT current_count FROM venues WHERE venue_id = ?').get(id).current_count;
const login = async (username, password) => {
  const response = await fetch(base + '/login', form({ username, password }));
  assert.equal(response.status, 303);
  return response.headers.getSetCookie().find(value => value.startsWith('sid=')).split(';')[0];
};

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
  if (server) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  db.close();
});
beforeEach(() => {
  db.prepare('DELETE FROM visits').run();
  db.prepare("UPDATE venues SET current_count = 0, availability = '開放中', temporary_capacity = NULL").run();
});

test('S4-01: check-out records departure, decrements only its venue and updates the desk/dashboard', async () => {
  const visit = checkIn('student01', 1).visit;
  checkIn('student02', 1);
  checkIn('student03', 2);
  const response = await post(visit.visit_id);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/staff?checked_out=' + visit.visit_id);
  const saved = getVisit(visit.visit_id);
  assert.match(saved.checked_out_at, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  assert.ok(saved.checked_out_at >= saved.checked_in_at);
  assert.equal(saved.checked_in_at, visit.checked_in_at);
  assert.equal(count(1), 1);
  assert.equal(count(2), 1);
  assert.equal(listOpenVisits().some(row => row.visit_id === visit.visit_id), false);
  for (let refresh = 0; refresh < 2; refresh++) {
    const html = await fetch(base + response.headers.get('location'), { headers: { Cookie: staff01 } }).then(r => r.text());
    assert.match(html, /student01.*check-out 離開重訓室，離場時間：/);
    assert.ok(!html.includes(`data-visit-id="${visit.visit_id}"`));
    assert.equal(count(1), 1);
  }
  const dashboard = await fetch(base + '/').then(r => r.text());
  assert.match(dashboard, /aria-label="重訓室：1 \/ 30 人"/);
  assert.match(dashboard, /aria-label="羽球場：1 \/ 24 人"/);
});

test('S4-02: absent or already checked-out visit is rejected without changing history/counts', async () => {
  const visit = checkIn('student01', 1).visit;
  assert.equal((await post(visit.visit_id)).status, 303);
  const departure = getVisit(visit.visit_id).checked_out_at;
  for (const id of [visit.visit_id, 999999]) {
    const response = await post(id);
    assert.equal(response.status, 409);
    assert.match(await response.text(), /學生不在場內或此筆紀錄已 check-out/);
    assert.equal(count(1), 0);
    assert.equal(getVisit(visit.visit_id).checked_out_at, departure);
  }
});

test('S4-03: two staff submitting the same visit succeed once, leaving the remaining student inside', async () => {
  const visit = checkIn('student01', 1).visit;
  const remaining = checkIn('student02', 1).visit;
  const results = await Promise.all([post(visit.visit_id, staff01), post(visit.visit_id, staff02)]);
  assert.deepEqual(results.map(r => r.status).sort(), [303, 409]);
  assert.equal(count(1), 1);
  assert.equal(getVisit(remaining.visit_id).checked_out_at, null);
  assert.equal(listOpenVisits().length, 1);
});

test('S4-04: a stale form cannot check out a new visit for the same student', async () => {
  const oldVisit = checkIn('student01', 1).visit;
  assert.equal((await post(oldVisit.visit_id)).status, 303);
  const newVisit = checkIn('student01', 2).visit;
  assert.ok(newVisit);
  assert.equal((await post(oldVisit.visit_id)).status, 409);
  assert.equal(count(1), 0);
  assert.equal(count(2), 1);
  assert.equal(getVisit(newVisit.visit_id).checked_out_at, null);
});

test('S4-05: guests/students cannot check out; invalid input is rejected without writes', async () => {
  const visit = checkIn('student01', 1).visit;
  const guest = await post(visit.visit_id, null);
  assert.equal(guest.status, 302);
  assert.ok(guest.headers.get('location').startsWith('/login'));
  assert.equal((await post(visit.visit_id, student)).status, 403);
  for (const id of ['', '0', '-1', '1.5', 'abc', '9007199254740992']) {
    assert.equal((await post(id)).status, 400);
  }
  const missing = await fetch(base + '/staff/check-out', form({}, staff01));
  assert.equal(missing.status, 400);
  assert.equal(count(1), 1);
  assert.equal(getVisit(visit.visit_id).checked_out_at, null);
});

test('S4-06 / S12-05: closed or temporarily over-capacity venues still allow departure', async () => {
  for (const availability of ['課程使用中', '維護中']) {
    const visit = checkIn('student01', 1).visit;
    const other = checkIn('student02', 1).visit;
    db.prepare('UPDATE venues SET availability = ?, temporary_capacity = 1 WHERE venue_id = 1').run(availability);
    assert.equal((await post(visit.visit_id)).status, 303);
    assert.equal(count(1), 1);
    assert.equal((await post(other.visit_id)).status, 303);
    assert.equal(count(1), 0);
    db.prepare("UPDATE venues SET availability = '開放中', temporary_capacity = NULL WHERE venue_id = 1").run();
  }
});

test('S4-07: failed count update rolls back the departure timestamp', () => {
  const visit = checkIn('student01', 1).visit;
  db.exec(`CREATE TEMP TRIGGER reject_checkout_count BEFORE UPDATE OF current_count ON venues
    WHEN NEW.current_count < OLD.current_count BEGIN SELECT RAISE(ABORT, 'simulated write failure'); END;`);
  try {
    assert.throws(() => checkOut(visit.visit_id), /simulated write failure/);
    assert.equal(getVisit(visit.visit_id).checked_out_at, null);
    assert.equal(count(1), 1);
    assert.equal(listOpenVisits().length, 1);
  } finally {
    db.exec('DROP TRIGGER reject_checkout_count');
  }
});

test('S4-08: each open visit has its own accessible check-out form', async () => {
  const visit = checkIn('student01', 1).visit;
  const html = await fetch(base + '/staff/check', { headers: { Cookie: staff01 } }).then(r => r.text());
  assert.match(html, /action="\/staff\/check-out"/);
  assert.ok(html.includes(`name="visit_id" value="${visit.visit_id}"`));
  assert.match(html, /aria-label="為 student01 辦理 Check-out"/);
});

test('S4-10: departure and count persist across independent application processes', () => {
  const { mkdtempSync, rmSync } = require('node:fs');
  const { tmpdir } = require('node:os');
  const path = require('node:path');
  const { execFileSync } = require('node:child_process');
  const directory = mkdtempSync(path.join(tmpdir(), 'fitpulse-checkout-'));
  const env = { ...process.env, DB_PATH: path.join(directory, 'test.db') };
  const run = code => JSON.parse(execFileSync(process.execPath, ['-e', code], {
    cwd: path.join(__dirname, '..'), env, encoding: 'utf8',
  }));
  const readState = `
    console.log(JSON.stringify({
      visits: db.prepare('SELECT * FROM visits ORDER BY visit_id').all(),
      counts: db.prepare('SELECT current_count FROM venues ORDER BY venue_id').all()
    })); db.close();`;
  try {
    const saved = run(`require('./src/app'); const {db} = require('./src/db');
      const {checkIn, checkOut} = require('./src/visits');
      checkOut(checkIn('student01', 1).visit.visit_id);
      checkIn('student02', 1); ${readState}`);
    assert.ok(saved.visits[0].checked_out_at);
    assert.equal(saved.counts[0].current_count, 1);
    assert.deepEqual(run(`require('./src/app'); const {db} = require('./src/db'); ${readState}`), saved);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
