const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { getVisit } = require('../src/visits');

let server;
let base;
let staff01;
let student01;

const form = (fields, cookie) => ({
  method: 'POST',
  redirect: 'manual',
  headers: {
    'Content-Type': 'application/x-www-form-urlencoded',
    ...(cookie ? { Cookie: cookie } : {}),
  },
  body: new URLSearchParams(fields),
});

async function login(username, password) {
  const response = await fetch(base + '/login', form({ username, password }));
  assert.equal(response.status, 303);
  return response.headers.getSetCookie().find(v => v.startsWith('sid=')).split(';')[0];
}

before(async () => {
  server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  base = 'http://127.0.0.1:' + server.address().port;
  staff01 = await login('staff01', 'staff-demo');
  student01 = await login('student01', 'student-demo');
});

after(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  db.close();
});

beforeEach(() => {
  db.prepare('DELETE FROM visits').run();
  db.prepare("UPDATE venues SET current_count = 0, availability = '開放中', temporary_capacity = NULL").run();
});

test('FP-67: /staff moves Check-in and Check-out to the side drawer /staff/check page', async () => {
  // Authorization on /staff/check
  assert.equal((await fetch(base + '/staff/check', { redirect: 'manual' })).status, 302);
  assert.equal((await fetch(base + '/staff/check', { redirect: 'manual', headers: { Cookie: student01 } })).status, 403);

  // /staff embeds drawer link to /staff/check and no longer embeds the check-in form
  const deskHtml = await fetch(base + '/staff', { headers: { Cookie: staff01 } }).then(r => r.text());
  assert.match(deskHtml, /<a href="\/staff\/check"[^>]*>[\s\S]*進出場登記（Check-in \/ out）/);
  assert.doesNotMatch(deskHtml, /action="\/staff\/check-in"/);
  assert.doesNotMatch(deskHtml, /id="open-visits-list"/);

  // /staff/check renders both Check-in and Check-out forms and highlights current page in drawer
  const checkHtml = await fetch(base + '/staff/check', { headers: { Cookie: staff01 } }).then(r => r.text());
  assert.match(checkHtml, /<a href="\/staff\/check" aria-current="page"/);
  assert.match(checkHtml, /action="\/staff\/check-in"/);
  assert.match(checkHtml, /name="return_to" value="check"/);

  // Submitting Check-in with return_to=check redirects back to /staff/check
  const badIn = await fetch(base + '/staff/check-in', form({ return_to: 'check', username: '', venue_id: '1' }, staff01));
  assert.equal(badIn.status, 400);
  assert.match(await badIn.text(), /請選擇學生和場地/);

  const inRes = await fetch(base + '/staff/check-in', form({ return_to: 'check', username: 'student01', venue_id: '1' }, staff01));
  assert.equal(inRes.status, 303);
  const inLocation = inRes.headers.get('location');
  assert.match(inLocation, /^\/staff\/check\?checked_in=\d+$/);

  const afterInHtml = await fetch(base + inLocation, { headers: { Cookie: staff01 } }).then(r => r.text());
  assert.match(afterInHtml, /已為 示範學生 01（student01）check-in 到重訓室/);
  assert.match(afterInHtml, /action="\/staff\/check-out"/);

  const visitId = Number(inLocation.split('=')[1]);
  const outRes = await fetch(base + '/staff/check-out', form({ return_to: 'check', visit_id: String(visitId) }, staff01));
  assert.equal(outRes.status, 303);
  const outLocation = outRes.headers.get('location');
  assert.equal(outLocation, `/staff/check?checked_out=${visitId}`);
  assert.ok(getVisit(visitId).checked_out_at);

  const afterOutHtml = await fetch(base + outLocation, { headers: { Cookie: staff01 } }).then(r => r.text());
  assert.match(afterOutHtml, /check-out 離開重訓室/);
});
