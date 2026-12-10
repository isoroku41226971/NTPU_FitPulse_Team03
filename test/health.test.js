// Smoke test for the project skeleton: the app starts, /health answers,
// and unknown paths return 404.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');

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

test('GET /health returns status ok', async () => {
  const response = await fetch(base + '/health');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
});

test('GET / renders the home page', async () => {
  const response = await fetch(base + '/');
  assert.equal(response.status, 200);
  assert.match(await response.text(), /NTPU FitPulse/);
});

test('unknown path returns 404', async () => {
  const response = await fetch(base + '/no-such-page');
  assert.equal(response.status, 404);
});
