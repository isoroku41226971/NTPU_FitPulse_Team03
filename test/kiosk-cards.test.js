const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { DEMO_KIOSKS, KIOSK_PASSWORD, STUDENT_PASSWORD, STAFF_PASSWORD } = require('../src/users');
const { setAvailability, setTemporaryCapacity } = require('../src/venues');
const { processReaderEvent, stopWatcher } = require('../src/pcsc-bridge');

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
  stopWatcher();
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

  // Only kiosk and staff can trigger check-in / check-out (guests redirect 302, students get 403)
  assert.equal((await request('/kiosk/card', null, { venue_id: 1, card_uid: 'TEST' })).status, 302);
  assert.equal((await request('/kiosk/account', null, { venue_id: 1, identifier: 'student01', password: STUDENT_PASSWORD })).status, 302);
  assert.equal((await request('/kiosk/card', student1Cookie, { venue_id: 1, card_uid: 'TEST' })).status, 403);
  assert.equal((await request('/kiosk/account', student1Cookie, { venue_id: 1, identifier: 'student01', password: STUDENT_PASSWORD })).status, 403);
  assert.equal((await request('/staff/check-in', student1Cookie, { username: 'student01', venue_id: 1 })).status, 403);
  assert.equal((await request('/staff/check-out', student1Cookie, { visit_id: 1 })).status, 403);
});

test('the student drawer contains the two student links and stays out of other roles', async () => {
  const student = await (await request('/', student1Cookie)).text();
  const header = student.match(/<header class="site-header">([\s\S]*?)<\/header>/)[1];
  assert.match(header, /aria-controls="student-drawer" aria-expanded="false"/);
  assert.match(header, /href="\/">首頁/);
  assert.doesNotMatch(header, /href="\/(reports|card)"/);
  const drawer = student.match(/<dialog id="student-drawer"[^>]*>([\s\S]*?)<\/dialog>/)[1];
  assert.match(drawer, /href="\/reports">回報場地問題/);
  assert.match(drawer, /href="\/card">綁定學生證/);
  for (const cookie of [null, staffCookie, kioskCookie]) {
    assert.doesNotMatch(await (await request('/', cookie)).text(), /student-drawer/);
  }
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

  // Account mode requires student password verification before check-in/out at venue 3
  assert.equal((await request('/kiosk/account', kioskCookie, { venue_id: 3, identifier: 'student02', password: '' })).status, 400);
  assert.equal((await request('/kiosk/account', kioskCookie, { venue_id: 3, identifier: 'student02', password: 'wrong' })).status, 401);
  assert.equal((await request('/kiosk/account', kioskCookie, { venue_id: 3, identifier: 'nobody', password: STUDENT_PASSWORD })).status, 401);
  assert.equal(db.prepare('SELECT current_count FROM venues WHERE venue_id = 3').get().current_count, 0);

  const inAcctRes = await request('/kiosk/account', kioskCookie, {
    venue_id: 3,
    identifier: 'student02',
    password: STUDENT_PASSWORD,
  });
  assert.equal(inAcctRes.status, 303);
  assert.match(inAcctRes.headers.get('location'), /venue_id=3&mode=account&action=in/);
  assert.equal(db.prepare('SELECT current_count FROM venues WHERE venue_id = 3').get().current_count, 1);

  const outAcctRes = await request('/kiosk/account', kioskCookie, {
    venue_id: 3,
    identifier: 'student02',
    password: STUDENT_PASSWORD,
  });
  assert.equal(outAcctRes.status, 303);
  assert.match(outAcctRes.headers.get('location'), /venue_id=3&mode=account&action=out/);
  assert.equal(db.prepare('SELECT current_count FROM venues WHERE venue_id = 3').get().current_count, 0);

  if (db.pragma('table_info(users)').some(c => c.name === 'student_number')) {
    assert.equal((await request('/kiosk/account', kioskCookie, {
      venue_id: 3,
      identifier: '00000002',
      password: STUDENT_PASSWORD,
    })).status, 303);
    assert.equal(db.prepare('SELECT current_count FROM venues WHERE venue_id = 3').get().current_count, 1);
    assert.equal((await request('/kiosk/account', kioskCookie, {
      venue_id: 3,
      identifier: '00000002',
      password: STUDENT_PASSWORD,
    })).status, 303);
    assert.equal(db.prepare('SELECT current_count FROM venues WHERE venue_id = 3').get().current_count, 0);
  }

  // Enforces closed / full venue rules on kiosk too
  setAvailability(3, '維護中');
  assert.equal((await request('/kiosk/account', kioskCookie, {
    venue_id: 3,
    identifier: 'student02',
    password: STUDENT_PASSWORD,
  })).status, 409);
});

test('FP-97: PC/SC reader SSE endpoint restricts access and streams card events with initial replay guard', async () => {
  // Guest gets 401; staff and students get 403. The events carry card numbers, so only
  // the kiosk itself may listen.
  assert.equal((await request('/card-reader/events')).status, 401);
  assert.equal((await request('/card-reader/events', staffCookie)).status, 403);
  assert.equal((await request('/card-reader/events', student1Cookie)).status, 403);

  async function openReaderStream(cookie) {
    const controller = new AbortController();
    const res = await fetch(base + '/card-reader/events', {
      signal: controller.signal,
      headers: { Cookie: cookie },
    });
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    return {
      status: res.status,
      contentType: res.headers.get('content-type'),
      async next(ms = 1000) {
        const deadline = Date.now() + ms;
        for (;;) {
          const end = buffer.indexOf('\n\n');
          if (end !== -1) {
            const block = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const data = block.split('\n').filter(line => line.startsWith('data: '));
            if (data.length) return JSON.parse(data.map(line => line.slice(6)).join('\n'));
            continue;
          }
          const left = deadline - Date.now();
          if (left <= 0) throw new Error('no reader SSE message within ' + ms + ' ms');
          const chunk = await Promise.race([
            reader.read(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), left)),
          ]);
          if (chunk.done) throw new Error('stream ended');
          buffer += decoder.decode(chunk.value, { stream: true });
        }
      },
      close() {
        controller.abort();
      },
    };
  }

  const kioskStream = await openReaderStream(kioskCookie);
  try {
    assert.equal(kioskStream.status, 200);
    assert.match(kioskStream.contentType, /^text\/event-stream/);
    const initial = await kioskStream.next();
    assert.equal(initial.initial, true);

    processReaderEvent({ event: 'card_mute', reader: 'CASTLES EZ100PU 0' });
    const muteMsg = await kioskStream.next();
    assert.equal(muteMsg.event, 'card_mute');
    assert.equal(muteMsg.initial, false);

    processReaderEvent({
      event: 'card_inserted',
      reader: 'CASTLES EZ100PU 0',
      cardType: 'NHI',
      cardUid: 'NHI123456ABCDEF',
    });
    const insertedMsg = await kioskStream.next();
    assert.equal(insertedMsg.event, 'card_inserted');
    assert.equal(insertedMsg.cardUid, 'NHI123456ABCDEF');
    assert.equal(insertedMsg.initial, false);

    // Newly opened stream after redirect gets initial: true so it does not auto-submit again
    const secondStream = await openReaderStream(kioskCookie);
    try {
      const replay = await secondStream.next();
      assert.equal(replay.event, 'card_inserted');
      assert.equal(replay.cardUid, 'NHI123456ABCDEF');
      assert.equal(replay.initial, true);
    } finally {
      secondStream.close();
    }
  } finally {
    kioskStream.close();
  }

  // Simulating full page reload (0 clients for ~50ms): grace period preserves card_inserted with initial: true
  await new Promise(resolve => setTimeout(resolve, 50));
  const reloadedStream = await openReaderStream(kioskCookie);
  try {
    const preserved = await reloadedStream.next();
    assert.equal(preserved.event, 'card_inserted');
    assert.equal(preserved.cardUid, 'NHI123456ABCDEF');
    assert.equal(preserved.initial, true);

    processReaderEvent({ event: 'card_removed', reader: 'CASTLES EZ100PU 0' });
    const removedMsg = await reloadedStream.next();
    assert.equal(removedMsg.event, 'card_removed');
    assert.equal(removedMsg.initial, false);
  } finally {
    reloadedStream.close();
  }
});

test('FP-97: kiosk separates Check-in and Check-out zones cleanly', async () => {
  // Dedicated routes reject guests (302) and students (403)
  for (const route of [
    '/kiosk/check-in/card',
    '/kiosk/check-in/account',
    '/kiosk/check-out/card',
    '/kiosk/check-out/account',
  ]) {
    assert.equal((await request(route, null, { venue_id: 1, card_uid: 'X', identifier: 'student01', password: STUDENT_PASSWORD })).status, 302);
    assert.equal((await request(route, student1Cookie, { venue_id: 1, card_uid: 'X', identifier: 'student01', password: STUDENT_PASSWORD })).status, 403);
  }

  // Check-in, Check-out, and Bind zone switcher appears at top, and venue selector lives only inside Check-in
  const pageHtml = await (await request('/kiosk', kioskCookie)).text();
  assert.match(pageHtml, /class="kiosk-zone-switcher"[\s\S]*class="kiosk-venue-section"/);
  assert.match(pageHtml, /id="kiosk-checkin-zone"[\s\S]*class="kiosk-venue-section"[\s\S]*id="kiosk-checkout-zone"/);
  const checkoutSection = pageHtml.match(/<section id="kiosk-checkout-zone"[\s\S]*?<\/section>/)[0];
  const bindSection = pageHtml.match(/<section id="kiosk-bind-zone"[\s\S]*?<\/section>/)[0];
  assert.doesNotMatch(checkoutSection, /kiosk-venue-section/);
  assert.doesNotMatch(checkoutSection, /name="venue_id"/);
  assert.doesNotMatch(bindSection, /kiosk-venue-section/);

  assert.match(pageHtml, /id="kiosk-checkin-zone"/);
  assert.match(pageHtml, /Check-in 進場區/);
  assert.match(pageHtml, /action="\/kiosk\/check-in\/card"/);
  assert.match(pageHtml, /action="\/kiosk\/check-in\/account"/);
  assert.match(pageHtml, /id="kiosk-checkout-zone"/);
  assert.match(pageHtml, /Check-out 離場區/);
  assert.match(pageHtml, /action="\/kiosk\/check-out\/card"/);
  assert.match(pageHtml, /action="\/kiosk\/check-out\/account"/);

  assert.match(pageHtml, /<section id="kiosk-checkin-zone"[^>]+aria-labelledby="kiosk-checkin-heading"\s*>/);
  assert.match(pageHtml, /<section id="kiosk-checkout-zone"[^>]+hidden\s*>/);
  assert.match(pageHtml, /<section id="kiosk-bind-zone"[^>]+hidden\s*>/);

  const checkoutHtml = await (await request('/kiosk?zone=checkout', kioskCookie)).text();
  assert.match(checkoutHtml, /<section id="kiosk-checkin-zone"[^>]+hidden\s*>/);
  assert.match(checkoutHtml, /<section id="kiosk-checkout-zone"[^>]+aria-labelledby="kiosk-checkout-heading"\s*>/);
  assert.match(checkoutHtml, /<section id="kiosk-bind-zone"[^>]+hidden\s*>/);

  const bindHtml = await (await request('/kiosk?zone=bind', kioskCookie)).text();
  assert.match(bindHtml, /<section id="kiosk-checkin-zone"[^>]+hidden\s*>/);
  assert.match(bindHtml, /<section id="kiosk-checkout-zone"[^>]+hidden\s*>/);
  assert.match(bindHtml, /<section id="kiosk-bind-zone"[^>]+aria-labelledby="kiosk-bind-heading"\s*>/);

  // Bind card for student01
  assert.equal((await request('/card/bind', student1Cookie, { card_uid: 'ZONE0001' })).status, 303);

  // Check-out fails if student is not inside any venue
  const emptyOutCard = await request('/kiosk/check-out/card', kioskCookie, { card_uid: 'ZONE0001' });
  assert.equal(emptyOutCard.status, 409);
  const emptyOutHtml = await emptyOutCard.text();
  assert.match(emptyOutHtml, /data-feedback-kind="error"/);
  assert.match(emptyOutHtml, /登記失敗/);
  assert.match(emptyOutHtml, /目前不在任何場地內/);

  // Check-in card checks student01 into venue 1, rejects repeat at venue 1 and rejects entering a 2nd venue
  const inCard = await request('/kiosk/check-in/card', kioskCookie, { venue_id: 1, card_uid: 'ZONE0001' });
  assert.equal(inCard.status, 303);
  const inCardLocation = inCard.headers.get('location');
  assert.match(inCardLocation, /zone=checkin&checkin_mode=card&action=in/);
  assert.equal(db.prepare('SELECT current_count FROM venues WHERE venue_id = 1').get().current_count, 1);
  const inCardFollow = await (await request(inCardLocation, kioskCookie)).text();
  assert.match(inCardFollow, /data-feedback-kind="in"/);
  assert.match(inCardFollow, /進場成功 · Check-in/);
  assert.match(inCardFollow, /已進入 重訓室/);

  const dupInCard = await request('/kiosk/check-in/card', kioskCookie, { venue_id: 1, card_uid: 'ZONE0001' });
  assert.equal(dupInCard.status, 409);
  assert.match(await dupInCard.text(), /Check-out 離場區/);
  assert.equal(db.prepare('SELECT current_count FROM venues WHERE venue_id = 1').get().current_count, 1);

  const secondVenueIn = await request('/kiosk/check-in/card', kioskCookie, { venue_id: 2, card_uid: 'ZONE0001' });
  assert.equal(secondVenueIn.status, 409);
  assert.match(await secondVenueIn.text(), /目前已在重訓室/);

  // Check-out card succeeds WITHOUT venue_id (even if a different venue_id were sent), auto-detecting 重訓室
  const outCard = await request('/kiosk/check-out/card', kioskCookie, { card_uid: 'ZONE0001' });
  assert.equal(outCard.status, 303);
  const outCardLocation = outCard.headers.get('location');
  assert.match(outCardLocation, /^\/kiosk\?zone=checkout&checkout_mode=card&action=out&visit_id=/);
  assert.equal(db.prepare('SELECT current_count FROM venues WHERE venue_id = 1').get().current_count, 0);
  const outCardFollow = await (await request(outCardLocation, kioskCookie)).text();
  assert.match(outCardFollow, /data-feedback-kind="out"/);
  assert.match(outCardFollow, /離場成功 · Check-out/);
  assert.match(outCardFollow, /已離開 重訓室/);

  // Check-in / Check-out account mode requires student password verification and checks out without venue_id
  assert.equal((await request('/kiosk/check-in/account', kioskCookie, { venue_id: 2, identifier: 'student02', password: 'wrong' })).status, 401);
  const inAcct = await request('/kiosk/check-in/account', kioskCookie, { venue_id: 2, identifier: 'student02', password: STUDENT_PASSWORD });
  assert.equal(inAcct.status, 303);
  assert.match(inAcct.headers.get('location'), /zone=checkin&checkin_mode=account&action=in/);
  assert.equal(db.prepare('SELECT current_count FROM venues WHERE venue_id = 2').get().current_count, 1);

  assert.equal((await request('/kiosk/check-out/account', kioskCookie, { identifier: 'student02', password: '' })).status, 400);
  assert.equal((await request('/kiosk/check-out/account', kioskCookie, { identifier: 'student02', password: 'wrong' })).status, 401);
  const outAcct = await request('/kiosk/check-out/account', kioskCookie, { identifier: 'student02', password: STUDENT_PASSWORD });
  assert.equal(outAcct.status, 303);
  const outAcctLocation = outAcct.headers.get('location');
  assert.match(outAcctLocation, /^\/kiosk\?zone=checkout&checkout_mode=account&action=out&visit_id=/);
  assert.equal(db.prepare('SELECT current_count FROM venues WHERE venue_id = 2').get().current_count, 0);
  const outAcctFollow = await (await request(outAcctLocation, kioskCookie)).text();
  assert.match(outAcctFollow, /data-feedback-kind="out"/);
  assert.match(outAcctFollow, /離場成功 · Check-out/);
  assert.match(outAcctFollow, /已離開 羽球場/);
});
