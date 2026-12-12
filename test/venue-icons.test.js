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

test('FP-61: dashboard renders pixel-art sport badge icons for all four venues', async () => {
  for (const id of [1, 2, 3, 4]) {
    const imgRes = await fetch(`${base}/images/venues/venue-${id}.png`);
    assert.equal(imgRes.status, 200);
    assert.match(imgRes.headers.get('content-type') || '', /^image\/png/i);
    const bytes = new Uint8Array(await imgRes.arrayBuffer());
    assert.deepEqual(Array.from(bytes.slice(0, 4)), [0x89, 0x50, 0x4e, 0x47]);
  }

  const html = await (await fetch(`${base}/`)).text();
  for (const [id, name] of [[1, '重訓室'], [2, '羽球場'], [3, '桌球室'], [4, '排球場']]) {
    assert.match(
      html,
      new RegExp(`data-venue-id="${id}"[\\s\\S]*?<img class="venue-sport-icon" src="\\/images\\/venues\\/venue-${id}\\.png"[^>]*width="64" height="64"[^>]*>[\\s\\S]*?<h2 id="venue-${id}">${name}<\\/h2>`)
    );
  }

  const cssRes = await fetch(`${base}/css/style.css`);
  assert.equal(cssRes.status, 200);
  const css = await cssRes.text();
  assert.match(css, /\.venue-sport-icon\s*\{[^}]*width:\s*64px;[^}]*height:\s*64px;/s);
});
