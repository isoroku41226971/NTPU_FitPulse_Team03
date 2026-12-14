// FP-105 (S27): English / Chinese switch for the public pages.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { setVenueStatus } = require('../src/venues');
const { notifyVenuesChanged } = require('../src/live');

let server;
let base;
const streams = [];

before(async () => {
  server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  base = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  for (const controller of streams) controller.abort();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  db.close();
});

beforeEach(() => {
  for (const id of [1, 2, 3, 4]) setVenueStatus(id, { mode: 'open' });
  db.prepare('UPDATE venues SET reopened_notice_until = NULL, current_count = 0').run();
  db.prepare('DELETE FROM waitlist_entries').run();
  db.prepare('DELETE FROM visits').run();
});

const get = (path, cookie) => fetch(base + path, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
const form = (fields, cookie) => ({
  method: 'POST',
  redirect: 'manual',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...(cookie ? { Cookie: cookie } : {}) },
  body: new URLSearchParams(fields).toString(),
});
const langCookie = response => response.headers.getSetCookie().find(value => value.startsWith('lang='))?.split(';')[0];

// First `data:` message of GET /events with the given query string.
async function firstMessage(query = '') {
  const controller = new AbortController();
  streams.push(controller);
  const response = await fetch(base + '/events' + query, { signal: controller.signal });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) throw new Error('stream ended');
    buffer += decoder.decode(value, { stream: true });
    const block = buffer.split('\n\n').find(part => part.startsWith('data: '));
    if (block) {
      controller.abort();
      return JSON.parse(block.slice(6));
    }
  }
}

test('FP-105: Chinese stays the default and the header offers English', async () => {
  const response = await get('/');
  const html = await response.text();
  assert.equal(langCookie(response), undefined);
  assert.match(html, /<html lang="zh-Hant">/);
  assert.match(html, /各場地人數看板/);
  assert.match(html, /<a class="lang-switch" href="\/\?lang=en" lang="en" aria-label="Switch to English">English<\/a>/);
});

test('FP-105: ?lang=en shows the dashboard in English and remembers the choice', async () => {
  setVenueStatus(2, { mode: 'reduced', temporaryCapacity: 12, reason: '兩面球場維修', until: Date.now() + 3600000 });
  const response = await get('/?lang=en');
  const html = await response.text();
  const cookie = langCookie(response);
  assert.equal(cookie, 'lang=en');
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<h1 id="dashboard-title">Venue occupancy<\/h1>/);
  assert.match(html, /Weight Room/);
  assert.match(html, /Badminton Courts/);
  assert.match(html, /Open · Entry open/);
  assert.match(html, /Plenty of space/);
  assert.match(html, /Capacity reduced to 12 \(兩面球場維修\) · back to normal at /);
  assert.match(html, /Badminton Courts capacity temporarily set to 12 \(normally 24\) \(兩面球場維修\), back to normal at /);
  assert.match(html, /Chongyue Gym public hours/);
  assert.match(html, /href="\/\?lang=zh" lang="zh-Hant" aria-label="切換為中文">中文<\/a>/);
  assert.doesNotMatch(html, /各場地人數看板|空間充裕|開放中 · 可入場|崇越館開放時段/);

  // The cookie keeps English on the next visit without ?lang.
  const again = await (await get('/', cookie)).text();
  assert.match(again, /Venue occupancy/);
  // ?lang=zh switches back and updates the cookie.
  const back = await get('/?lang=zh', cookie);
  assert.equal(langCookie(back), 'lang=zh');
  assert.match(await back.text(), /各場地人數看板/);
});

test('FP-105: closed venues and generated bulletins follow the language; staff text stays as typed', async () => {
  setVenueStatus(1, { mode: 'closed', closedReason: '維護中', reason: '器材檢查', until: Date.now() + 3600000 });
  setVenueStatus(3, { mode: 'closed', closedReason: '課程使用中', reason: '體育課', until: Date.now() + 3600000 });
  setVenueStatus(3, { mode: 'open' });
  const html = await (await get('/?lang=en')).text();
  assert.match(html, /Under maintenance · No entry/);
  assert.match(html, /Weight Room is under maintenance, no entry: 器材檢查 \(expected to reopen at /);
  assert.match(html, /Reason: 器材檢查/);
  assert.match(html, /Table Tennis Room has reopened \(capacity 16, notice until /);

  const zh = await (await get('/?lang=zh')).text();
  assert.match(zh, /重訓室維護中，暫停入場：器材檢查（預計 /);
  assert.match(zh, /桌球室已正常開放（可用容量 16 人，公告至 /);
});

test('FP-105: live updates keep the language of the page', async () => {
  const en = await firstMessage('?lang=en');
  const zh = await firstMessage('');
  assert.equal(en.venues[0].name, 'Weight Room');
  assert.equal(en.venues[0].label, 'Plenty of space');
  assert.equal(zh.venues[0].name, '重訓室');
  assert.equal(zh.venues[0].label, '空間充裕');

  // A change pushed to an open English connection arrives in English.
  const controller = new AbortController();
  streams.push(controller);
  const response = await fetch(base + '/events?lang=en', { signal: controller.signal });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const messages = [];
  const read = async () => {
    for (;;) {
      const parts = buffer.split('\n\n');
      buffer = parts.pop();
      for (const part of parts) if (part.startsWith('data: ')) messages.push(JSON.parse(part.slice(6)));
      if (messages.length >= 2) return;
      const { value, done } = await reader.read();
      if (done) return;
      buffer += decoder.decode(value, { stream: true });
    }
  };
  const reading = read();
  await new Promise(resolve => setTimeout(resolve, 100));
  setVenueStatus(4, { mode: 'closed', closedReason: '維護中', reason: '地板維修', until: Date.now() + 3600000 });
  notifyVenuesChanged();
  await reading;
  controller.abort();
  const volleyball = messages[1].venues.find(venue => venue.venue_id === 4);
  assert.equal(volleyball.name, 'Volleyball Court');
  assert.equal(volleyball.admission, 'Under maintenance · No entry');
  assert.match(messages[1].bulletins.map(item => item.text).join('\n'), /Volleyball Court is under maintenance, no entry: 地板維修/);
});

test('FP-105: login page and its errors follow the language; signed-in staff pages stay Chinese', async () => {
  const page = await (await get('/login?lang=en&next=%2Fstaff')).text();
  assert.match(page, /<h1>Log in<\/h1>/);
  assert.match(page, /<label for="username">Username<\/label>/);
  assert.match(page, /href="\/login\?lang=zh&amp;next=%2Fstaff"/);

  const wrong = await fetch(base + '/login', form({ username: 'staff01', password: 'wrong' }, 'lang=en'));
  assert.equal(wrong.status, 401);
  assert.match(await wrong.text(), /Incorrect username or password\./);

  const ok = await fetch(base + '/login', form({ username: 'staff01', password: 'staff-demo' }, 'lang=en'));
  const sid = ok.headers.getSetCookie().find(value => value.startsWith('sid=')).split(';')[0];
  const staff = await (await get('/staff', sid + '; lang=en')).text();
  assert.match(staff, /<html lang="zh-Hant">/);
  assert.match(staff, /櫃台專區/);
  assert.doesNotMatch(staff, /class="lang-switch"/);
});

test('FP-105: a student sees the waitlist controls and messages in English', async () => {
  const ok = await fetch(base + '/login', form({ username: 'student01', password: 'student-demo' }));
  const cookie = ok.headers.getSetCookie().find(value => value.startsWith('sid=')).split(';')[0] + '; lang=en';
  db.prepare('UPDATE venues SET current_count = capacity WHERE venue_id = 4').run();

  const html = await (await get('/', cookie)).text();
  assert.match(html, /Volleyball Court/);
  assert.match(html, /At capacity/);
  assert.match(html, /aria-label="Join the waitlist for Volleyball Court">Join waitlist<\/button>/);
  assert.match(html, /Student menu/);

  const joined = await fetch(base + '/waitlist', form({ venue_id: '4' }, cookie));
  assert.equal(joined.status, 303);
  const after = await (await get(joined.headers.get('location'), cookie)).text();
  assert.match(after, /You joined the Volleyball Court waitlist\./);
  assert.match(after, /You are number <strong class="waitlist-position">1<\/strong> in the queue/);

  const notFull = await fetch(base + '/waitlist', form({ venue_id: '1' }, cookie));
  assert.equal(notFull.status, 409);
  assert.match(await notFull.text(), /Weight Room still has free places\./);

  const mine = await (await get('/waitlist/mine', cookie)).json();
  assert.equal(mine.entries[0].venue_name, 'Volleyball Court');
});

test('FP-105: the 404 page follows the visitor language', async () => {
  const response = await get('/no-such-page', 'lang=en');
  assert.equal(response.status, 404);
  const html = await response.text();
  assert.match(html, /<h1>Page not found<\/h1>/);
  assert.match(html, /<html lang="en">/);
});
