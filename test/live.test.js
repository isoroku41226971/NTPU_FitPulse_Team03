// FP-23 (T9): live dashboard updates with Server-Sent Events.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const app = require('../src/app');
const { db } = require('../src/db');
const { checkIn, checkOut } = require('../src/visits');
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
  for (const stream of streams) stream.close();
  if (server) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  db.close();
});

beforeEach(() => {
  db.prepare('DELETE FROM visits').run();
  db.prepare('UPDATE venues SET current_count = 0').run();
});

// Open GET /events without logging in. next() resolves with the next `data:`
// message (parsed JSON), or rejects if none arrives within `ms`.
async function openStream() {
  const controller = new AbortController();
  const response = await fetch(base + '/events', { signal: controller.signal });
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const stream = {
    response,
    async next(ms = 1000) {
      const deadline = Date.now() + ms;
      for (;;) {
        const end = buffer.indexOf('\n\n');
        if (end !== -1) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const data = block.split('\n').filter(line => line.startsWith('data: '));
          if (data.length) return JSON.parse(data.map(line => line.slice(6)).join('\n'));
          continue; // retry: line or heartbeat comment
        }
        const left = deadline - Date.now();
        if (left <= 0) throw new Error('no SSE message within ' + ms + ' ms');
        let timer;
        const chunk = await Promise.race([
          reader.read(),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('no SSE message within ' + ms + ' ms')), left);
          }),
        ]).finally(() => clearTimeout(timer));
        if (chunk.done) throw new Error('stream ended');
        buffer += decoder.decode(chunk.value, { stream: true });
      }
    },
    close() {
      controller.abort();
    },
  };
  streams.push(stream);
  return stream;
}

const weights = message => message.venues.find(v => v.venue_id === 1);

test('FP-96: an open SSE connection receives the closure and automatic reopening with matching bulletins', async () => {
  const stream = await openStream();
  try {
    await stream.next();
    const until = Date.now() + 850;
    setVenueStatus(1, { mode: 'closed', closedReason: '維護中', reason: '器材檢查', until });
    notifyVenuesChanged();
    const stopped = await stream.next();
    assert.equal(weights(stopped).canEnter, false);
    assert.equal(weights(stopped).display_status, 'maintenance');
    assert.equal(stopped.bulletins.find(item => item.kind === 'closure').endsAt, until);
    const reopened = await stream.next(2000);
    assert.equal(weights(reopened).canEnter, true);
    assert.ok(!reopened.bulletins.some(item => item.kind === 'closure'));
  } finally {
    stream.close();
    setVenueStatus(1, { mode: 'open' });
  }
});

test('GET /events works without login and first sends all four venues', async () => {
  const stream = await openStream();
  assert.equal(stream.response.status, 200);
  assert.match(stream.response.headers.get('content-type'), /^text\/event-stream/);
  const first = await stream.next();
  assert.deepEqual(
    first.venues.map(v => [v.name, v.capacity, v.current_count]),
    [['重訓室', 30, 0], ['羽球場', 24, 0], ['桌球室', 16, 0], ['排球場', 12, 0]]
  );
  assert.equal(weights(first).crowd, 'green');
  assert.equal(weights(first).label, '空間充裕');
  stream.close();
});

test('a check-in is pushed to an open dashboard within 1 second', async () => {
  const stream = await openStream();
  await stream.next();
  assert.ok(checkIn('student01', 1).visit);
  const update = await stream.next(1000);
  assert.equal(weights(update).current_count, 1);
  stream.close();
});

test('a rejected check-in sends no update', async () => {
  const stream = await openStream();
  await stream.next();
  assert.ok(checkIn('student01', 1).visit);
  await stream.next();
  assert.equal(checkIn('student01', 2).error, 'already-inside');
  await assert.rejects(stream.next(300), /no SSE message/);
  stream.close();
});

test('S4-09: check-out pushes correct counts/colour to both dashboards; rejected repeat sends nothing', async () => {
  const visit = checkIn('student01', 1).visit;
  // With a temporary capacity of 1, the same real visit changes red/full to green/available.
  db.prepare('UPDATE venues SET temporary_capacity = 1 WHERE venue_id = 1').run();
  const a = await openStream();
  const b = await openStream();
  try {
    for (const stream of [a, b]) {
      assert.equal(weights(await stream.next()).crowd, 'red');
    }
    assert.ok(checkOut(visit.visit_id).visit);
    for (const stream of [a, b]) {
      const venue = weights(await stream.next(1000));
      assert.equal(venue.current_count, 0);
      assert.equal(venue.crowd, 'green');
      assert.equal(venue.canEnter, true);
    }
    assert.equal(checkOut(visit.visit_id).error, 'not-inside');
    await assert.rejects(a.next(300), /no SSE message/);
  } finally {
    a.close();
    b.close();
    db.prepare('UPDATE venues SET temporary_capacity = NULL WHERE venue_id = 1').run();
  }
});

test('every open dashboard gets the update, with the new crowd colour', async () => {
  const a = await openStream();
  const b = await openStream();
  await a.next();
  await b.next();
  // 27 / 30 = 90 %: red. Set the count directly, as check-out (FP-21) will after its transaction.
  db.prepare('UPDATE venues SET current_count = 27 WHERE venue_id = 1').run();
  notifyVenuesChanged();
  for (const stream of [a, b]) {
    const update = await stream.next(1000);
    assert.equal(weights(update).current_count, 27);
    assert.equal(weights(update).crowd, 'red');
    assert.equal(weights(update).label, '接近滿額');
  }
  a.close();
  b.close();
});

test('the home page loads the live script and shows a connection status', async () => {
  const html = await fetch(base + '/').then(r => r.text());
  assert.match(html, /<script src="\/js\/dashboard\.js" defer><\/script>/);
  assert.match(html, /id="live-status"/);
  assert.match(html, /class="crowd-label"/);
  const script = await fetch(base + '/js/dashboard.js');
  assert.equal(script.status, 200);
  // FP-105: the English page asks for /events?lang=en, the Chinese page for /events.
  assert.match(await script.text(), /new EventSource\(english \? '\/events\?lang=en' : '\/events'\)/);
});
