// FP-53 (T31, S8): a freed place is held for the first student on the waitlist for
// 10 minutes. The hold clock is replaced (holds.clock.now), so no test waits.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { checkIn, checkOut } = require('../src/visits');
const { listVenues, setAvailability, setTemporaryCapacity } = require('../src/venues');
const { joinWaitlist, myWaitlist, myNotices } = require('../src/waitlist');
const holds = require('../src/holds');

const VOLLEYBALL = 4; // capacity 12
const BADMINTON = 2;
const MINUTE = 60 * 1000;
const START = Date.parse('2026-12-11T20:00:00+08:00');
let now = START;
holds.clock.now = () => now;

let server;
let base;
const cookies = {};

const userId = username => db.prepare('SELECT user_id FROM users WHERE username = ?').get(username).user_id;
const venue = id => listVenues().find(v => v.venue_id === id);
const entry = (username, venueId) => db.prepare(`SELECT status, held_until FROM waitlist_entries
  WHERE user_id = ? AND venue_id = ? ORDER BY entry_id DESC LIMIT 1`).get(userId(username), venueId);

function addStudent(username) {
  db.prepare("INSERT OR IGNORE INTO users (username, display_name, role, password_hash) VALUES (?, ?, 'student', 'x')")
    .run(username, '測試學生 ' + username);
}

// Fill a venue to `count` people with students that exist only in this test.
function fillVenue(venueId, count) {
  for (let i = 1; i <= count; i += 1) {
    const username = `filler${venueId}-${i}`;
    addStudent(username);
    assert.ok(checkIn(username, venueId).visit, username);
  }
}

// Volleyball full (12/12) with student01, student02, student03 waiting in that order.
function fullWithQueue(names = ['student01', 'student02', 'student03']) {
  fillVenue(VOLLEYBALL, 12);
  for (const name of names) assert.ok(joinWaitlist(userId(name), VOLLEYBALL).position, name);
}

// One person leaves the volleyball court.
function oneLeaves(venueId = VOLLEYBALL) {
  const visit = db.prepare('SELECT visit_id FROM visits WHERE venue_id = ? AND checked_out_at IS NULL LIMIT 1').get(venueId);
  assert.ok(checkOut(visit.visit_id).visit);
}

// Give a student 3 check-ins today without leaving them inside.
function useDailyLimit(username) {
  const insert = db.prepare(`INSERT INTO visits (user_id, venue_id, checked_in_at, checked_out_at)
    VALUES (?, 1, datetime('now', 'localtime'), datetime('now', 'localtime'))`);
  for (let i = 0; i < 3; i += 1) insert.run(userId(username));
}

const form = (fields, cookie) => ({
  method: 'POST',
  redirect: 'manual',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...(cookie ? { Cookie: cookie } : {}) },
  body: new URLSearchParams(fields),
});

async function login(username, password) {
  const response = await fetch(base + '/login', form({ username, password }));
  return response.headers.getSetCookie().find(value => value.startsWith('sid=')).split(';')[0];
}

const mine = async who => (await fetch(base + '/waitlist/mine', { headers: { Cookie: cookies[who] } })).json();
const deskCheckIn = (username, venueId) =>
  fetch(base + '/staff/check-in', form({ username, venue_id: String(venueId) }, cookies.staff01));

before(async () => {
  server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  base = 'http://127.0.0.1:' + server.address().port;
  for (const name of ['student01', 'student02', 'student03']) cookies[name] = await login(name, 'student-demo');
  cookies.staff01 = await login('staff01', 'staff-demo');
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  db.close();
});

beforeEach(() => {
  now = START;
  db.prepare('DELETE FROM waitlist_entries').run();
  db.prepare('DELETE FROM visits').run();
  db.prepare("UPDATE venues SET current_count = 0, temporary_capacity = NULL, availability = '開放中'").run();
});

test('a check-out holds the freed place for the first student in line for 10 minutes', async () => {
  fullWithQueue();
  oneLeaves();

  assert.deepEqual(entry('student01', VOLLEYBALL), { status: 'held', held_until: START + 10 * MINUTE });
  assert.equal(entry('student02', VOLLEYBALL).status, 'waiting');
  const card = venue(VOLLEYBALL);
  assert.equal(card.current_count, 11);
  assert.equal(card.held_count, 1);
  assert.equal(card.canEnter, false, 'the free place is not free for everyone');
  assert.equal(card.admission, '開放中 · 名額保留給候補');
  assert.equal(card.held_label, '1 個名額保留給候補中');
  assert.equal(card.label, '名額保留給候補', 'a held place is not shown as free space');
  assert.equal(card.crowd, 'red');

  // The student's own in-app notice, with the deadline in Taiwan time.
  const first = await mine('student01');
  assert.equal(first.entries[0].status, 'held');
  assert.equal(first.entries[0].held_until_label, '20:10');
  assert.deepEqual(first.notices.map(n => n.text), ['排球場的名額保留給你，請在 20:10 前到櫃台 check-in。']);
  const page = await (await fetch(base + '/', { headers: { Cookie: cookies.student01 } })).text();
  assert.match(page, /排球場的名額保留給你，請在 20:10 前到櫃台 check-in。/);
  assert.match(page, /<strong>名額保留給你<\/strong>，請在 <strong class="waitlist-deadline">20:10<\/strong>/);

  // The second student only sees their position.
  const second = await mine('student02');
  assert.equal(second.entries[0].position, 2);
  assert.equal(second.entries[0].status, 'waiting');
  assert.deepEqual(second.notices, []);
});

test('nobody else can use a held place; the student it is held for can', async () => {
  fullWithQueue();
  addStudent('walkin');
  oneLeaves();

  const other = checkIn('walkin', VOLLEYBALL);
  assert.equal(other.error, 'reserved');
  const otherWaiter = checkIn('student02', VOLLEYBALL);
  assert.equal(otherWaiter.error, 'reserved', 'second in line must wait too');

  const desk = await deskCheckIn('walkin', VOLLEYBALL);
  assert.equal(desk.status, 409);
  assert.match(await desk.text(), /排球場的空位保留給候補學生示範學生 01，20:10 前未報到才會釋出（11 \/ 12 人）/);
  assert.equal(venue(VOLLEYBALL).current_count, 11, 'nothing saved');

  assert.ok(checkIn('student01', VOLLEYBALL).visit);
  assert.equal(entry('student01', VOLLEYBALL).status, 'done');
  assert.equal(venue(VOLLEYBALL).held_count, 0);
  assert.equal(venue(VOLLEYBALL).current_count, 12);
});

test('after 10 minutes the hold passes to the next student, and the first is told', async () => {
  fullWithQueue();
  oneLeaves();

  now = START + 10 * MINUTE - 1;
  await mine('student01');
  assert.equal(entry('student01', VOLLEYBALL).status, 'held', 'still held one millisecond before');

  now = START + 10 * MINUTE;
  const first = await mine('student01'); // viewing passes the expired hold on (rule 4)
  assert.deepEqual(first.entries, []);
  assert.deepEqual(first.notices.map(n => n.text), ['排球場保留給你的名額已在 20:10 過期，已讓給下一位。']);
  assert.deepEqual(entry('student02', VOLLEYBALL), { status: 'held', held_until: now + 10 * MINUTE });
  assert.equal(checkIn('student01', VOLLEYBALL).error, 'reserved', 'too late for the first student');
});

test('when nobody else is waiting, an expired hold becomes a normal free place', () => {
  fullWithQueue(['student01']);
  addStudent('walkin');
  oneLeaves();
  assert.equal(checkIn('walkin', VOLLEYBALL).error, 'reserved');

  now = START + 11 * MINUTE;
  assert.ok(checkIn('walkin', VOLLEYBALL).visit, 'check-in itself checks expiry first');
  assert.equal(entry('student01', VOLLEYBALL).status, 'expired');
});

test('a student at the daily check-in limit is skipped and leaves the queue', async () => {
  fullWithQueue();
  useDailyLimit('student01');
  oneLeaves();

  assert.equal(entry('student01', VOLLEYBALL).status, 'skipped');
  assert.equal(entry('student02', VOLLEYBALL).status, 'held');
  const first = await mine('student01');
  assert.deepEqual(first.entries, []);
  assert.deepEqual(first.notices.map(n => n.text), ['你今天已 check-in 3 次，已移出排球場的候補。']);
});

test('a student at the daily limit cannot join a waitlist', async () => {
  fillVenue(VOLLEYBALL, 12);
  useDailyLimit('student01');
  const response = await fetch(base + '/waitlist', form({ venue_id: '4' }, cookies.student01));
  assert.equal(response.status, 409);
  assert.match(await response.text(), /你今天已 check-in 3 次，已達每日上限，今天不能再加入候補/);
  assert.deepEqual(myWaitlist(userId('student01')), []);
});

test('a student inside another venue is passed over but keeps their position', () => {
  fullWithQueue();
  assert.ok(checkIn('student01', BADMINTON).visit);
  oneLeaves();

  assert.equal(entry('student01', VOLLEYBALL).status, 'waiting');
  assert.equal(entry('student02', VOLLEYBALL).status, 'held');
  assert.equal(myWaitlist(userId('student01'))[0].position, 1);

  // Next freed place, after student01 has left the badminton court: their turn.
  oneLeaves(BADMINTON);
  oneLeaves();
  assert.equal(entry('student01', VOLLEYBALL).status, 'held');
});

test('a student who enters another venue gives up a hold they already had', () => {
  fullWithQueue();
  oneLeaves();
  assert.equal(entry('student01', VOLLEYBALL).status, 'held');

  assert.ok(checkIn('student01', BADMINTON).visit);
  assert.equal(entry('student01', VOLLEYBALL).status, 'waiting');
  assert.equal(entry('student02', VOLLEYBALL).status, 'held');
});

test('raising the temporary capacity holds one place per free place, in order', () => {
  assert.equal(setTemporaryCapacity(VOLLEYBALL, 2), 1);
  fillVenue(VOLLEYBALL, 2);
  for (const name of ['student01', 'student02', 'student03']) assert.ok(joinWaitlist(userId(name), VOLLEYBALL).position);

  assert.equal(setTemporaryCapacity(VOLLEYBALL, 4), 1);
  assert.deepEqual(['student01', 'student02', 'student03'].map(n => entry(n, VOLLEYBALL).status),
    ['held', 'held', 'waiting']);
  assert.equal(venue(VOLLEYBALL).held_count, 2);
});

test('closing the venue puts holds back to waiting; reopening holds the place again', () => {
  fullWithQueue();
  oneLeaves();
  assert.equal(setAvailability(VOLLEYBALL, '維護中'), 1);
  assert.equal(entry('student01', VOLLEYBALL).status, 'waiting');
  assert.equal(venue(VOLLEYBALL).held_count, 0);

  now = START + 30 * MINUTE;
  assert.equal(setAvailability(VOLLEYBALL, '開放中'), 1);
  assert.deepEqual(entry('student01', VOLLEYBALL), { status: 'held', held_until: now + 10 * MINUTE });
});

test('cancelling a held place hands it to the next student', async () => {
  fullWithQueue();
  oneLeaves();
  const response = await fetch(base + '/waitlist/cancel', form({ venue_id: '4' }, cookies.student01));
  assert.equal(response.status, 303);
  assert.equal(entry('student01', VOLLEYBALL).status, 'cancelled');
  assert.equal(entry('student02', VOLLEYBALL).status, 'held');
});

test('the public live update says how many places are held, never for whom', async () => {
  fullWithQueue();
  const controller = new AbortController();
  const response = await fetch(base + '/events', { signal: controller.signal });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const nextMessage = async () => {
    for (;;) {
      const end = buffer.indexOf('\n\n');
      if (end !== -1) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const data = block.split('\n').filter(line => line.startsWith('data: '));
        if (data.length) return data.map(line => line.slice(6)).join('\n');
        continue;
      }
      const chunk = await reader.read();
      if (chunk.done) throw new Error('stream ended');
      buffer += decoder.decode(chunk.value, { stream: true });
    }
  };
  try {
    await nextMessage(); // initial state
    oneLeaves();
    const raw = await nextMessage();
    const volleyball = JSON.parse(raw).venues.find(v => v.venue_id === VOLLEYBALL);
    assert.equal(volleyball.held_count, 1);
    assert.equal(volleyball.canEnter, false);
    assert.doesNotMatch(raw, /student0|示範學生|held_until/);
  } finally {
    controller.abort();
  }
});

test('two desks at the same moment: only the student the place is held for gets in', async () => {
  fullWithQueue();
  addStudent('walkin');
  oneLeaves();
  const [walkin, holder] = await Promise.all([deskCheckIn('walkin', VOLLEYBALL), deskCheckIn('student01', VOLLEYBALL)]);
  assert.deepEqual([walkin.status, holder.status], [409, 303]);
  assert.equal(venue(VOLLEYBALL).current_count, 12);
});

test('notices are private: another student does not see a place held for someone else', () => {
  fullWithQueue();
  oneLeaves();
  assert.equal(myNotices(userId('student02')).length, 0);
  assert.equal(myNotices(userId('student03')).length, 0);
  assert.equal(myNotices(userId('student01'))[0].kind, 'held');
});
