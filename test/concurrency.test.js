// FP-25 (T11, S6): the last place can be taken only once, even when check-ins
// arrive at the same moment from separate database connections.
//
// Why worker threads: better-sqlite3 is synchronous, so two HTTP requests handled
// by one Node process always run one after the other and can never overlap inside
// SQLite. To make check-ins really overlap, each worker thread below opens its own
// connection to the same database file and calls the real checkIn().
//
// What `.immediate` guarantees: SQLite never lets two writers both commit a stale
// count, but with an ordinary (deferred) transaction the loser gets a
// SQLITE_BUSY error, which the staff would see as a 500 page. With `.immediate`
// the later check-in waits for the lock, reads the new count and gets a clean
// "full" result. Removing `.immediate` makes the first test below fail.
const { isMainThread, parentPort, workerData, Worker } = require('node:worker_threads');

if (!isMainThread) {
  // Worker: one front-desk connection. Each message is one check-in.
  const { checkIn } = require('../src/visits');
  const gate = new Int32Array(workerData.gate);
  parentPort.postMessage({ loaded: true }); // checkIn() and its connection are ready
  parentPort.on('message', job => {
    if (job.round) {
      // Wait at the start line until the main thread lets every worker go together.
      parentPort.postMessage({ ready: true });
      let seen;
      while ((seen = Atomics.load(gate, 0)) < job.round) Atomics.wait(gate, 0, seen);
    }
    const started = Date.now();
    let outcome;
    try {
      const result = checkIn(job.username, job.venueId);
      outcome = result.visit ? 'ok' : result.error;
    } catch (error) {
      outcome = 'threw ' + (error.code || error.message);
    }
    parentPort.postMessage({ outcome, ms: Date.now() - started });
  });
  return; // CommonJS allows a top-level return: the worker skips the tests below.
}

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fitpulse-concurrency-'));
const dbFile = path.join(dir, 'test.db');
process.env.DB_PATH = dbFile; // a real file: every connection must see the same data

const Database = require('better-sqlite3');
const { db } = require('../src/db');
const { seedDemoUsers } = require('../src/users');
const { seedVenues, listVenues, setTemporaryCapacity } = require('../src/venues');
const { checkIn } = require('../src/visits');

const VOLLEYBALL = 4; // capacity 12
const BADMINTON = 2; // capacity 24
const STAFF = 8; // simultaneous check-ins per round
const ROUNDS = 5;

const gate = new Int32Array(new SharedArrayBuffer(4));
let round = 0;
let workers = [];

// Send one check-in to a worker. `ready` resolves when it waits at the start
// line (race rounds only); `done` resolves with { outcome, ms }.
function send(worker, job) {
  let markReady;
  const ready = new Promise(resolve => { markReady = resolve; });
  const done = new Promise((resolve, reject) => {
    const onMessage = message => {
      if (message.ready) return markReady();
      worker.off('message', onMessage);
      worker.off('error', reject);
      resolve(message);
    };
    worker.on('message', onMessage);
    worker.once('error', reject);
  });
  worker.postMessage(job);
  return { ready, done };
}

// All workers try to check in at the same moment; resolves with their outcomes.
async function race(venueId, usernames) {
  round += 1;
  const jobs = usernames.map((username, i) => send(workers[i], { round, username, venueId }));
  await Promise.all(jobs.map(job => job.ready));
  Atomics.store(gate, 0, round);
  Atomics.notify(gate, 0);
  return Promise.all(jobs.map(job => job.done));
}

const tally = results =>
  results.reduce((counts, { outcome }) => ({ ...counts, [outcome]: (counts[outcome] || 0) + 1 }), {});

const venue = id => listVenues().find(v => v.venue_id === id);

const addUser = db.prepare(
  "INSERT OR IGNORE INTO users (username, display_name, role, password_hash) VALUES (?, ?, 'student', 'x')"
);
function student(name) {
  addUser.run(name, '測試學生 ' + name);
  return name;
}

// Fill a venue to `count` people with students that exist only in this test.
function fillVenue(venueId, count) {
  for (let i = 1; i <= count; i += 1) {
    assert.ok(checkIn(student(`filler${venueId}-${i}`), venueId).visit);
  }
}

// The design invariant: current_count equals the visits that are still open.
function assertCountsMatchVisits() {
  const rows = db.prepare(`
    SELECT n.venue_id, n.current_count,
           (SELECT COUNT(*) FROM visits v WHERE v.venue_id = n.venue_id AND v.checked_out_at IS NULL) AS inside
    FROM venues n
  `).all();
  for (const row of rows) assert.equal(row.current_count, row.inside, 'venue ' + row.venue_id);
}

before(async () => {
  seedDemoUsers();
  seedVenues();
  workers = Array.from({ length: STAFF }, () => new Worker(__filename, { workerData: { gate: gate.buffer } }));
  // Wait until every worker has opened its connection, so no test starts early.
  await Promise.all(workers.map(worker => new Promise((resolve, reject) => {
    worker.once('message', message => (message.loaded ? resolve() : reject(new Error('worker not ready'))));
    worker.once('error', reject);
  })));
});

after(async () => {
  await Promise.all(workers.map(worker => worker.terminate()));
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  db.prepare('DELETE FROM visits').run();
  db.prepare('UPDATE venues SET current_count = 0, temporary_capacity = NULL').run();
});

test('a check-in that arrives while another staff is taking the last place waits, then gets "full"', async () => {
  fillVenue(VOLLEYBALL, 11);
  // Create both students first: while the other desk holds the write lock below,
  // this thread must not write through its own connection (it would wait on itself).
  const first = student('racer-a');
  const second = student('racer-b');

  // Another front desk (its own connection) takes the last place but has not committed yet.
  const otherDesk = new Database(dbFile, { timeout: 5000 });
  const HOLD_MS = 300;
  let done;
  try {
    otherDesk.exec('BEGIN IMMEDIATE');
    const { user_id } = otherDesk.prepare('SELECT user_id FROM users WHERE username = ?').get(first);
    otherDesk.prepare('UPDATE venues SET current_count = current_count + 1 WHERE venue_id = ?').run(VOLLEYBALL);
    otherDesk.prepare('INSERT INTO visits (user_id, venue_id) VALUES (?, ?)').run(user_id, VOLLEYBALL);

    ({ done } = send(workers[0], { username: second, venueId: VOLLEYBALL }));
    await new Promise(resolve => setTimeout(resolve, HOLD_MS));
    otherDesk.exec('COMMIT');
  } finally {
    if (otherDesk.inTransaction) otherDesk.exec('ROLLBACK');
    otherDesk.close();
  }

  const { outcome, ms } = await done;
  assert.equal(outcome, 'full', 'the second check-in must be refused cleanly, not crash');
  assert.ok(ms >= HOLD_MS / 2, `it should have waited for the other desk (waited ${ms} ms)`);
  assert.equal(venue(VOLLEYBALL).current_count, 12);
  assertCountsMatchVisits();
});

test(`${STAFF} staff check in at the same moment for the last place: exactly one succeeds, every round`, async () => {
  for (let r = 1; r <= ROUNDS; r += 1) {
    db.prepare('DELETE FROM visits').run();
    db.prepare('UPDATE venues SET current_count = 0').run();
    fillVenue(VOLLEYBALL, 11);

    const names = Array.from({ length: STAFF }, (_, i) => student(`racer-${i + 1}`));
    const results = await race(VOLLEYBALL, names);

    assert.deepEqual(tally(results), { ok: 1, full: STAFF - 1 }, 'round ' + r);
    assert.equal(venue(VOLLEYBALL).current_count, 12, 'round ' + r);
    assertCountsMatchVisits();
  }
});

test('the same holds for a temporary capacity set by staff (not protected by the table CHECK)', async () => {
  // The table CHECK only stops current_count going above the normal capacity (24),
  // so below a temporary limit only the transaction keeps the count correct.
  assert.equal(setTemporaryCapacity(BADMINTON, 5), 1);
  fillVenue(BADMINTON, 4);

  const names = Array.from({ length: STAFF }, (_, i) => student(`temp-racer-${i + 1}`));
  const results = await race(BADMINTON, names);

  assert.deepEqual(tally(results), { ok: 1, full: STAFF - 1 });
  assert.equal(venue(BADMINTON).current_count, 5);
  assertCountsMatchVisits();
});
