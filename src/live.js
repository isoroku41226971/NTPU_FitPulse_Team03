// Live dashboard updates (FP-23) with Server-Sent Events.
// Browsers open GET /events (no login needed, the dashboard is public). Each new
// connection first receives the current venue list; after that, every call to
// notifyVenuesChanged() pushes the new list to all open connections.
// Check-in and check-out call notifyVenuesChanged() after their transaction commits.
const express = require('express');
const { listVenues, nextVenueClosureScheduleEvent } = require('./venues');
const { publicBulletins } = require('./bulletins');

const HEARTBEAT_MS = 25000; // keeps idle connections from being closed by proxies
const RETRY_MS = 2000; // the browser reconnects 2 s after a dropped connection

const clients = new Set();
let heartbeat = null;
let closureTimer = null;

// One SSE message: the whole venue list, including crowd colour and label, so the
// browser never has to repeat the colour thresholds from src/venues.js.
function venuesMessage() {
  const now = Date.now();
  const venues = listVenues(now);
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
  return `data: ${JSON.stringify({ venues, bulletins: publicBulletins(now) })}\n\n`;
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
  const message = venuesMessage();
  for (const res of clients) res.write(message);
}

const router = express.Router();

router.get('/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.write(`retry: ${RETRY_MS}\n\n`);
  res.write(venuesMessage());

  clients.add(res);
  startHeartbeat();
  req.on('close', () => {
    clients.delete(res);
    stopHeartbeatIfIdle();
  });
});

module.exports = { router, notifyVenuesChanged };
