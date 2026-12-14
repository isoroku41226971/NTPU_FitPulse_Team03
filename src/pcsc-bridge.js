// Local Windows PC/SC bridge (FP-97 / S26): streams hardware reader state changes
// (no_reader, ready, card_mute, card_inserted, card_removed) to /kiosk over SSE.
// Kiosk accounts only: the events carry card numbers, and the reader sits on the
// kiosk machine, so a student's own device has no use for them. Only spawns the PowerShell winscard watcher while clients are listening.
const path = require('path');
const { spawn } = require('child_process');
const express = require('express');

const STOP_GRACE_MS = 10_000;
const clients = new Set();
let watcher = null;
let stopTimer = null;
let currentState = { event: 'idle' };

function clearStopTimer() {
  if (!stopTimer) return;
  clearTimeout(stopTimer);
  stopTimer = null;
}

function sendSse(res, payload) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function processReaderEvent(payload) {
  if (!payload || typeof payload.event !== 'string') return;
  currentState = { ...payload };
  for (const res of clients) {
    sendSse(res, { ...currentState, initial: false });
  }
}

function getReaderState() {
  return { ...currentState };
}

function canSpawnWatcher() {
  return (
    process.platform === 'win32'
    && process.env.DB_PATH !== ':memory:'
    && process.env.DISABLE_PCSC !== '1'
  );
}

function ensureWatcher() {
  clearStopTimer();
  if (watcher || clients.size === 0 || !canSpawnWatcher()) return;
  const scriptPath = path.join(__dirname, '..', 'scripts', 'pcsc-watch.ps1');
  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
    { stdio: ['ignore', 'pipe', 'ignore'] }
  );
  watcher = child;
  let buffer = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    buffer += chunk;
    for (;;) {
      const newline = buffer.indexOf('\n');
      if (newline === -1) break;
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      try {
        processReaderEvent(JSON.parse(line));
      } catch {
        // Ignore malformed non-JSON lines emitted during startup.
      }
    }
  });
  child.on('exit', () => {
    if (watcher === child) watcher = null;
  });
}

function stopWatcher() {
  clearStopTimer();
  if (!watcher) return;
  try {
    watcher.kill();
  } catch {
    // Ignore errors when the watcher has already exited.
  }
  watcher = null;
  currentState = { event: 'idle' };
}

process.on('exit', stopWatcher);

const cardReaderRouter = express.Router();

cardReaderRouter.get('/events', (req, res) => {
  if (!req.user) return res.sendStatus(401);
  if (req.user.role !== 'kiosk') return res.sendStatus(403);

  clearStopTimer();
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': res.getHeader('Cache-Control') || 'no-cache',
    Connection: 'keep-alive',
  });
  res.write('retry: 2000\n\n');
  sendSse(res, { ...currentState, initial: true });

  clients.add(res);
  ensureWatcher();

  req.on('close', () => {
    clients.delete(res);
    if (clients.size === 0 && !stopTimer) {
      stopTimer = setTimeout(() => {
        stopTimer = null;
        if (clients.size === 0) stopWatcher();
      }, STOP_GRACE_MS);
      if (typeof stopTimer.unref === 'function') stopTimer.unref();
    }
  });
});

module.exports = {
  cardReaderRouter,
  processReaderEvent,
  getReaderState,
  stopWatcher,
};
