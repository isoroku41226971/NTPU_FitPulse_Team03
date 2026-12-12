// FP-51 (T29, S7): a student can join a venue's waitlist only when it is full.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { checkIn, checkOut } = require('../src/visits');
const { listVenues, setAvailability, setTemporaryCapacity } = require('../src/venues');

let server;
let base;
const cookies = {};

const VENUE = { weights: 1, badminton: 2, tableTennis: 3, volleyball: 4 }; // volleyball: capacity 12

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

const join = (who, venueId) => fetch(base + '/waitlist', form({ venue_id: String(venueId) }, cookies[who]));
const cancel = (who, venueId) => fetch(base + '/waitlist/cancel', form({ venue_id: String(venueId) }, cookies[who]));
const get = (path, who) => fetch(base + path, { redirect: 'manual', headers: who ? { Cookie: cookies[who] } : {} });
const mine = async who => (await (await get('/waitlist/mine', who)).json()).entries;
const positionAt = async (who, venueId) => (await mine(who)).find(e => e.venue_id === venueId)?.position;

const venue = id => listVenues().find(v => v.venue_id === id);
const activeEntries = () =>
  db.prepare("SELECT COUNT(*) AS n FROM waitlist_entries WHERE status IN ('waiting', 'held')").get().n;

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
  db.prepare('DELETE FROM waitlist_entries').run();
  db.prepare('DELETE FROM visits').run();
  db.prepare("UPDATE venues SET current_count = 0, temporary_capacity = NULL, availability = '開放中'").run();
});

test('a venue that is not full cannot be waited for, with a reason, and nothing is saved', async () => {
  fillVenue(VENUE.volleyball, 11);
  const response = await join('student01', VENUE.volleyball);
  assert.equal(response.status, 409);
  assert.match(await response.text(), /排球場還有空位，請直接到櫃台 check-in/);
  assert.equal(activeEntries(), 0);
});

test('a closed venue cannot be waited for, even when it is full', async () => {
  fillVenue(VENUE.volleyball, 12);
  setAvailability(VENUE.volleyball, '維護中');
  const response = await join('student01', VENUE.volleyball);
  assert.equal(response.status, 409);
  assert.match(await response.text(), /排球場目前維護中，暫停入場，不能加入候補/);
  assert.equal(activeEntries(), 0);
});

test('joining a full venue shows the queue position and the dashboard shows the waitlist length', async () => {
  fillVenue(VENUE.volleyball, 12);

  const first = await join('student01', VENUE.volleyball);
  assert.equal(first.status, 303);
  assert.equal(first.headers.get('location'), '/?waitlist_joined=4');
  const page = await (await get(first.headers.get('location'), 'student01')).text();
  assert.match(page, /已加入排球場的候補/);
  assert.match(page, /你排第 <strong class="waitlist-position">1<\/strong> 位/);

  assert.equal((await join('student02', VENUE.volleyball)).status, 303);
  assert.equal(await positionAt('student01', VENUE.volleyball), 1);
  assert.equal(await positionAt('student02', VENUE.volleyball), 2);
  assert.equal(venue(VENUE.volleyball).waitlist_count, 2);

  // The public dashboard (no login) shows the length but no join or cancel buttons.
  const publicPage = await (await get('/')).text();
  assert.match(publicPage, /候補 <span class="waitlist-count">2<\/span> 人/);
  assert.doesNotMatch(publicPage, /加入候補|取消候補/);
});

test('the same student can wait for a venue only once', async () => {
  fillVenue(VENUE.volleyball, 12);
  assert.equal((await join('student01', VENUE.volleyball)).status, 303);
  const again = await join('student01', VENUE.volleyball);
  assert.equal(again.status, 409);
  assert.match(await again.text(), /你已經在排球場的候補名單中/);
  assert.equal(venue(VENUE.volleyball).waitlist_count, 1);
});

test('a student who is already inside the venue cannot join its waitlist', async () => {
  fillVenue(VENUE.volleyball, 11);
  assert.ok(checkIn('student01', VENUE.volleyball).visit); // the 12th person
  const response = await join('student01', VENUE.volleyball);
  assert.equal(response.status, 409);
  assert.match(await response.text(), /你已經在排球場裡面/);
});

test('a student can wait for several full venues at once', async () => {
  fillVenue(VENUE.volleyball, 12);
  fillVenue(VENUE.tableTennis, 16);
  assert.equal((await join('student01', VENUE.volleyball)).status, 303);
  assert.equal((await join('student01', VENUE.tableTennis)).status, 303);
  assert.deepEqual((await mine('student01')).map(e => [e.venue_id, e.position]), [[3, 1], [4, 1]]);
});

test('cancelling leaves the queue, the next student moves up, and a second cancel is refused', async () => {
  fillVenue(VENUE.volleyball, 12);
  for (const name of ['student01', 'student02', 'student03']) assert.equal((await join(name, VENUE.volleyball)).status, 303);

  const response = await cancel('student01', VENUE.volleyball);
  assert.equal(response.status, 303);
  assert.match(await (await get(response.headers.get('location'), 'student01')).text(), /已取消排球場的候補/);
  assert.equal(await positionAt('student02', VENUE.volleyball), 1);
  assert.equal(await positionAt('student03', VENUE.volleyball), 2);
  assert.equal(venue(VENUE.volleyball).waitlist_count, 2);

  assert.equal((await cancel('student01', VENUE.volleyball)).status, 409);
  // After cancelling, the student may join again and goes to the end of the queue.
  assert.equal((await join('student01', VENUE.volleyball)).status, 303);
  assert.equal(await positionAt('student01', VENUE.volleyball), 3);
});

test('"full" uses the temporary capacity set by staff', async () => {
  assert.equal(setTemporaryCapacity(VENUE.badminton, 2), 1);
  fillVenue(VENUE.badminton, 2);
  assert.equal(venue(VENUE.badminton).canJoinWaitlist, true);
  assert.equal((await join('student01', VENUE.badminton)).status, 303);
});

test('when a waiting student is checked in, they leave that waitlist', async () => {
  fillVenue(VENUE.volleyball, 12);
  assert.equal((await join('student01', VENUE.volleyball)).status, 303);
  assert.equal((await join('student02', VENUE.volleyball)).status, 303);

  // Someone leaves and staff check student01 in (S8 will hold this place for them).
  const leaving = db.prepare("SELECT visit_id FROM visits WHERE checked_out_at IS NULL AND venue_id = 4 LIMIT 1").get();
  assert.ok(checkOut(leaving.visit_id).visit);
  assert.ok(checkIn('student01', VENUE.volleyball).visit);

  assert.equal(await positionAt('student01', VENUE.volleyball), undefined);
  assert.equal(await positionAt('student02', VENUE.volleyball), 1);
  assert.equal(venue(VENUE.volleyball).waitlist_count, 1);
});

test('only students can use the waitlist: visitors go to the login page, staff get 403', async () => {
  fillVenue(VENUE.volleyball, 12);
  const visitor = await fetch(base + '/waitlist', form({ venue_id: '4' }));
  assert.equal(visitor.status, 302);
  assert.equal(visitor.headers.get('location'), '/login');
  assert.equal((await join('staff01', VENUE.volleyball)).status, 403);
  assert.equal((await get('/waitlist/mine', 'staff01')).status, 403);
  assert.equal(activeEntries(), 0);
});

test('a missing or unknown venue is rejected and saves nothing', async () => {
  for (const id of ['', 'abc', '99']) {
    assert.equal((await join('student01', id)).status, 400, 'venue_id=' + id);
  }
  assert.equal(activeEntries(), 0);
});

test('joining pushes the new waitlist length to open dashboards', async () => {
  fillVenue(VENUE.volleyball, 12);
  const controller = new AbortController();
  const response = await fetch(base + '/events', { signal: controller.signal });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const nextVenues = async () => {
    for (;;) {
      const end = buffer.indexOf('\n\n');
      if (end !== -1) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const data = block.split('\n').filter(line => line.startsWith('data: '));
        if (data.length) return JSON.parse(data.map(line => line.slice(6)).join('\n')).venues;
        continue;
      }
      const chunk = await reader.read();
      if (chunk.done) throw new Error('stream ended');
      buffer += decoder.decode(chunk.value, { stream: true });
    }
  };
  try {
    const initial = await nextVenues();
    assert.equal(initial.find(v => v.venue_id === 4).waitlist_count, 0);
    assert.equal((await join('student01', VENUE.volleyball)).status, 303);
    const updated = await nextVenues();
    assert.equal(updated.find(v => v.venue_id === 4).waitlist_count, 1);
    assert.equal(updated.find(v => v.venue_id === 4).canJoinWaitlist, true);
  } finally {
    controller.abort();
  }
});

test('two students joining at the same moment get different positions', async () => {
  fillVenue(VENUE.volleyball, 12);
  const [a, b] = await Promise.all([join('student01', VENUE.volleyball), join('student02', VENUE.volleyball)]);
  assert.deepEqual([a.status, b.status], [303, 303]);
  const positions = [await positionAt('student01', VENUE.volleyball), await positionAt('student02', VENUE.volleyball)];
  assert.deepEqual(positions.sort(), [1, 2]);
});
