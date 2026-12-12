const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { averageHeadcounts } = require('../src/peak-hours');
const { seedPeakHours } = require('../scripts/seed-peak-hours');

test('staff chart handles empty data, shows seeded venues and stays isolated from live visits', async () => {
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    async function login(username, password) {
      const response = await fetch(base + '/login', {
        method: 'POST', redirect: 'manual', body: new URLSearchParams({ username, password }),
      });
      assert.equal(response.status, 303);
      return response.headers.getSetCookie()[0].split(';')[0];
    }

    const path = base + '/staff/peak-hours';
    const staff = await login('staff01', 'staff-demo');
    const student = await login('student01', 'student-demo');
    assert.equal((await fetch(path, { redirect: 'manual' })).status, 302);
    assert.equal((await fetch(path, { headers: { Cookie: student } })).status, 403);
    const empty = await fetch(path, { headers: { Cookie: staff } });
    assert.equal(empty.status, 200);
    assert.match(await empty.text(), /目前沒有這個場地的人潮歷史資料/);

    const now = Date.parse('2026-12-13T16:30:00Z'); // Monday in Taipei
    const total = seedPeakHours(now);
    assert.ok(total > 0);
    assert.equal(seedPeakHours(now), total);
    const range = db.prepare(`
      SELECT COUNT(*) AS total, COUNT(DISTINCT date(entered_at)) AS days,
             MIN(date(entered_at)) AS first_day, MAX(date(entered_at)) AS last_day
      FROM peak_hour_demo_visits
    `).get();
    assert.deepEqual(range, { total, days: 28, first_day: '2026-11-16', last_day: '2026-12-13' });
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM visits').get().total, 0);
    assert.equal(db.prepare('SELECT SUM(current_count) AS total FROM venues').get().total, 0);

    const result = await fetch(path + '?venue=2', { headers: { Cookie: staff } });
    assert.equal(result.status, 200);
    const html = await result.text();
    assert.match(html, /Demo data · 虛構示範資料/);
    assert.match(html, /羽球場 · 每小時平均同時在場人數/);
    assert.match(html, /datetime="2026-11-16"/);
    assert.match(html, /datetime="2026-12-13"/);
    assert.match(html, /0＝平均 0 人 · —＝沒有紀錄/);
    const top = html.match(/<ol class="peak-hours-top">([\s\S]*?)<\/ol>/)?.[1] ?? '';
    assert.equal((top.match(/<li>/g) ?? []).length, 3);
    assert.match(top, /^\s*<li>週四 19:00–20:00/);
    assert.equal(averageHeadcounts(2).length, 7 * 24);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('hourly averages include partial visits and zero hours on matching weekdays', () => {
  db.exec('DELETE FROM peak_hour_demo_visits');
  const insert = db.prepare('INSERT INTO peak_hour_demo_visits VALUES (?, ?, ?)');
  insert.run(1, '2026-11-16 17:30:00', '2026-11-16 18:30:00');
  insert.run(1, '2026-11-23 18:00:00', '2026-11-23 19:00:00');
  const monday = averageHeadcounts(1).filter(cell => cell.weekday === 0);
  assert.equal(monday.find(cell => cell.hour === '17:00').average, 0.25);
  assert.equal(monday.find(cell => cell.hour === '18:00').average, 0.75);
  assert.equal(monday.find(cell => cell.hour === '19:00').average, 0);
});
