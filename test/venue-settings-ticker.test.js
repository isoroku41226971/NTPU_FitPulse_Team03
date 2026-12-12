const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { publicBulletins } = require('../src/bulletins');
const { taipeiMinute } = require('../src/taipei-time');

let server;
let base;
let staff;

function request(path, cookie, body) {
  return fetch(base + path, {
    redirect: 'manual',
    headers: cookie ? { Cookie: cookie } : {},
    ...(body ? { method: 'POST', body: new URLSearchParams(body) } : {}),
  });
}

async function readEventData(url) {
  const controller = new AbortController();
  const response = await fetch(url, { signal: controller.signal });
  const reader = response.body.getReader();
  let text = '';
  while (!text.includes('\n\n')) text += new TextDecoder().decode((await reader.read()).value);
  controller.abort();
  return JSON.parse(text.split('data: ')[1]);
}

before(async () => {
  server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  base = 'http://127.0.0.1:' + server.address().port;
  const login = await request('/login', null, { username: 'staff01', password: 'staff-demo' });
  assert.equal(login.status, 303);
  staff = login.headers.getSetCookie()[0].split(';')[0];
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  db.close();
});

test('temporary capacity changes appear in homepage marquee and SSE bulletins, and disappear when cleared', async () => {
  assert.equal((await request('/staff/venues/1/capacity', staff, { temporary_capacity: 10 })).status, 303);

  const list = publicBulletins();
  assert.equal(list.length, 1);
  assert.equal(list[0].kind, 'capacity');
  assert.equal(list[0].endsAt, null);
  assert.equal(list[0].text, '重訓室臨時容量調整為 10 人（原容量 30 人）');

  const html = await (await request('/')).text();
  assert.match(html, /id="dashboard-bulletins" data-kind="capacity"/);
  assert.match(html, /id="bulletin-level"[^>]*>容量調整</);
  assert.match(html, /重訓室臨時容量調整為 10 人（原容量 30 人）/);

  const sse = await readEventData(base + '/events');
  assert.equal(sse.bulletins.length, 1);
  assert.equal(sse.bulletins[0].kind, 'capacity');
  assert.equal(sse.bulletins[0].text, '重訓室臨時容量調整為 10 人（原容量 30 人）');

  assert.equal((await request('/staff/venues/1/capacity', staff, { temporary_capacity: '' })).status, 303);
  assert.equal(publicBulletins().length, 0);
  const clearedHtml = await (await request('/')).text();
  assert.doesNotMatch(clearedHtml, /重訓室臨時容量調整為/);
});

test('venue announcements appear in homepage marquee and SSE bulletins, update in place, and disappear on expiry or removal', async () => {
  const path = '/staff/venues/2/announcement';
  const expires = taipeiMinute(Date.now() + 24 * 60 * 60 * 1000);
  assert.equal((await request(path, staff, { message: '羽球場空調保養中', expires_at: expires })).status, 303);

  const list = publicBulletins();
  assert.equal(list.length, 1);
  assert.equal(list[0].kind, 'venue');
  assert.match(list[0].text, /^羽球場公告：羽球場空調保養中（至 \d{4}-\d{2}-\d{2} \d{2}:\d{2}）$/);

  const html = await (await request('/')).text();
  assert.match(html, /id="dashboard-bulletins" data-kind="venue"/);
  assert.match(html, /id="bulletin-level"[^>]*>場地公告</);
  assert.match(html, /羽球場公告：羽球場空調保養中/);

  const sse = await readEventData(base + '/events');
  assert.equal(sse.bulletins[0].kind, 'venue');
  assert.match(sse.bulletins[0].text, /羽球場公告：羽球場空調保養中/);

  assert.equal((await request(path, staff, { message: '已恢復冷氣供應', expires_at: expires })).status, 303);
  assert.match(publicBulletins()[0].text, /羽球場公告：已恢復冷氣供應/);

  db.prepare('UPDATE venue_announcements SET expires_at = ? WHERE venue_id = 2').run(Date.now() - 1000);
  assert.equal(publicBulletins().length, 0);

  assert.equal((await request(path, staff, { action: 'remove' })).status, 303);
  assert.equal(publicBulletins().length, 0);
});
