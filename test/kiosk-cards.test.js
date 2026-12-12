const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { DEMO_KIOSKS, KIOSK_PASSWORD, STUDENT_PASSWORD, STAFF_PASSWORD } = require('../src/users');
const { setAvailability, setTemporaryCapacity } = require('../src/venues');

let server;
let base;
let kioskCookie;
let student1Cookie;
let student2Cookie;
let staffCookie;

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
  return {
    location: response.headers.get('location'),
    cookie: response.headers.getSetCookie().find(c => c.startsWith('sid=')).split(';')[0],
  };
}

before(async () => {
  server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  base = 'http://127.0.0.1:' + server.address().port;

  const kioskLogin = await login(DEMO_KIOSKS[0].username, KIOSK_PASSWORD);
  assert.equal(kioskLogin.location, '/kiosk');
  kioskCookie = kioskLogin.cookie;

  student1Cookie = (await login('student01', STUDENT_PASSWORD)).cookie;
  student2Cookie = (await login('student02', STUDENT_PASSWORD)).cookie;
  staffCookie = (await login('staff01', STAFF_PASSWORD)).cookie;
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  db.close();
});

beforeEach(() => {
  db.prepare('DELETE FROM visits').run();
  db.prepare('DELETE FROM student_cards').run();
  for (const id of [1, 2, 3, 4]) {
    setAvailability(id, '開放中');
    setTemporaryCapacity(id, null);
  }
  db.prepare('UPDATE venues SET current_count = 0').run();
});

test('FP-97: kiosk role isolation and student card binding permissions work cleanly', async () => {
  // Guest redirects to login
  assert.equal((await request('/kiosk')).status, 302);
  assert.equal((await request('/card')).status, 302);

  // Kiosk can open /kiosk, but cannot access /staff or /card
  const kioskRes = await request('/kiosk', kioskCookie);
  assert.equal(kioskRes.status, 200);
  const kioskHtml = await kioskRes.text();
  assert.match(kioskHtml, /學生自助登記站/);
  assert.match(kioskHtml, /刷卡模式/);
  assert.match(kioskHtml, /輸入帳號模式/);
  assert.match(kioskHtml, /現場綁定卡片/);
  assert.equal((await request('/staff', kioskCookie)).status, 403);
  assert.equal((await request('/staff/check-in', kioskCookie, { username: 'student01', venue_id: 1 })).status, 403);
  assert.equal((await request('/card', kioskCookie)).status, 403);

  // Student and staff cannot access /kiosk; staff cannot access student /card
  assert.equal((await request('/kiosk', student1Cookie)).status, 403);
  assert.equal((await request('/kiosk', staffCookie)).status, 403);
  assert.equal((await request('/card', staffCookie)).status, 403);
  assert.equal((await request('/card', student1Cookie)).status, 200);
});

test('FP-97: students can bind, reject duplicates, replace, and unbind their cards on /card', async () => {
  // Invalid card UID
  assert.equal((await request('/card/bind', student1Cookie, { card_uid: '!!' })).status, 400);

  // Student01 binds normalized UID (strips colons/spaces and uppercases)
  const bind1 = await request('/card/bind', student1Cookie, { card_uid: 'ab:cd-1234' });
  assert.equal(bind1.status, 303);
  assert.equal(bind1.headers.get('location'), '/card?status=bound');

  const cardPage = await (await request('/card', student1Cookie)).text();
  assert.match(cardPage, /ABCD1234/);

  // Student02 cannot steal ABCD1234 while bound to Student01
  const conflict = await request('/card/bind', student2Cookie, { card_uid: 'ABCD1234' });
  assert.equal(conflict.status, 409);
  assert.match(await conflict.text(), /已綁定其他學生帳號/);

  // Student01 replaces their own card, releasing ABCD1234
  assert.equal((await request('/card/bind', student1Cookie, { card_uid: 'NEWCARD99' })).status, 303);
  assert.equal((await request('/card/bind', student2Cookie, { card_uid: 'ABCD1234' })).status, 303);

  // Student01 unbinds
  assert.equal((await request('/card/unbind', student1Cookie, {})).status, 303);
  const afterUnbind = await (await request('/card', student1Cookie)).text();
  assert.match(afterUnbind, /尚未綁定學生證卡片/);
});

test('FP-97: kiosk supports card mode, account mode, and verified on-site card binding with auto check-in/out', async () => {
  // On-site bind rejects wrong password
  assert.equal((await request('/kiosk/bind', kioskCookie, {
    venue_id: 2,
    username: 'student01',
    password: 'wrong-password',
    card_uid: 'UID0001',
  })).status, 401);

  // On-site bind succeeds with valid student password
  const bindRes = await request('/kiosk/bind', kioskCookie, {
    venue_id: 2,
    username: 'student01',
    password: STUDENT_PASSWORD,
    card_uid: 'UID0001',
  });
  assert.equal(bindRes.status, 303);

  // Unknown card returns 404
  assert.equal((await request('/kiosk/card', kioskCookie, { venue_id: 2, card_uid: 'UNKNOWN999' })).status, 404);

  // Card mode: tap once -> check-in to venue 2
  const inCardRes = await request('/kiosk/card', kioskCookie, { venue_id: 2, card_uid: 'uid0001' });
  assert.equal(inCardRes.status, 303);
  assert.match(inCardRes.headers.get('location'), /venue_id=2&mode=card&action=in/);
  assert.equal(db.prepare('SELECT current_count FROM venues WHERE venue_id = 2').get().current_count, 1);

  // Cannot check in to another venue while still inside venue 2
  const crossVenue = await request('/kiosk/card', kioskCookie, { venue_id: 1, card_uid: 'UID0001' });
  assert.equal(crossVenue.status, 409);
  assert.match(await crossVenue.text(), /目前已在羽球場/);

  // Tap again at venue 2 -> automatic check-out
  const outCardRes = await request('/kiosk/card', kioskCookie, { venue_id: 2, card_uid: 'UID0001' });
  assert.equal(outCardRes.status, 303);
  assert.match(outCardRes.headers.get('location'), /venue_id=2&mode=card&action=out/);
  assert.equal(db.prepare('SELECT current_count FROM venues WHERE venue_id = 2').get().current_count, 0);

  // Account mode: identifier check-in and automatic check-out at venue 3
  const inAcctRes = await request('/kiosk/account', kioskCookie, { venue_id: 3, identifier: 'student02' });
  assert.equal(inAcctRes.status, 303);
  assert.match(inAcctRes.headers.get('location'), /venue_id=3&mode=account&action=in/);
  assert.equal(db.prepare('SELECT current_count FROM venues WHERE venue_id = 3').get().current_count, 1);

  const outAcctRes = await request('/kiosk/account', kioskCookie, { venue_id: 3, identifier: 'student02' });
  assert.equal(outAcctRes.status, 303);
  assert.match(outAcctRes.headers.get('location'), /venue_id=3&mode=account&action=out/);
  assert.equal(db.prepare('SELECT current_count FROM venues WHERE venue_id = 3').get().current_count, 0);

  // Enforces closed / full venue rules on kiosk too
  setAvailability(3, '維護中');
  assert.equal((await request('/kiosk/account', kioskCookie, { venue_id: 3, identifier: 'student02' })).status, 409);
});
