// FP-53 / S8. All times are epoch milliseconds; inject `now` for fake-clock tests.
// No timers and no public queue mutation API: S7 owns joining/cancelling.
const { db } = require('./db');
const HOLD_MS = 10 * 60 * 1000;

const refreshTransaction = db.transaction((venueId, now) => {
  const venue = db.prepare(`SELECT current_count, COALESCE(temporary_capacity, capacity) AS capacity
    FROM venues WHERE venue_id = ?`).get(venueId);
  if (!venue) return;

  db.prepare(`UPDATE waitlist_entries SET status = 'expired'
    WHERE venue_id = ? AND status = 'held' AND expires_at <= ?`).run(venueId, now);
  // A student already admitted elsewhere cannot block the next person in line.
  db.prepare(`UPDATE waitlist_entries SET status = 'skipped'
    WHERE venue_id = ? AND status IN ('waiting', 'held')
      AND EXISTS (SELECT 1 FROM visits v WHERE v.user_id = waitlist_entries.user_id
        AND v.checked_out_at IS NULL)`).run(venueId);

  const held = db.prepare("SELECT COUNT(*) AS count FROM waitlist_entries WHERE venue_id = ? AND status = 'held'")
    .get(venueId).count;
  const places = Math.max(0, venue.capacity - venue.current_count - held);
  const next = db.prepare(`SELECT w.entry_id, w.user_id FROM waitlist_entries w
    JOIN users u ON u.user_id = w.user_id AND u.role = 'student'
    WHERE w.venue_id = ? AND w.status = 'waiting'
    ORDER BY w.joined_at, w.entry_id LIMIT ?`).all(venueId, places);
  for (const entry of next) {
    db.prepare(`UPDATE waitlist_entries SET status = 'held', held_at = ?, expires_at = ?
      WHERE entry_id = ?`).run(now, now + HOLD_MS, entry.entry_id);
    db.prepare('INSERT INTO hold_notifications (entry_id, user_id, created_at) VALUES (?, ?, ?)')
      .run(entry.entry_id, entry.user_id, now);
  }
});

// Nested calls use a savepoint in check-in/out's existing immediate transaction.
function refreshHolds(venueId, now = Date.now()) {
  refreshTransaction.immediate(venueId, now);
}

function refreshAllHolds(now = Date.now()) {
  for (const venue of db.prepare('SELECT venue_id FROM venues').all()) refreshHolds(venue.venue_id, now);
}

function heldPlaces(venueId) {
  return db.prepare("SELECT COUNT(*) AS count FROM waitlist_entries WHERE venue_id = ? AND status = 'held'")
    .get(venueId).count;
}

function heldEntry(userId, venueId) {
  return db.prepare("SELECT entry_id FROM waitlist_entries WHERE user_id = ? AND venue_id = ? AND status = 'held'")
    .get(userId, venueId);
}

function consumeHold(userId, venueId, now) {
  db.prepare(`UPDATE waitlist_entries SET status = 'admitted'
    WHERE user_id = ? AND venue_id = ? AND status = 'held'`).run(userId, venueId);
  // The successful admission also invalidates this student's queues elsewhere.
  refreshAllHolds(now);
}

function notificationsFor(userId, now = Date.now()) {
  refreshAllHolds(now);
  return db.prepare(`SELECT n.notification_id, v.name AS venue_name, w.status,
      w.held_at, w.expires_at FROM hold_notifications n
    JOIN waitlist_entries w ON w.entry_id = n.entry_id
    JOIN venues v ON v.venue_id = w.venue_id
    WHERE n.user_id = ? ORDER BY n.notification_id DESC LIMIT 30`).all(userId);
}

module.exports = { HOLD_MS, refreshHolds, refreshAllHolds, heldPlaces, heldEntry, consumeHold, notificationsFor };
