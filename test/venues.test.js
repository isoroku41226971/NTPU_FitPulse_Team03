const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

test('public dashboard shows seeded venues, exact thresholds and persisted counts after restart', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'fitpulse-dashboard-'));
  const env = { ...process.env, DB_PATH: path.join(directory, 'test.db') };
  const cwd = path.join(__dirname, '..');
  const run = code => execFileSync(process.execPath, ['-e', code], { cwd, env, encoding: 'utf8' }).trim();
  const readPage = `
    const app = require('./src/app');
    const { db } = require('./src/db');
    const server = app.listen(0, '127.0.0.1', async () => {
      try {
        const r = await fetch('http://127.0.0.1:' + server.address().port);
        console.log(JSON.stringify({status:r.status, html:await r.text()}));
      } finally { server.close(() => db.close()); }
    });`;
  try {
    const first = JSON.parse(run(readPage));
    assert.equal(first.status, 200);
    assert.match(first.html, /Demo data/);
    for (const name of ['重訓室', '羽球場', '桌球室', '排球場']) assert.ok(first.html.includes(name));
    assert.equal((first.html.match(/class="venue-card /g) || []).length, 4);
    const seeded = JSON.parse(run(`const { db } = require('./src/db'); console.log(JSON.stringify(db.prepare('SELECT capacity, current_count FROM venues ORDER BY venue_id').all())); db.close();`));
    assert.deepEqual(seeded, [30,24,16,12].map(capacity => ({capacity, current_count:0})));
    for (const [count, color] of [[0,'green'],[17,'green'],[18,'yellow'],[26,'yellow'],[27,'red'],[30,'red']]) {
      run(`const { db } = require('./src/db'); db.prepare('UPDATE venues SET current_count = ? WHERE venue_id = 1').run(${count}); db.close();`);
      // Each page load starts a new Node process against the same SQLite file.
      const page = JSON.parse(run(readPage));
      assert.match(page.html, new RegExp('venue-card crowd-' + color + '"[^>]*data-venue-id="1"'));
      assert.match(page.html, new RegExp('aria-label="重訓室：' + count + ' / 30 人"'));
      assert.equal(JSON.parse(run(readPage)).html, page.html);
    }
    // Invalid counts must never be persisted, and partial seeds must not reset counts.
    run(`const assert = require('node:assert/strict'); const { db } = require('./src/db');
      for (const n of [-1,31,1.5]) assert.throws(() => db.prepare('UPDATE venues SET current_count = ? WHERE venue_id = 1').run(n));
      db.prepare('DELETE FROM venues WHERE venue_id = 4').run(); db.close();`);
    const restored = JSON.parse(run(readPage));
    assert.match(restored.html, /aria-label="重訓室：30 \/ 30 人"/);
    assert.ok(restored.html.includes('排球場'));
  } finally {
    rmSync(directory, { recursive:true, force:true });
  }
});
