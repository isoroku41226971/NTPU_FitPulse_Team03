const test = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { listVenues } = require('../src/venues');
const { checkIn, listOpenVisits } = require('../src/visits');

test('only staff can change availability; closing preserves visits and blocks new entries', async () => {
  const server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const post = (path, fields, cookie = '') => fetch(base + path, {
    method: 'POST', redirect: 'manual', body: new URLSearchParams(fields), headers: { cookie }
  });
  async function login(username, password) {
    const response = await post('/login', { username, password });
    return response.headers.getSetCookie()[0].split(';')[0];
  }
  try {
    const change = (availability, cookie) => post('/staff/venues/1/availability', { availability }, cookie);
    assert.equal((await change('維護中')).status, 302);
    assert.equal((await change('維護中', await login('student01', 'student-demo'))).status, 403);
    const staff = await login('staff01', 'staff-demo');
    assert.ok(checkIn('student01', 1).visit);
    for (const status of ['課程使用中', '維護中']) {
      assert.equal((await change(status, staff)).status, 303);
      const rejected = await post('/staff/check-in', {username:'student02', venue_id:'1'}, staff);
      assert.equal(rejected.status, 409);
      assert.ok((await rejected.text()).includes(status + '，暫停入場'));
      assert.ok((await (await fetch(base)).text()).includes(status));
      assert.equal(listVenues()[0].current_count, 1);
      assert.equal(listOpenVisits().length, 1);
    }
    assert.equal((await change('invalid', staff)).status, 400);
    assert.equal((await change('開放中', staff)).status, 303);
    assert.ok(checkIn('student02', 1).visit);
    db.prepare('UPDATE venues SET current_count = capacity WHERE venue_id = 1').run();
    assert.equal(listVenues()[0].admission, '開放中 · 已滿');
  } finally {
    await new Promise(resolve => server.close(resolve));
    db.close();
  }
});
