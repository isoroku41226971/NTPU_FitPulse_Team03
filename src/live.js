// Live dashboard updates (FP-23) with Server-Sent Events.
// Browsers open GET /events (no login needed, the dashboard is public). Each new
// connection first receives the current venue list; after that, every call to
// notifyVenuesChanged() pushes the new list to all open connections.
// Check-in and check-out call notifyVenuesChanged() after their transaction commits.
const express = require('express');
const { listVenues, nextVenueClosureScheduleEvent } = require('./venues');
const { publicBulletins } = require('./bulletins');
const { normalizeLang } = require('./i18n');

const HEARTBEAT_MS = 25000; // keeps idle connections from being closed by proxies
const RETRY_MS = 2000; // the browser reconnects 2 s after a dropped connection

// Open connection -> its language ('zh' or 'en', FP-105), chosen with /events?lang=.
const clients = new Map();
let heartbeat = null;
let closureTimer = null;

// One SSE message: the whole venue list, including crowd colour and label, so the
// browser never has to repeat the colour thresholds from src/venues.js.
function venuesMessage(lang = 'zh') {
  const now = Date.now();
  const venues = listVenues(now, lang);
  const nextClosureEvent = Math.min(
    nextVenueClosureScheduleEvent(now),
    ...venues.map(venue => venue.closure_until ?? Infinity),
    ...venues.map(venue => (venue.reopened_notice_until > now ? venue.reopened_notice_until : Infinity)),
  );
  clearTimeout(closureTimer);
  closureTimer = nextClosureEvent - now < HEARTBEAT_MS
    ? setTimeout(notifyVenuesChanged, nextClosureEvent - now)
    : null;
  closureTimer?.unref();
  return `data: ${JSON.stringify({ venues, bulletins: publicBulletins(now, lang) })}\n\n`;
}

function startHeartbeat() {
  if (heartbeat) return;
  // Refresh scheduled notices even when there are no new check-ins.
  heartbeat = setInterval(notifyVenuesChanged, HEARTBEAT_MS);
  heartbeat.unref(); // never keeps the process (or a test run) alive on its own
}

function stopHeartbeatIfIdle() {
  if (clients.size === 0 && heartbeat) {
    clearInterval(heartbeat);
    heartbeat = null;
    clearTimeout(closureTimer);
    closureTimer = null;
  }
}

// Push the current headcounts to every open dashboard.
function notifyVenuesChanged() {
  if (clients.size === 0) return;
  const messages = new Map();
  for (const [res, lang] of clients) {
    if (!messages.has(lang)) messages.set(lang, venuesMessage(lang));
    res.write(messages.get(lang));
  }
}

const router = express.Router();

router.get('/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.write(`retry: ${RETRY_MS}\n\n`);
  const lang = normalizeLang(req.query.lang) || 'zh';
  res.write(venuesMessage(lang));

  clients.set(res, lang);
  startHeartbeat();
  req.on('close', () => {
    clients.delete(res);
    stopHeartbeatIfIdle();
  });
});

module.exports = { router, notifyVenuesChanged };
