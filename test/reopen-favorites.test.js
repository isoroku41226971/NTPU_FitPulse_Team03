const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { listVenues, setAvailability } = require('../src/venues');
const { taipeiMinute } = require('../src/taipei-time');

let server;
let base;

before(async () => {
  server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  base = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  db.close();
});

const hour = 60 * 60 * 1000;
const staffId = () => db.prepare("SELECT user_id FROM users WHERE username = 'staff01'").get().user_id;
const addClosure = (venueId, startsAt, endsAt) => db.prepare(`
  INSERT INTO dashboard_bulletins (kind, venue_id, message, starts_at, ends_at, published_by)
  VALUES ('closure', ?, '設備維修', ?, ?, ?)
`).run(venueId, startsAt, endsAt, staffId()).lastInsertRowid;

test('S23: paused venue with a covering closure schedule shows the expected reopening time', async () => {
  // Fixed instant: 2026-12-12 10:00 Taipei.
  const now = Date.parse('2026-12-12T10:00:00+08:00');
  const sameDayEnd = Date.parse('2026-12-12T18:20:00+08:00');
  const nextDayEnd = Date.parse('2026-12-13T09:30:00+08:00');
  addClosure(1, now - hour, sameDayEnd);
  addClosure(3, now - hour, nextDayEnd);
  addClosure(4, now + hour, now + 3 * hour); // future schedule, not covering now

  // No pause yet: schedules alone never show a reopening time.
  assert.ok(listVenues(now).every(venue => venue.reopen_label === null));

  for (const id of [1, 3, 4]) setAvailability(id, '維護中');
  setAvailability(2, '課程使用中'); // paused but without a schedule
  const venues = listVenues(now);
  const byId = Object.fromEntries(venues.map(venue => [venue.venue_id, venue]));
  assert.equal(byId[1].reopen_label, '預計 18:20 恢復開放');
  assert.equal(byId[1].reopen_at, sameDayEnd);
  assert.equal(byId[3].reopen_label, '預計 12/13 09:30 恢復開放');
  assert.equal(byId[2].reopen_label, null);
  assert.equal(byId[4].reopen_label, null);

  // After the schedule ends, the time disappears.
  assert.equal(listVenues(sameDayEnd).find(venue => venue.venue_id === 1).reopen_label, null);
  for (const id of [1, 2, 3, 4]) setAvailability(id, '開放中');
});

test('S23: dashboard page and live events carry the reopening time; reopening hides it', async () => {
  const now = Date.now();
  const endsAt = now + 2 * hour;
  const id = addClosure(2, now - hour, endsAt);
  setAvailability(2, '維護中');
  const label = `預計 ${taipeiMinute(endsAt).slice(11)} 恢復開放`;
  const expected = taipeiMinute(endsAt).slice(0, 10) === taipeiMinute(now).slice(0, 10)
    ? label
    : `預計 ${taipeiMinute(endsAt).slice(5, 7)}/${taipeiMinute(endsAt).slice(8, 10)} ${taipeiMinute(endsAt).slice(11)} 恢復開放`;

  const html = await (await fetch(base + '/')).text();
  assert.match(html, new RegExp(`class="venue-reopen" data-reopen-at="${endsAt}" >${expected}<`));

  const controller = new AbortController();
  const response = await fetch(base + '/events', { signal: controller.signal });
  const reader = response.body.getReader();
  let text = '';
  while (!text.includes('\n\n')) text += new TextDecoder().decode((await reader.read()).value);
  controller.abort();
  const payload = JSON.parse(text.split('data: ')[1]);
  const venue = payload.venues.find(item => item.venue_id === 2);
  assert.equal(venue.reopen_label, expected);
  assert.equal(venue.reopen_at, endsAt);

  setAvailability(2, '開放中');
  const reopened = await (await fetch(base + '/')).text();
  assert.match(reopened, /class="venue-reopen" data-reopen-at="" hidden><\/p>/);
  db.prepare('UPDATE dashboard_bulletins SET withdrawn_at = ? WHERE bulletin_id = ?').run(Date.now(), id);
});

test('S23: every venue card has a favourite toggle and keeps its original order for sorting', async () => {
  const html = await (await fetch(base + '/')).text();
  ['重訓室', '羽球場', '桌球室', '排球場'].forEach((name, index) => {
    assert.match(html, new RegExp(`data-venue-id="${index + 1}" data-can-enter="(true|false)" data-order="${index}"`));
    assert.match(html, new RegExp(`class="venue-favorite" type="button" aria-pressed="false" aria-label="收藏${name}"`));
  });
  const script = await (await fetch(base + '/js/dashboard.js')).text();
  assert.match(script, /fitpulse:favorite-venues/);
  assert.match(script, /localStorage/);
});
