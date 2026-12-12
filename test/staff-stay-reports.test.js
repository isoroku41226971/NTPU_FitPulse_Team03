const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { formatStayDuration, listOpenVisits, checkIn } = require('../src/visits');

let server;
let base;
let staff;
let student;

function request(path, cookie, body) {
  return fetch(base + path, {
    redirect: 'manual',
    headers: cookie ? { Cookie: cookie } : {},
    ...(body ? { method: 'POST', body: body instanceof FormData ? body : new URLSearchParams(body) } : {}),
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

test('FP-72: staff open-visit list formats stay duration and flags overstays >= 120 min', async () => {
  assert.equal(formatStayDuration(0), '已入場 0 分鐘');
  assert.equal(formatStayDuration(45), '已入場 45 分鐘');
  assert.equal(formatStayDuration(120), '已入場 2 小時');
  assert.equal(formatStayDuration(135), '已入場 2 小時 15 分');

  const recent = checkIn('student01', 1);
  const overdue = checkIn('student02', 2);
  assert.ok(recent.visit && overdue.visit);

  db.prepare(`UPDATE visits SET checked_in_at = datetime('now', 'localtime', '-30 minutes') WHERE visit_id = ?`)
    .run(recent.visit.visit_id);
  db.prepare(`UPDATE visits SET checked_in_at = datetime('now', 'localtime', '-135 minutes') WHERE visit_id = ?`)
    .run(overdue.visit.visit_id);

  const open = listOpenVisits();
  const recentRow = open.find(v => v.visit_id === recent.visit.visit_id);
  const overdueRow = open.find(v => v.visit_id === overdue.visit.visit_id);
  assert.equal(recentRow.is_overstay, false);
  assert.equal(overdueRow.is_overstay, true);
  assert.match(recentRow.stay_label, /已入場 30 分鐘/);
  assert.match(overdueRow.stay_label, /已入場 2 小時 15 分/);

  // FP-67 moved the open-visit list to the check page; the desk keeps the overstay alert.
  const desk = await (await request('/staff', staff)).text();
  assert.match(desk, /目前有 <strong>1<\/strong> 位學生在場超過 2 小時/);
  const html = await (await request('/staff/check', staff)).text();
  assert.match(html, /目前有 <strong>1<\/strong> 位學生在場超過 2 小時/);
  assert.match(html, new RegExp(`data-visit-id="${overdue.visit.visit_id}" data-venue-id="\\d+" class="visit-overstay"`));
  assert.match(html, /逾時提醒 · 請確認是否忘記 check-out/);
  assert.match(html, /已入場 2 小時 15 分/);
});

test('FP-72: staff reports support venue/status filtering, in-progress transitions, staff notes, and photo lightbox', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf1sAAAAASUVORK5CYII=', 'base64');
  const form = new FormData();
  form.set('venue_id', '1');
  form.set('category', '器材故障');
  form.set('message', '跑步機面板閃爍');
  form.set('photo', new Blob([png], { type: 'image/png' }), 'treadmill.png');
  assert.equal((await request('/reports', student, form)).status, 303);

  assert.equal((await request('/reports', student, {
    venue_id: '2', category: '環境問題', message: '場地地板潮濕',
  })).status, 303);

  const [report1, report2] = db.prepare('SELECT report_id FROM venue_reports ORDER BY report_id').all().map(r => r.report_id);

  // Student cannot update status/notes or view staff photo
  assert.equal((await request(`/staff/reports/${report1}/update`, student, { status: 'in_progress', staff_note: 'x' })).status, 403);
  assert.equal((await request(`/staff/reports/${report1}/photo`, student)).status, 403);

  // Validation checks
  assert.equal((await request(`/staff/reports/${report1}/update`, staff, { status: 'bad', staff_note: '' })).status, 400);
  assert.equal((await request(`/staff/reports/${report1}/update`, staff, { status: 'in_progress', staff_note: 'a'.repeat(401) })).status, 400);

  // Transition report1 to in_progress with staff note; unresolved pending-count remains 2
  assert.equal((await request(`/staff/reports/${report1}/update`, staff, {
    status: 'in_progress',
    staff_note: '已聯絡廠商排程檢修',
  })).status, 303);
  assert.deepEqual(await (await request('/staff/reports/pending-count', staff)).json(), { count: 2 });

  // Filter by venue=1 & status=in_progress
  const filteredInProgress = await (await request('/staff/reports?venue_id=1&status=in_progress', staff)).text();
  assert.match(filteredInProgress, /跑步機面板閃爍/);
  assert.match(filteredInProgress, /已聯絡廠商排程檢修/);
  assert.match(filteredInProgress, /id="report-lightbox"/);
  assert.match(filteredInProgress, /class="report-photo-trigger"/);
  assert.doesNotMatch(filteredInProgress, /場地地板潮濕/);

  // Filter by status=pending shows only report2
  const filteredPending = await (await request('/staff/reports?status=pending', staff)).text();
  assert.match(filteredPending, /場地地板潮濕/);
  assert.doesNotMatch(filteredPending, /跑步機面板閃爍/);

  // Resolve report1 via update endpoint; pending-count drops to 1
  assert.equal((await request(`/staff/reports/${report1}/update`, staff, {
    status: 'resolved',
    staff_note: '已完成更換並測試正常',
  })).status, 303);
  assert.deepEqual(await (await request('/staff/reports/pending-count', staff)).json(), { count: 1 });

  const filteredResolved = await (await request('/staff/reports?status=resolved', staff)).text();
  assert.match(filteredResolved, /跑步機面板閃爍/);
  assert.match(filteredResolved, /已完成更換並測試正常/);
  assert.doesNotMatch(filteredResolved, /場地地板潮濕/);
});

test('FP-72: students see only their own report progress with staff notes, merged reports follow the main report', async () => {
  const other = await login('student02', 'student-demo');
  assert.equal((await request('/reports', student, { venue_id: '3', category: '其他', message: '桌球網鬆了' })).status, 303);
  assert.equal((await request('/reports', student, { venue_id: '3', category: '其他', message: '桌球網也歪了' })).status, 303);
  const otherSubmit = await request('/reports', other, { venue_id: '4', category: '環境問題', message: '他人的排球場回報' });
  assert.equal(otherSubmit.headers.get('location'), '/reports?submitted=1#my-reports');

  const ids = db.prepare("SELECT report_id, message FROM venue_reports WHERE venue_id = 3 ORDER BY report_id").all();
  const [main, duplicate] = ids.map(row => row.report_id);

  let page = await (await request('/reports', student)).text();
  assert.match(page, /我的回報進度/);
  assert.match(page, new RegExp(`id="my-report-${main}" data-status="pending"`));
  assert.match(page, /已收到/);
  assert.doesNotMatch(page, /他人的排球場回報/);

  assert.equal((await request(`/staff/reports/${duplicate}/merge`, staff, { target_id: main })).status, 303);
  assert.equal((await request(`/staff/reports/${main}/update`, staff, { status: 'in_progress', staff_note: '已請廠商週五更換球網' })).status, 303);
  page = await (await request('/reports', student)).text();
  assert.match(page, new RegExp(`id="my-report-${main}" data-status="in_progress"`));
  assert.match(page, new RegExp(`id="my-report-${duplicate}" data-status="in_progress"`));
  assert.match(page, new RegExp(`已與同場地、同分類的回報 #${main} 合併處理`));
  assert.match(page, /櫃台補充說明：<\/strong>已請廠商週五更換球網/);

  assert.equal((await request(`/staff/reports/${main}/update`, staff, { status: 'resolved', staff_note: '球網已更換完成' })).status, 303);
  page = await (await request('/reports', student)).text();
  assert.match(page, new RegExp(`id="my-report-${main}" data-status="resolved"`));
  assert.match(page, /已處理/);
  assert.match(page, /球網已更換完成/);

  const otherPage = await (await request('/reports', other)).text();
  assert.match(otherPage, /他人的排球場回報/);
  assert.doesNotMatch(otherPage, /桌球網鬆了/);
});
