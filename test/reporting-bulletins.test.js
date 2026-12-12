const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { dailyUsage } = require('../src/daily-usage');
const { publicBulletins } = require('../src/bulletins');
const { taipeiMinute } = require('../src/taipei-time');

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

test('merge preserves the original reports and restricts photos to staff', async () => {
  const fields = { venue_id: 1, category: '器材故障', message: '握把鬆脫' };
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf1sAAAAASUVORK5CYII=', 'base64');
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  form.set('photo', new Blob(['<svg/>'], { type: 'image/png' }), 'invalid.png');
  assert.equal((await request('/reports', student, form)).status, 400);
  form.set('photo', new Blob([png], { type: 'image/png' }), 'handle.png');
  assert.equal((await request('/reports', student, form)).status, 303);
  assert.equal((await request('/reports', student, { ...fields, message: '同一個握把' })).status, 303);
  const [source, root] = db.prepare('SELECT report_id FROM venue_reports ORDER BY report_id').all().map(row => row.report_id);
  const photoUrl = `/staff/reports/${source}/photo`;
  const mergeUrl = `/staff/reports/${source}/merge`;
  assert.equal((await request(photoUrl, student)).status, 403);
  assert.equal((await request(mergeUrl, student, { target_id: root })).status, 403);
  assert.equal((await request(mergeUrl, staff, { target_id: source })).status, 409);
  assert.equal((await request(mergeUrl, staff, { target_id: root })).status, 303);
  assert.deepEqual(await (await request('/staff/reports/pending-count', staff)).json(), { count: 1 });
  const photo = await request(photoUrl, staff);
  assert.equal(photo.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()), png);
  const page = await (await request('/staff/reports', staff)).text();
  assert.match(page, /已併入/);
  assert.match(page, /握把鬆脫/);
  assert.equal((await request(`/staff/reports/${root}/resolve`, staff, {})).status, 303);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM venue_reports WHERE resolved_at IS NOT NULL').get().count, 2);
});

test('daily usage accounts for visits spanning midnight and logged closures', async () => {
  const visit = db.prepare(`
    INSERT INTO visits (user_id, venue_id, checked_in_at, checked_out_at)
    SELECT user_id, 2, ?, ? FROM users WHERE username = ?
  `);
  visit.run('2026-01-04 22:00:00', '2026-01-05 09:00:00', 'student01');
  visit.run('2026-01-05 08:00:00', '2026-01-05 10:00:00', 'student02');
  visit.run('2026-01-05 09:00:00', '2026-01-06 00:00:00', 'student03');
  const history = db.prepare('INSERT INTO venue_availability_history (venue_id, availability, changed_at) VALUES (2, ?, ?)');
  history.run('維護中', '2026-01-04 23:00:00');
  history.run('開放中', '2026-01-05 01:00:00');
  assert.deepEqual(dailyUsage('2026-01-05')[1], { name: '羽球場', total: 2, peak: 2, closed_seconds: 3600 });
  assert.equal((await request('/staff/daily-usage', student)).status, 403);
  assert.equal((await request('/staff/daily-usage?date=2026-02-31', staff)).status, 400);
  assert.match(await (await request('/staff/daily-usage?date=2026-01-05', staff)).text(), /60 分/);
});

test('only actual availability changes are stamped and shown on the dashboard', async () => {
  const path = '/staff/venues/3/availability';
  assert.equal((await request(path, staff, { availability: '維護中' })).status, 303);
  const row = () => db.prepare('SELECT availability_changed_at FROM venues WHERE venue_id = 3').get();
  assert.ok(row().availability_changed_at > 0);
  assert.match(await (await request('/')).text(), /狀態自 \d{4}-\d{2}-\d{2} /);
  db.prepare('UPDATE venues SET availability_changed_at = 1 WHERE venue_id = 3').run();
  assert.equal((await request(path, staff, { availability: '維護中' })).status, 303);
  assert.equal(row().availability_changed_at, 1);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM venue_availability_history WHERE venue_id = 3').get().count, 1);
});

test('ticker shows scheduled closure previews and only active campus notices', async () => {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  const path = '/staff/bulletins';
  const future = { kind: 'closure', venue_id: 2, message: '場地施工', starts_at: taipeiMinute(now + day), ends_at: taipeiMinute(now + 2 * day) };
  const campus = { kind: 'campus', message: '運動週', starts_at: taipeiMinute(now + day), ends_at: taipeiMinute(now + 3 * day) };
  assert.equal((await request(path, student, future)).status, 403);
  assert.equal((await request(path, staff, { ...future, ends_at: future.starts_at })).status, 400);
  assert.equal((await request(path, staff, future)).status, 303);
  assert.equal((await request(path, staff, campus)).status, 303);
  assert.equal(publicBulletins(now - 8 * day).length, 0);
  assert.equal(publicBulletins(now).length, 1);
  assert.equal(publicBulletins(now)[0].kind, 'closure');
  assert.match(publicBulletins(now)[0].text, /羽球場可能暫停開放/);
  const singlePage = await (await request('/')).text();
  assert.match(singlePage, /id="dashboard-bulletins" data-kind="closure"/);
  assert.match(singlePage, /id="bulletin-level"[^>]*>緊急休館</);
  assert.match(singlePage, /id="bulletin-controls"[^>]*hidden/);
  const [latest, older] = publicBulletins(now + 1.5 * day);
  assert.ok(latest.id > older.id);
  assert.equal(latest.kind, 'campus');
  assert.equal(latest.text, '運動週');
  assert.equal(older.kind, 'closure');
  assert.match(older.text, /羽球場可能暫停開放/);
  assert.equal(publicBulletins(now + 4 * day).length, 0);
  const id = publicBulletins(now)[0].id;
  assert.equal((await request(path, staff, { ...future, id, message: '更新施工說明' })).status, 303);
  const activeCampus = { kind: 'campus', message: '一般資訊測試', starts_at: taipeiMinute(now - 60000), ends_at: taipeiMinute(now + day) };
  assert.equal((await request(path, staff, activeCampus)).status, 303);
  const multiPage = await (await request('/')).text();
  assert.match(multiPage, /id="dashboard-bulletins" data-kind="campus"/);
  assert.match(multiPage, /id="bulletin-level"[^>]*>一般資訊</);
  assert.match(multiPage, /id="bulletin-position"[^>]*>1 \/ 2</);
  assert.doesNotMatch(multiPage, /id="bulletin-controls"[^>]*hidden/);
  const campusId = publicBulletins(now).find(item => item.kind === 'campus').id;
  assert.equal((await request(`${path}/${campusId}/withdraw`, staff, {})).status, 303);
  assert.match(await (await request('/')).text(), /更新施工說明/);
  assert.equal((await request(`${path}/${id}/withdraw`, staff, {})).status, 303);
  assert.equal(publicBulletins(now).length, 0);
});
