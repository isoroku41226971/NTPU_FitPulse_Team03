const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { listVenues, setAvailability, REOPEN_NOTICE_TTL_MS } = require('../src/venues');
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
  db.prepare('DELETE FROM venue_closure_schedules').run();
  db.prepare('DELETE FROM venue_announcements').run();
  db.prepare(`
    UPDATE venues
    SET current_count = 0,
        availability = '開放中',
        closure_reason = NULL,
        closure_until = NULL,
        temporary_capacity = NULL,
        temporary_capacity_until = NULL,
        temporary_capacity_reason = NULL,
        reopened_notice_until = NULL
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
    closure_reason: '校隊集訓',
    closure_until: untilInput,
  });
  assert.equal(resClosed.status, 303);

  venue = listVenues().find(v => v.venue_id === 2);
  assert.equal(venue.availability, '課程使用中');
  assert.equal(venue.temporary_capacity, null);
  assert.equal(venue.closure_reason, '校隊集訓');
  assert.equal(venue.closure_until, Date.parse(untilInput + ':00+08:00'));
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
  assert.equal(venue.closure_reason, null);
  assert.equal(venue.closure_until, null);

  // Verify /staff renders unified #venue-status cards with 3 modes and no legacy #availability section
  const staffHtml = await (await request('/staff', staff)).text();
  assert.match(staffHtml, /id="venue-status"/);
  assert.doesNotMatch(staffHtml, /id="availability"/);
  assert.match(staffHtml, /正常開放/);
  assert.match(staffHtml, /停止開放/);
  assert.match(staffHtml, /維修縮減/);
  assert.match(staffHtml, /\/js\/staff-venue-status\.js/);
});

test('FP-96: timed closures distinguish maintenance, update one marquee item, and preserve manual notices', async () => {
  const path = '/staff/venues/1/status';
  const until = taipeiMinute(Date.now() + 3600000);
  const closed = { mode: 'closed', closed_availability: '課程使用中', closure_reason: '校隊集訓', closure_until: until };
  assert.equal((await request(path, staff, { ...closed, closure_reason: ' ' })).status, 400);
  assert.equal((await request(path, staff, { ...closed, closure_until: '' })).status, 400);
  assert.equal((await request(path, staff, { ...closed, closure_until: '2099-02-30T12:00' })).status, 400);
  assert.equal((await request(path, staff, { ...closed, closure_until: '2020-01-01T12:00' })).status, 400);
  assert.equal(listVenues()[0].display_status, 'open');
  const visit = checkIn('student01', 1).visit;
  assert.equal((await request(path, staff, closed)).status, 303);
  assert.equal((await request('/staff/venues/2/status', staff, {
    ...closed, closed_availability: '維護中', closure_reason: '照明檢修',
  })).status, 303);
  assert.equal((await request('/staff/venues/3/status', staff, {
    mode: 'reduced', temporary_capacity: 8,
  })).status, 303);

  let [gym, badminton, tableTennis] = listVenues();
  assert.equal(gym.display_status, 'closed');
  assert.equal(gym.label, '暫停入場');
  assert.equal(badminton.display_status, 'maintenance');
  assert.equal(badminton.label, '暫停入場');
  assert.equal(tableTennis.display_status, 'reduced');
  assert.equal(tableTennis.canEnter, true);
  const html = await (await request('/')).text();
  assert.match(html, /data-venue-status="closed"[\s\S]*停開原因：校隊集訓/);
  assert.match(html, /data-venue-status="maintenance"[\s\S]*停開原因：照明檢修/);
  assert.equal(checkIn('student02', 1).error, 'closed');
  assert.equal((await request('/staff/check-out', staff, { visit_id: visit.visit_id })).status, 303);

  const notice = publicBulletins().find(item => item.text.includes('校隊集訓'));
  assert.equal(notice.kind, 'closure');
  assert.equal(notice.endsAt, gym.closure_until);
  assert.equal((await request('/staff/venues/1/announcement', staff, {
    message: '自備毛巾', expires_at: taipeiMinute(Date.now() + 7200000),
  })).status, 303);
  assert.equal((await request(path, staff, { ...closed, closure_reason: '賽前集訓' })).status, 303);
  const updated = publicBulletins().filter(item => item.id === notice.id);
  assert.equal(updated.length, 1);
  assert.match(updated[0].text, /賽前集訓/);

  assert.equal((await request('/staff/venues/2/status', staff, { mode: 'open' })).status, 303);
  assert.ok(!publicBulletins().some(item => item.text.includes('照明檢修')));
  assert.ok(checkIn('student02', 1, gym.closure_until).visit);
  [gym] = listVenues();
  assert.equal(gym.display_status, 'open');
  assert.equal(gym.closure_until, null);
  assert.ok(!publicBulletins().some(item => item.id === notice.id));
  assert.equal(gym.announcement, '自備毛巾');
});

test('the bulletin list includes generated venue notices with no edit or withdrawal actions', async () => {
  const path = '/staff/bulletins';
  const start = taipeiMinute(Date.now() - 60000);
  const end = taipeiMinute(Date.now() + 3600000);
  assert.equal((await request('/staff/venues/1/status', staff, {
    mode: 'closed', closed_availability: '維護中', closure_reason: '地板保養', closure_until: end,
  })).status, 303);
  assert.equal((await request('/staff/venues/2/status', staff, {
    mode: 'reduced', temporary_capacity: 12, temporary_capacity_reason: '兩面球場檢修',
  })).status, 303);
  assert.equal((await request(path, staff, {
    kind: 'campus', message: '運動會通知', starts_at: start, ends_at: end,
  })).status, 303);

  const html = await (await request(path, staff)).text();
  const generated = [...html.matchAll(/<article class="notice" data-status-notice>([\s\S]*?)<\/article>/g)].map(match => match[1]);
  assert.equal(generated.length, 2);
  assert.match(generated[0], /地板保養[\s\S]*href="\/staff#venue-status-1"/);
  assert.match(generated[1], /兩面球場檢修[\s\S]*href="\/staff#venue-status-2"/);
  assert.doesNotMatch(generated.join(''), /withdraw|\?edit=|撤下訊息/);
  assert.match(html, /運動會通知[\s\S]*編輯訊息[\s\S]*撤下訊息/);
  assert.equal((await request(path + '?edit=-3001', staff)).status, 404);
  assert.equal((await request(path + '/-3001/withdraw', staff, {})).status, 404);
  assert.equal((await request(path, staff, { id: '-2002' })).status, 404);
  assert.match(await (await request(path, staff)).text(), /地板保養/);

  assert.equal((await request('/staff/venues/1/status', staff, { mode: 'open' })).status, 303);
  assert.equal((await request('/staff/venues/2/status', staff, { mode: 'open' })).status, 303);
  const reopened = await (await request(path, staff)).text();
  assert.doesNotMatch(reopened, /地板保養|兩面球場檢修/);
  assert.match(reopened, /已正常開放/);
  assert.match(reopened, /運動會通知/);
});

test('scheduled maintenance previews exactly seven days in advance, starts on time, and reopens at its end', async () => {
  const path = '/staff/venues/2/status';
  const day = 24 * 60 * 60 * 1000;
  const startInput = taipeiMinute(Date.now() + 8 * day);
  const endInput = taipeiMinute(Date.now() + 8 * day + 3600000);
  const startsAt = Date.parse(startInput + ':00+08:00');
  const endsAt = Date.parse(endInput + ':00+08:00');
  const fields = {
    mode: 'closed', closed_availability: '維護中', closure_reason: '更換天花板照明',
    closure_starts: startInput, closure_until: endInput,
  };
  const initially = await (await request('/staff', staff)).text();
  assert.match(initially, /name="closure_starts"[^>]*value="\d{4}-\d{2}-\d{2}T\d{2}:\d{2}"/);
  assert.equal((await request(path, staff, { ...fields, closure_until: startInput })).status, 400);
  assert.equal((await request(path, staff, { ...fields, closure_starts: 'invalid' })).status, 400);
  assert.equal((await request(path, student, fields)).status, 403);
  assert.equal((await request(path, staff, fields)).status, 303);
  const management = await (await request('/staff/bulletins', staff)).text();
  assert.match(management, /更換天花板照明[\s\S]*發布至首頁/);
  assert.doesNotMatch(await (await request('/')).text(), /更換天花板照明/);

  const findNotice = now => publicBulletins(now).find(item => item.text.includes('更換天花板照明'));
  assert.equal(findNotice(startsAt - 7 * day - 1), undefined);
  assert.equal(findNotice(startsAt - 7 * day).upcoming, true);
  assert.equal(findNotice(startsAt - 1).endsAt, startsAt);
  assert.equal(listVenues(startsAt - 1)[1].availability, '開放中');
  assert.equal(checkIn('student01', 2, startsAt).error, 'closed');
  assert.equal(listVenues(startsAt)[1].availability, '維護中');
  assert.match(findNotice(startsAt).text, /維護中，暫停入場/);
  assert.equal(findNotice(startsAt).endsAt, endsAt);
  assert.ok(checkIn('student01', 2, endsAt).visit);
  assert.equal(findNotice(endsAt), undefined);
});

test('rescheduling replaces the old notice and saving normal hours cancels the pending closure', async () => {
  const path = '/staff/venues/3/status';
  const fields = {
    mode: 'closed', closed_availability: '課程使用中', closure_reason: '原定集訓',
    closure_starts: taipeiMinute(Date.now() + 3600000),
    closure_until: taipeiMinute(Date.now() + 7200000),
  };
  assert.equal((await request(path, staff, fields)).status, 303);
  let home = await (await request('/')).text();
  assert.match(home, /id="upcoming-closure-notices"[^>]*>[\s\S]*原定集訓/);
  assert.equal((await request(path, staff, { ...fields, closure_reason: '調整後集訓' })).status, 303);
  home = await (await request('/')).text();
  assert.doesNotMatch(home, /原定集訓/);
  assert.match(home, /調整後集訓/);
  assert.equal((await request(path, staff, { mode: 'open' })).status, 303);
  home = await (await request('/')).text();
  assert.doesNotMatch(home, /調整後集訓/);
  assert.match(home, /id="upcoming-closure-notices"[^>]+hidden/);
});

test('FP-84: saving normal open status broadcasts a 3-day marquee notice that expires automatically and clears on closure', async () => {
  const path = '/staff/venues/2/status';
  const beforeSave = Date.now();
  assert.equal((await request(path, staff, { mode: 'open' })).status, 303);
  const afterSave = Date.now();

  const notice = publicBulletins().find(item => item.kind === 'open' && item.text.includes('羽球場已正常開放'));
  assert.ok(notice);
  assert.ok(notice.endsAt >= beforeSave + REOPEN_NOTICE_TTL_MS && notice.endsAt <= afterSave + REOPEN_NOTICE_TTL_MS);
  assert.match(notice.text, /可用容量 24 人，公告至 /);

  const homeHtml = await (await request('/')).text();
  assert.match(homeHtml, /羽球場已正常開放（可用容量 24 人，公告至 /);

  // Still visible just before 3 days expire; removed once 3 days elapse
  assert.ok(publicBulletins(notice.endsAt - 1000).some(item => item.id === notice.id));
  assert.equal(publicBulletins(notice.endsAt).some(item => item.id === notice.id), false);

  // Switching to reduced or closed clears the open marquee notice
  assert.equal((await request(path, staff, { mode: 'reduced', temporary_capacity: 12 })).status, 303);
  assert.equal(publicBulletins().some(item => item.kind === 'open' && item.text.includes('羽球場已正常開放')), false);

  assert.equal((await request(path, staff, { mode: 'open' })).status, 303);
  assert.ok(publicBulletins().some(item => item.kind === 'open' && item.text.includes('羽球場已正常開放')));

  const futureEnd = taipeiMinute(Date.now() + 3600000);
  assert.equal((await request(path, staff, {
    mode: 'closed',
    closed_availability: '維護中',
    closure_reason: '臨時清潔',
    closure_until: futureEnd,
  })).status, 303);
  assert.equal(publicBulletins().some(item => item.kind === 'open' && item.text.includes('羽球場已正常開放')), false);
});
