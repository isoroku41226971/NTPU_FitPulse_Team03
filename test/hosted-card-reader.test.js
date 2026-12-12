const { test } = require('node:test');
const assert = require('node:assert/strict');
process.env.DB_PATH = ':memory:';
const { createReaderApp, HOSTED_ORIGIN } = require('../scripts/hosted-card-reader');
const { processReaderEvent } = require('../src/pcsc-bridge');

test('the local connector only streams cards to the configured site with the pairing code', async () => {
  const code = 'a'.repeat(32);
  const server = await new Promise(resolve => {
    const listener = createReaderApp(code).listen(0, '127.0.0.1', () => resolve(listener));
  });
  const url = 'http://127.0.0.1:' + server.address().port + '/card-reader/events';
  const auth = { Origin: HOSTED_ORIGIN, Authorization: 'Bearer ' + code };
  const controller = new AbortController();
  try {
    const foreign = await fetch(url, { headers: { ...auth, Origin: 'https://example.com' } });
    assert.equal(foreign.status, 403);
    assert.equal(foreign.headers.get('access-control-allow-origin'), null);
    assert.equal((await fetch(url, { headers: { Authorization: auth.Authorization } })).status, 403);
    assert.equal((await fetch(url, { headers: { Origin: HOSTED_ORIGIN } })).status, 401);
    assert.equal((await fetch(url, { headers: { ...auth, Authorization: 'Bearer ' + 'b'.repeat(32) } })).status, 401);
    assert.equal((await fetch(url, { method: 'POST', headers: auth })).status, 405);
    const options = await fetch(url, {
      method: 'OPTIONS',
      headers: {
        Origin: HOSTED_ORIGIN,
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'authorization',
        'Access-Control-Request-Private-Network': 'true',
      },
    });
    assert.equal(options.status, 204);
    assert.equal(options.headers.get('access-control-allow-origin'), HOSTED_ORIGIN);
    assert.equal(options.headers.get('access-control-allow-headers'), 'Authorization');
    assert.equal(options.headers.get('access-control-allow-private-network'), 'true');

    processReaderEvent({ event: 'card_inserted', cardUid: 'TEST1234' });
    const response = await fetch(url, { headers: auth, signal: controller.signal });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/event-stream/);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let received = '';
    while (!received.includes('"initial":true')) {
      const { value, done } = await reader.read();
      assert.equal(done, false);
      received += value;
    }
    assert.match(received, /"cardUid":"TEST1234"/);
    processReaderEvent({ event: 'card_removed' });
    while (!received.includes('"initial":false')) {
      const { value, done } = await reader.read();
      assert.equal(done, false);
      received += value;
    }
    assert.match(received, /"event":"card_removed","initial":false/);
  } finally {
    controller.abort();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
