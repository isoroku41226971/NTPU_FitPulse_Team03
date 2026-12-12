const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { listVenueSettingLogs } = require('../src/venue-logs');

let server;
let base;
let staff1;
let staff2;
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
  staff1 = await login('staff01', 'staff-demo');
  staff2 = await login('staff02', 'staff-demo');
  student = await login('student01', 'student-demo');
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  db.close();
});

beforeEach(() => {
  db.prepare('DELETE FROM venue_setting_logs').run();
  db.prepare('DELETE FROM venue_announcements').run();
  db.prepare(`
    UPDATE venues
    SET current_count = 0,
        availability = '開放中',
        temporary_capacity = NULL
  `).run();
});

test('FP-90: /staff/venue-logs enforces staff-only access', async () => {
  assert.equal((await request('/staff/venue-logs')).status, 302);
  assert.equal((await request('/staff/venue-logs', student)).status, 403);
  const res = await request('/staff/venue-logs', staff1);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /場地設定變更紀錄/);
  assert.match(html, /目前尚無符合條件的場地設定變更紀錄/);
});

test('FP-90: availability, temporary capacity, and announcement changes log who, when, and before/after values without duplicate no-ops', async () => {
  // 1. Availability change by staff01 + unchanged availability no-op
  assert.equal((await request('/staff/venues/1/availability', staff1, { availability: '維護中' })).status, 303);
  assert.equal((await request('/staff/venues/1/availability', staff1, { availability: '維護中' })).status, 303);

  // 2. Temporary capacity set by staff01 and restored by staff02
  assert.equal((await request('/staff/venues/2/capacity', staff1, { temporary_capacity: 12 })).status, 303);
  assert.equal((await request('/staff/venues/2/capacity', staff2, { temporary_capacity: '' })).status, 303);

  // 3. Announcement publish, update, remove, plus no-op remove
  const expires1 = new Date(Date.now() + 24 * 3600000 + 8 * 3600000).toISOString().slice(0, 16);
  const expires2 = new Date(Date.now() + 36 * 3600000 + 8 * 3600000).toISOString().slice(0, 16);
  assert.equal((await request('/staff/venues/3/announcement', staff1, {
    message: '桌球室清潔中',
    expires_at: expires1,
  })).status, 303);
  assert.equal((await request('/staff/venues/3/announcement', staff2, {
    message: '桌球室只開放半場',
    expires_at: expires2,
  })).status, 303);
  assert.equal((await request('/staff/venues/3/announcement', staff1, { action: 'remove' })).status, 303);
  assert.equal((await request('/staff/venues/3/announcement', staff1, { action: 'remove' })).status, 303);

  const logs = listVenueSettingLogs({ limit: 20 });
  assert.equal(logs.length, 6);

  const availLog = logs.find(l => l.setting_type === 'availability');
  assert.equal(availLog.venue_name, '重訓室');
  assert.equal(availLog.action, '變更開放狀態');
  assert.equal(availLog.previous_value, '開放中');
  assert.equal(availLog.new_value, '維護中');
  assert.equal(availLog.actor_label, '櫃台人員 01（staff01）');
  assert.match(availLog.changed_at_label, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);

  const capLogs = logs.filter(l => l.setting_type === 'capacity');
  assert.equal(capLogs.length, 2);
  assert.equal(capLogs[0].action, '恢復原容量');
  assert.equal(capLogs[0].previous_value, '臨時容量 12 人');
  assert.equal(capLogs[0].new_value, '恢復原容量 24 人');
  assert.equal(capLogs[0].actor_label, '櫃台人員 02（staff02）');
  assert.equal(capLogs[1].action, '設定臨時容量');
  assert.equal(capLogs[1].previous_value, '原容量 24 人');
  assert.equal(capLogs[1].new_value, '臨時容量 12 人');
  assert.equal(capLogs[1].actor_label, '櫃台人員 01（staff01）');

  const annLogs = logs.filter(l => l.setting_type === 'announcement');
  assert.equal(annLogs.length, 3);
  assert.equal(annLogs[0].action, '撤下場地公告');
  assert.equal(annLogs[0].new_value, '已撤下');
  assert.equal(annLogs[1].action, '更新場地公告');
  assert.match(annLogs[1].previous_value, /桌球室清潔中/);
  assert.match(annLogs[1].new_value, /桌球室只開放半場/);
  assert.equal(annLogs[2].action, '發布場地公告');
  assert.equal(annLogs[2].previous_value, '無');

  // /staff desk shows #recent-venue-logs (latest 5) and link to /staff/venue-logs
  const deskHtml = await (await request('/staff', staff1)).text();
  assert.match(deskHtml, /id="recent-venue-logs"/);
  assert.match(deskHtml, /href="\/staff\/venue-logs"/);
  assert.match(deskHtml, /櫃台人員 02（staff02）/);

  // Filter by venue_id + setting_type
  const filteredRes = await request('/staff/venue-logs?venue_id=2&setting_type=capacity', staff1);
  assert.equal(filteredRes.status, 200);
  const filteredHtml = await filteredRes.text();
  assert.match(filteredHtml, /恢復原容量 24 人/);
  assert.match(filteredHtml, /臨時容量 12 人/);
  assert.doesNotMatch(filteredHtml, /<td>重訓室<\/td>/);
  assert.doesNotMatch(filteredHtml, /桌球室只開放半場/);

  // Invalid filter returns 400
  assert.equal((await request('/staff/venue-logs?venue_id=999', staff1)).status, 400);
  assert.equal((await request('/staff/venue-logs?setting_type=unknown', staff1)).status, 400);
});
