const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { listVenues, setAvailability } = require('../src/venues');
const { checkIn } = require('../src/visits');
const { publicBulletins } = require('../src/bulletins');
const { taipeiMinute, displayTaipeiMinute } = require('../src/taipei-time');

let server;
let base;
let staff;
let student;

function request(path, cookie, body) {
  return fetch(base + path, {
    redirect: 'manual',
    headers: cookie ? { Cookie: cookie } : {},
    ...(body ? { method: 'POST', body: new URLSearchParams(body) } : {}),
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

beforeEach(() => {
  db.prepare('DELETE FROM visits').run();
  db.prepare(`
    UPDATE venues
    SET current_count = 0,
        availability = '開放中',
        temporary_capacity = NULL,
        temporary_capacity_until = NULL,
        temporary_capacity_reason = NULL
  `).run();
});

test('FP-84: closing clearance pauses open venues, lists un-checked-out students, and completes after confirming all departures', async () => {
  // Authorization checks
  assert.equal((await request('/staff/closing/start', null, {})).status, 302);
  assert.equal((await request('/staff/closing/start', student, {})).status, 403);

  const v1 = checkIn('student01', 1);
  const v2 = checkIn('student02', 2);
  assert.ok(v1.visit && v2.visit);

  const startRes = await request('/staff/closing/start', staff, {});
  assert.equal(startRes.status, 303);
  assert.equal(startRes.headers.get('location'), '/staff?clearance=1#closing-clearance');

  // All open venues are now paused in 維護中, blocking new check-ins
  assert.ok(listVenues().every(venue => venue.availability === '維護中'));
  assert.equal(checkIn('student03', 3).error, 'closed');

  // Clearance checklist shows both remaining students
  let html = await (await request('/staff?clearance=1', staff)).text();
  assert.match(html, /目前共有 <strong>2<\/strong> 位學生位於已暫停開放的場地內/);
  assert.match(html, new RegExp(`data-clearance-visit-id="${v1.visit.visit_id}"`));
  assert.match(html, new RegExp(`data-clearance-visit-id="${v2.visit.visit_id}"`));

  // Confirm first student left
  const confirm1 = await request('/staff/check-out', staff, { visit_id: v1.visit.visit_id, return_to: 'clearance' });
  assert.equal(confirm1.status, 303);
  assert.equal(confirm1.headers.get('location'), `/staff?checked_out=${v1.visit.visit_id}&clearance=1#closing-clearance`);

  html = await (await request('/staff?clearance=1', staff)).text();
  assert.match(html, /目前共有 <strong>1<\/strong> 位學生位於已暫停開放的場地內/);
  assert.doesNotMatch(html, new RegExp(`data-clearance-visit-id="${v1.visit.visit_id}"`));
  assert.match(html, new RegExp(`data-clearance-visit-id="${v2.visit.visit_id}"`));

  // Confirm second student left -> clearance completed banner
  assert.equal((await request('/staff/check-out', staff, { visit_id: v2.visit.visit_id, return_to: 'clearance' })).status, 303);
  html = await (await request('/staff?clearance=1', staff)).text();
  assert.match(html, /所有暫停開放場地已完成清場確認（0 人在場）/);
  for (const id of [1, 2, 3, 4]) setAvailability(id, '開放中');
});

test('FP-84: timed partial maintenance reduces capacity with reason and automatically restores after end time', async () => {
  const path = '/staff/venues/2/capacity';
  const untilMs = Date.now() + 2 * 60 * 60 * 1000;
  const untilInput = taipeiMinute(untilMs);
  const untilParsed = Date.parse(untilInput + ':00+08:00');
  const untilLabel = displayTaipeiMinute(untilParsed);

  // Validation & authorization
  assert.equal((await request(path, student, { temporary_capacity: 12 })).status, 403);
  assert.equal((await request(path, staff, {
    temporary_capacity: 12,
    temporary_capacity_until: '2020-01-01T10:00',
  })).status, 400);
  assert.equal((await request(path, staff, {
    temporary_capacity: 12,
    temporary_capacity_reason: 'x'.repeat(121),
  })).status, 400);

  // Set partial maintenance capacity (24 -> 12 for 兩面羽球場維修)
  const res = await request(path, staff, {
    temporary_capacity: 12,
    temporary_capacity_reason: '兩面羽球場維修',
    temporary_capacity_until: untilInput,
  });
  assert.equal(res.status, 303);

  const venueDuring = listVenues().find(v => v.venue_id === 2);
  assert.equal(venueDuring.capacity, 12);
  assert.equal(venueDuring.temporary_capacity_reason, '兩面羽球場維修');
  assert.equal(venueDuring.temporary_capacity_until, untilParsed);
  assert.equal(venueDuring.temporary_capacity_label, `暫時降容至 12 人（兩面羽球場維修） · 預計 ${untilLabel} 自動恢復`);

  // Check dashboard, staff page, and marquee reflect maintenance reason + restore time
  const homeHtml = await (await request('/')).text();
  assert.match(homeHtml, /羽球場：0 \/ 12 人/);
  assert.match(homeHtml, new RegExp(`暫時降容至 12 人（兩面羽球場維修） · 預計 ${untilLabel} 自動恢復`));
  assert.match(homeHtml, new RegExp(`羽球場臨時容量調整為 12 人（原容量 24 人）（兩面羽球場維修），預計 ${untilLabel} 自動恢復`));

  const staffHtml = await (await request('/staff', staff)).text();
  assert.match(staffHtml, /目前暫降為 12 人（兩面羽球場維修）/);

  // Enforce lowered capacity (12) while active
  db.prepare('UPDATE venues SET current_count = 12 WHERE venue_id = 2').run();
  assert.equal(checkIn('student01', 2, untilParsed - 60000).error, 'full');

  // Once current time passes temporary_capacity_until, capacity automatically restores to 24
  assert.equal(publicBulletins(untilParsed).length, 0);
  const checkAfter = checkIn('student01', 2, untilParsed);
  assert.ok(checkAfter.visit);

  const venueAfter = listVenues(untilParsed).find(v => v.venue_id === 2);
  assert.equal(venueAfter.capacity, 24);
  assert.equal(venueAfter.temporary_capacity, null);
  assert.equal(venueAfter.temporary_capacity_until, null);
  assert.equal(venueAfter.temporary_capacity_reason, null);
  assert.equal(venueAfter.temporary_capacity_label, null);
});

test('FP-84: unified /staff/venues/:id/status handles open, closed, and reduced modes mutually exclusively', async () => {
  const path = '/staff/venues/2/status';
  const untilMs = Date.now() + 90 * 60 * 1000;
  const untilInput = taipeiMinute(untilMs);

  // Authorization
  assert.equal((await request(path, null, { mode: 'open' })).status, 302);
  assert.equal((await request(path, student, { mode: 'open' })).status, 403);

  // Validation
  assert.equal((await request('/staff/venues/99/status', staff, { mode: 'open' })).status, 404);
  assert.equal((await request(path, staff, { mode: 'unknown' })).status, 400);
  assert.equal((await request(path, staff, { mode: 'closed', closed_availability: '開放中' })).status, 400);
  assert.equal((await request(path, staff, { mode: 'reduced', temporary_capacity: '' })).status, 400);
  assert.equal((await request(path, staff, { mode: 'reduced', temporary_capacity: 25 })).status, 400);
  assert.equal((await request(path, staff, {
    mode: 'reduced',
    temporary_capacity: 10,
    temporary_capacity_until: '2020-01-01T10:00',
  })).status, 400);
  assert.equal((await request(path, staff, {
    mode: 'reduced',
    temporary_capacity: 10,
    temporary_capacity_reason: 'x'.repeat(121),
  })).status, 400);

  // 1. Switch to 維修縮減 -> sets temporary capacity while keeping availability 開放中
  const resReduced = await request(path, staff, {
    mode: 'reduced',
    temporary_capacity: 10,
    temporary_capacity_reason: '羽球場維修半場',
    temporary_capacity_until: untilInput,
  });
  assert.equal(resReduced.status, 303);
  assert.equal(resReduced.headers.get('location'), '/staff#venue-status');

  let venue = listVenues().find(v => v.venue_id === 2);
  assert.equal(venue.availability, '開放中');
  assert.equal(venue.capacity, 10);
  assert.equal(venue.temporary_capacity, 10);
  assert.equal(venue.temporary_capacity_reason, '羽球場維修半場');
  assert.ok(venue.temporary_capacity_until);

  // 2. Switch to 停止開放 (課程使用中) -> blocks check-in AND clears temporary capacity
  const resClosed = await request(path, staff, {
    mode: 'closed',
    closed_availability: '課程使用中',
  });
  assert.equal(resClosed.status, 303);

  venue = listVenues().find(v => v.venue_id === 2);
  assert.equal(venue.availability, '課程使用中');
  assert.equal(venue.temporary_capacity, null);
  assert.equal(venue.temporary_capacity_reason, null);
  assert.equal(venue.temporary_capacity_until, null);
  assert.equal(venue.capacity, 24);
  assert.equal(checkIn('student01', 2).error, 'closed');

  // 3. Switch back to 正常開放 -> restores 開放中 and original capacity
  assert.equal((await request(path, staff, { mode: 'open' })).status, 303);
  venue = listVenues().find(v => v.venue_id === 2);
  assert.equal(venue.availability, '開放中');
  assert.equal(venue.capacity, 24);
  assert.equal(venue.temporary_capacity, null);

  // Verify /staff renders unified #venue-status cards with 3 modes and no legacy #availability section
  const staffHtml = await (await request('/staff', staff)).text();
  assert.match(staffHtml, /id="venue-status"/);
  assert.doesNotMatch(staffHtml, /id="availability"/);
  assert.match(staffHtml, /正常開放/);
  assert.match(staffHtml, /停止開放/);
  assert.match(staffHtml, /維修縮減/);
  assert.match(staffHtml, /\/js\/staff-venue-status\.js/);
});
