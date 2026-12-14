const { randomBytes, timingSafeEqual } = require('node:crypto');
const express = require('express');
const { cardReaderRouter, stopWatcher } = require('../src/pcsc-bridge');

const HOSTED_ORIGIN = 'https://ntpu-fitpulse-team03.onrender.com';
const PORT = 43197;
const READER_PATH = '/card-reader/events';

function createReaderApp(pairingCode) {
  const app = express();
  app.disable('x-powered-by');
  const expected = Buffer.from('Bearer ' + pairingCode);

  app.use((req, res, next) => {
    if (req.path !== READER_PATH) return res.sendStatus(404);
    if (req.get('Host') !== '127.0.0.1:' + req.socket.localPort || req.get('Origin') !== HOSTED_ORIGIN) {
      return res.sendStatus(403);
    }

    res.set('Access-Control-Allow-Origin', HOSTED_ORIGIN);
    res.set('Cache-Control', 'no-store');
    res.vary('Origin');
    if (req.method === 'OPTIONS') {
      res.set('Access-Control-Allow-Methods', 'GET');
      res.set('Access-Control-Allow-Headers', 'Authorization');
      if (req.get('Access-Control-Request-Private-Network') === 'true') {
        res.set('Access-Control-Allow-Private-Network', 'true');
      }
      return res.sendStatus(204);
    }
    if (req.method !== 'GET') return res.sendStatus(405);
    const supplied = Buffer.from(req.get('Authorization') || '');
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return res.sendStatus(401);

    req.user = { role: 'kiosk' };
    next();
  });
  app.use('/card-reader', cardReaderRouter);
  return app;
}

if (require.main === module) {
  if (process.platform !== 'win32') {
    console.error('FitPulse PC/SC connector requires Windows.');
    process.exitCode = 1;
  } else {
    const pairingCode = randomBytes(24).toString('base64url');
    const server = createReaderApp(pairingCode).listen(PORT, '127.0.0.1', () => {
      console.log('FitPulse PC/SC connector is ready.');
      console.log('Pairing code for the FitPulse kiosk on this computer: ' + pairingCode);
    });
    server.on('error', error => {
      console.error('Could not start the FitPulse connector (' + error.code + ').');
      process.exitCode = 1;
    });
    process.on('SIGINT', () => {
      stopWatcher();
      process.exit(0);
    });
  }
}

module.exports = { createReaderApp, HOSTED_ORIGIN };
