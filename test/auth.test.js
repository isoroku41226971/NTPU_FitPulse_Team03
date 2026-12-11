// FP-15 (T1): demo accounts, login/logout and the staff-only check.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { DEMO_USERS, seedDemoUsers, verifyPassword } = require('../src/users');

let server;
let base;

before(async () => {
  server = await new Promise(resolve => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  base = 'http://127.0.0.1:' + server.address().port;
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  db.close();
});

const STAFF = { username: 'staff01', password: 'staff-demo' };
const STUDENT = { username: 'student01', password: 'student-demo' };

const form = (fields, cookie) => ({
  method: 'POST',
  redirect: 'manual',
  headers: {
    'Content-Type': 'application/x-www-form-urlencoded',
    ...(cookie ? { Cookie: cookie } : {}),
  },
  body: new URLSearchParams(fields),
});

// The "name=value" part of the session cookie set by a response, or undefined.
const sessionCookie = response => {
  const cookie = response.headers.getSetCookie().find(value => value.startsWith('sid='));
  return cookie && cookie.split(';')[0];
};

async function login(account) {
  const response = await fetch(base + '/login', form(account));
  return { response, cookie: sessionCookie(response) };
}

const get = (path, cookie) =>
  fetch(base + path, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });

test('all 8 demo accounts are seeded with hashed passwords', () => {
  const rows = db.prepare('SELECT username, role, password_hash FROM users ORDER BY username').all();
  assert.equal(rows.length, 8);
  assert.equal(rows.filter(r => r.role === 'student').length, 6);
  assert.equal(rows.filter(r => r.role === 'staff').length, 2);
  for (const row of rows) {
    const demo = DEMO_USERS.find(u => u.username === row.username);
    assert.ok(row.password_hash.startsWith('scrypt$'));
    assert.ok(!row.password_hash.includes(demo.password));
    assert.ok(verifyPassword(demo.password, row.password_hash));
  }
});

test('older demo students receive their number without resetting their account', () => {
  db.prepare('UPDATE users SET student_number = NULL WHERE username = ?').run(STUDENT.username);
  const lookup = db.prepare('SELECT user_id, password_hash, student_number FROM users WHERE username = ?');
  const existing = lookup.get(STUDENT.username);
  seedDemoUsers();
  assert.deepEqual(lookup.get(STUDENT.username), { ...existing, student_number: '00000001' });
  assert.equal(lookup.get(STAFF.username).student_number, null);
});

test('staff login succeeds and goes to /staff with an httpOnly cookie', async () => {
  const { response, cookie } = await login(STAFF);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/staff');
  assert.ok(cookie);
  const raw = response.headers.getSetCookie().find(value => value.startsWith('sid='));
  assert.match(raw, /HttpOnly/i);
  assert.match(raw, /SameSite=Lax/i);
  const page = await get('/staff', cookie);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /櫃台專區/);
});

test('student login succeeds and goes to the home page', async () => {
  const { response, cookie } = await login(STUDENT);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/');
  assert.ok(cookie);
});

test('wrong password and unknown user are rejected with the same message', async () => {
  for (const account of [{ username: 'staff01', password: 'wrong' }, { username: 'nobody', password: 'x' }]) {
    const { response, cookie } = await login(account);
    assert.equal(response.status, 401);
    assert.equal(cookie, undefined);
    assert.match(await response.text(), /帳號或密碼錯誤/);
  }
});

test('empty username or password is rejected', async () => {
  const { response, cookie } = await login({ username: '', password: '' });
  assert.equal(response.status, 400);
  assert.equal(cookie, undefined);
  assert.match(await response.text(), /請輸入帳號和密碼/);
});

test('not logged in: /staff redirects to the login page', async () => {
  const response = await get('/staff');
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/login?next=%2Fstaff');
});

test('student is refused (403) on staff pages and staff actions', async () => {
  const { cookie } = await login(STUDENT);
  const page = await get('/staff', cookie);
  assert.equal(page.status, 403);
  const action = await fetch(base + '/staff/check-in', form({ username: 'student02' }, cookie));
  assert.equal(action.status, 403);
});

test('after logout the old session cookie no longer works', async () => {
  const { cookie } = await login(STAFF);
  assert.equal((await get('/staff', cookie)).status, 200);
  const logout = await fetch(base + '/logout', form({}, cookie));
  assert.equal(logout.status, 303);
  const again = await get('/staff', cookie);
  assert.equal(again.status, 302);
});

test('login ignores a "next" target outside /staff', async () => {
  const { response } = await login({ ...STAFF, next: 'https://evil.example/' });
  assert.equal(response.headers.get('location'), '/staff');
  const other = await login({ ...STAFF, next: '//evil.example' });
  assert.equal(other.response.headers.get('location'), '/staff');
});
