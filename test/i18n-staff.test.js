// FP-108 (S28): English / Chinese switch for the staff, student and kiosk pages (FP-109, FP-110).
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { setVenueStatus } = require('../src/venues');
const { translate } = require('../src/i18n');
const { phrases } = require('../src/i18n-phrases');

let server;
let base;
const sessions = {};

const form = (fields, cookie) => ({
  method: 'POST',
  redirect: 'manual',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...(cookie ? { Cookie: cookie } : {}) },
  body: new URLSearchParams(fields).toString(),
});
const get = (path, cookie) => fetch(base + path, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
const page = async (path, cookie) => (await get(path, cookie)).text();
const en = who => sessions[who] + '; lang=en';
const zh = who => sessions[who] + '; lang=zh';

async function login(username, password) {
  const response = await fetch(base + '/login', form({ username, password }));
  return response.headers.getSetCookie().find(value => value.startsWith('sid=')).split(';')[0];
}

before(async () => {
  server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  base = 'http://127.0.0.1:' + server.address().port;
  sessions.staff = await login('staff01', 'staff-demo');
  sessions.student = await login('student01', 'student-demo');
  sessions.kiosk = await login('kiosk01', 'kiosk-demo');
});

after(async () => {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  db.close();
});

beforeEach(() => {
  for (const id of [1, 2, 3, 4]) setVenueStatus(id, { mode: 'open' });
  db.prepare('DELETE FROM visits').run();
  db.prepare('DELETE FROM venue_setting_logs').run();
  db.prepare('UPDATE venues SET current_count = 0, reopened_notice_until = NULL').run();
});

test('FP-108: the front-desk home follows the switch and still defaults to Chinese', async () => {
  const chinese = await page('/staff', sessions.staff);
  assert.match(chinese, /<html lang="zh-Hant">/);
  assert.match(chinese, /<h1>櫃台專區<\/h1>/);
  assert.match(chinese, /<h3>重訓室<\/h3>/);
  assert.match(chinese, /href="\/staff\?lang=en"[^>]*>English<\/a>/);

  const english = await page('/staff', en('staff'));
  assert.match(english, /<html lang="en">/);
  assert.match(english, /<title>Front desk · NTPU FitPulse<\/title>/);
  assert.match(english, /<h1>Front desk<\/h1>/);
  assert.match(english, /<h2 id="venue-status">Change venue status<\/h2>/);
  assert.match(english, /<h3>Weight Room<\/h3>/);
  assert.match(english, /Front-desk menu/);
  assert.match(english, /Venue setting changes/);
  // Form values the server reads stay Chinese.
  assert.match(english, /<option value="維護中"[^>]*>Closed for maintenance<\/option>/);
  assert.match(english, /<option value="課程使用中"[^>]*>Closed \(classes or events\)<\/option>/);
  assert.doesNotMatch(english, /櫃台專區|變更場地狀態|場地設定變更紀錄/);
});

test('FP-108: check-in and check-out messages and errors follow the switch', async () => {
  const checkIn = await fetch(base + '/staff/check-in', form({ username: 'student01', venue_id: '1', return_to: 'check' }, en('staff')));
  assert.equal(checkIn.status, 303);
  const after = await page(checkIn.headers.get('location'), en('staff'));
  assert.match(after, /Checked in 示範學生 01 \(student01\) to Weight Room\./);
  assert.match(after, /Inside now \(1\)/);
  assert.match(after, /Inside 0 min/);

  const again = await fetch(base + '/staff/check-in', form({ username: 'student01', venue_id: '2', return_to: 'check' }, en('staff')));
  assert.equal(again.status, 409);
  assert.match(await again.text(), /示範學生 01 is already in Weight Room; check them out before checking in again\./);

  setVenueStatus(3, { mode: 'closed', closedReason: '維護中', reason: '地板維修', until: Date.now() + 3600000 });
  const closed = await fetch(base + '/staff/check-in', form({ username: 'student02', venue_id: '3', return_to: 'check' }, en('staff')));
  assert.equal(closed.status, 409);
  assert.match(await closed.text(), /Table Tennis Room is under maintenance; no entry \(地板維修\)\./);

  const missing = await fetch(base + '/staff/check-in', form({ username: '', venue_id: '', return_to: 'check' }, zh('staff')));
  assert.match(await missing.text(), /請選擇學生和場地/);
});

test('FP-108: venue setting changes are shown in English without changing what is stored', async () => {
  const saved = await fetch(base + '/staff/venues/2/status', form({
    mode: 'reduced', temporary_capacity: '12', temporary_capacity_reason: '兩面球場維修', temporary_capacity_until: '',
  }, en('staff')));
  assert.equal(saved.status, 303);
  const stored = db.prepare('SELECT action, previous_value, new_value FROM venue_setting_logs').get();
  assert.deepEqual(stored, { action: '設定臨時容量', previous_value: '原容量 24 人', new_value: '臨時容量 12 人' });

  const english = await page('/staff/venue-logs', en('staff'));
  assert.match(english, /<h1>Venue setting changes<\/h1>/);
  assert.match(english, /Badminton Courts/);
  assert.match(english, /Set temporary capacity/);
  assert.match(english, /Normal capacity 24/);
  assert.match(english, /Temporary capacity 12/);

  const chinese = await page('/staff/venue-logs', zh('staff'));
  assert.match(chinese, /設定臨時容量/);
  assert.match(chinese, /原容量 24 人/);
});

test('FP-108: the other staff pages have English titles', async () => {
  const titles = {
    '/staff/check': 'Check-in / check-out',
    '/staff/reports': 'Venue issue reports',
    '/staff/bulletins': 'Homepage notices',
    '/staff/daily-usage': 'Daily venue usage',
    '/staff/peak-hours': 'Peak hours',
  };
  for (const [path, title] of Object.entries(titles)) {
    const html = await page(path, en('staff'));
    assert.match(html, new RegExp(`<title>${title} · NTPU FitPulse</title>`), path);
    assert.match(html, /<html lang="en">/, path);
  }
});

test('FP-108: the student report page is in English and still sends the Chinese category', async () => {
  const html = await page('/reports', en('student'));
  assert.match(html, /<title>Report a venue issue · NTPU FitPulse<\/title>/);
  assert.match(html, /<option value="器材故障"[^>]*>Equipment fault<\/option>/);
  // The student menu no longer marks these pages as Chinese-only (FP-111 retest).
  assert.match(html, /<a href="\/reports">Report a venue issue<\/a>/);
  assert.match(html, /<a href="\/card">Link student ID card<\/a>/);
  assert.doesNotMatch(html, /\(Chinese\)/);

  const body = new FormData();
  body.set('venue_id', '1');
  body.set('category', '器材故障');
  body.set('message', 'Treadmill 2 does not start');
  const sent = await fetch(base + '/reports', { method: 'POST', redirect: 'manual', headers: { Cookie: en('student') }, body });
  assert.ok([200, 303].includes(sent.status), String(sent.status));
  const row = db.prepare("SELECT category FROM venue_reports ORDER BY report_id DESC LIMIT 1").get();
  assert.equal(row.category, '器材故障');

  const staffView = await page('/staff/reports', en('staff'));
  assert.match(staffView, /Weight Room · Equipment fault/);
  assert.match(staffView, /Treadmill 2 does not start/);
});

test('FP-108: the card page and the 403 page follow the switch', async () => {
  const card = await page('/card', en('student'));
  assert.match(card, /<h1>Link student ID card<\/h1>/);
  assert.match(card, /No student ID card is linked\./);

  const forbidden = await get('/staff', en('student'));
  assert.equal(forbidden.status, 403);
  assert.match(await forbidden.text(), /This page is for front-desk staff only\./);
});

test('FP-110: the kiosk follows the switch, including check-in and check-out feedback', async () => {
  const chinese = await page('/kiosk', zh('kiosk'));
  assert.match(chinese, /<html lang="zh-Hant">/);
  assert.match(chinese, /href="\/kiosk\?lang=en"[^>]*>English<\/a>/);

  const kiosk = await page('/kiosk', en('kiosk'));
  assert.match(kiosk, /<html lang="en">/);
  assert.match(kiosk, /<title>Student self-service kiosk · NTPU FitPulse<\/title>/);
  assert.match(kiosk, /1\. Choose a section/);
  assert.match(kiosk, /Log in and check in/);
  assert.match(kiosk, /<strong>Weight Room<\/strong>/);
  assert.doesNotMatch(kiosk, /進場登記|離場登記|現場綁定卡片/);

  const checkIn = await fetch(base + '/kiosk/check-in/account', form({ venue_id: '3', identifier: 'student02', password: 'student-demo' }, en('kiosk')));
  assert.equal(checkIn.status, 303);
  const inPage = await page(checkIn.headers.get('location'), en('kiosk'));
  assert.match(inPage, /✓ Checked in/);
  assert.match(inPage, /示範學生 02 \(student02\) entered Table Tennis Room/);
  assert.match(inPage, /Check-in recorded · /);

  const twice = await fetch(base + '/kiosk/check-in/account', form({ venue_id: '1', identifier: 'student02', password: 'student-demo' }, en('kiosk')));
  assert.equal(twice.status, 409);
  assert.match(await twice.text(), /示範學生 02 \(student02\) is already in Table Tennis Room\. Check out before checking in\./);

  const checkOut = await fetch(base + '/kiosk/check-out/account', form({ identifier: 'student02', password: 'student-demo' }, en('kiosk')));
  assert.equal(checkOut.status, 303);
  const outPage = await page(checkOut.headers.get('location'), en('kiosk'));
  assert.match(outPage, /✓ Checked out/);
  assert.match(outPage, /示範學生 02 \(student02\) left Table Tennis Room/);

  const wrong = await fetch(base + '/kiosk/check-in/account', form({ venue_id: '1', identifier: 'student02', password: 'wrong' }, en('kiosk')));
  assert.equal(wrong.status, 401);
  assert.match(await wrong.text(), /Incorrect student account \(or number\) or password\./);

  const script = await (await get('/js/card-reader.js')).text();
  assert.match(script, /const english = document\.documentElement\.lang === 'en'/);
});

test('FP-108: unknown text is shown unchanged and every phrase has English', () => {
  assert.equal(translate('en', '同學自己輸入的說明'), '同學自己輸入的說明');
  assert.equal(translate('zh', '櫃台專區'), '櫃台專區');
  assert.equal(translate('en', '櫃台專區'), 'Front desk');
  assert.equal(translate('en', '{count} 件待處理', { count: 3 }), '3 pending');
  assert.equal(translate('zh', '{count} 件待處理', { count: 3 }), '3 件待處理');
  assert.equal(translate('en', '器材檢查（至 2026-12-14 02:00）'), '器材檢查 (until 2026-12-14 02:00)');
  for (const [key, value] of Object.entries(phrases)) assert.equal(typeof value, 'string', key);
});
