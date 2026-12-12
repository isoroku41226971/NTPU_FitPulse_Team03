// Held places (FP-53, S8). When a place frees up in a venue with a waitlist, it is
// held for the first student in line for 10 minutes; nobody else can use it.
// Design rules 2-4 (docs/design.md):
// - A place frees up on check-out, when staff raise the temporary capacity, or when a
//   closed venue opens again. One place is held per free place, in queue order.
// - A student at the daily check-in limit (S9) cannot come today, so their entry ends
//   ('skipped') and the next student gets the place.
// - A student who is inside another venue right now is passed over for this place but
//   keeps their position; a hold they already had goes back to waiting.
// - Expiry is checked whenever a venue is viewed or changed: there is no timer. The
//   clock can be replaced in tests (`clock.now`), so a test never waits 10 minutes.
// Notifications are not stored separately: a student's held entry is the notice, and
// only that student can read it (GET /waitlist/mine), never the public SSE stream.
const { db } = require('./db');
const { atDailyLimit } = require('./fair-use');
const { displayTaipeiMinute } = require('./taipei-time');

const HOLD_MS = 10 * 60 * 1000;
const clock = { now: () => Date.now() };

const endEntry = status => db.prepare(`UPDATE waitlist_entries
  SET status = '${status}', ended_at = datetime('now', 'localtime') WHERE entry_id = ?`);

function refreshVenue(venue, now) {
  let changes = 0;
  // 1. Holds past their 10 minutes pass to the next student.
  changes += db.prepare(`UPDATE waitlist_entries SET status = 'expired', ended_at = datetime('now', 'localtime')
    WHERE venue_id = ? AND status = 'held' AND held_until <= ?`).run(venue.venue_id, now).changes;

  // 2. Students who reached the daily limit leave this queue.
  const active = db.prepare(`SELECT entry_id, user_id FROM waitlist_entries
    WHERE venue_id = ? AND status IN ('waiting', 'held')`).all(venue.venue_id);
  for (const entry of active) {
    if (atDailyLimit(entry.user_id)) changes += endEntry('skipped').run(entry.entry_id).changes;
  }

  // 3. A hold that cannot be used now goes back to waiting, keeping its position:
  //    the venue closed, or the student is inside another venue.
  changes += db.prepare(`UPDATE waitlist_entries SET status = 'waiting', held_until = NULL
    WHERE venue_id = ? AND status = 'held'
      AND (? <> '開放中' OR EXISTS (SELECT 1 FROM visits v
        WHERE v.user_id = waitlist_entries.user_id AND v.checked_out_at IS NULL))`)
    .run(venue.venue_id, venue.availability).changes;

  // 4. Hold every free place for the next students in line who are not inside a venue.
  if (venue.availability !== '開放中') return changes;
  const free = venue.capacity - venue.current_count - heldCount(venue.venue_id);
  if (free <= 0) return changes;
  const next = db.prepare(`SELECT entry_id FROM waitlist_entries w
    WHERE w.venue_id = ? AND w.status = 'waiting'
      AND NOT EXISTS (SELECT 1 FROM visits v WHERE v.user_id = w.user_id AND v.checked_out_at IS NULL)
    ORDER BY w.entry_id LIMIT ?`).all(venue.venue_id, free);
  const hold = db.prepare("UPDATE waitlist_entries SET status = 'held', held_until = ? WHERE entry_id = ?");
  for (const entry of next) changes += hold.run(now + HOLD_MS, entry.entry_id).changes;
  return changes;
}

const refreshTransaction = db.transaction(now => {
  const venues = db.prepare(`SELECT venue_id, availability, current_count,
    COALESCE(temporary_capacity, capacity) AS capacity FROM venues`).all();
  return venues.reduce((changes, venue) => changes + refreshVenue(venue, now), 0) > 0;
});

// Bring every venue's holds up to date. Returns true when something changed, so the
// caller can push the new state to open dashboards. Inside check-in or check-out this
// runs as a savepoint of their transaction; on its own it takes the write lock.
function refreshHolds(now = clock.now()) {
  return refreshTransaction.immediate(now);
}

function heldCount(venueId) {
  return db.prepare("SELECT COUNT(*) AS n FROM waitlist_entries WHERE venue_id = ? AND status = 'held'")
    .get(venueId).n;
}

function heldEntry(userId, venueId) {
  return db.prepare("SELECT entry_id FROM waitlist_entries WHERE user_id = ? AND venue_id = ? AND status = 'held'")
    .get(userId, venueId);
}

// The students a venue's places are held for, earliest deadline first (for the desk).
function holdsAt(venueId) {
  return db.prepare(`SELECT u.display_name, w.held_until FROM waitlist_entries w
    JOIN users u ON u.user_id = w.user_id
    WHERE w.venue_id = ? AND w.status = 'held' ORDER BY w.held_until, w.entry_id`).all(venueId)
    .map(hold => ({ ...hold, held_until_label: timeLabel(hold.held_until) }));
}

// "21:40" in Taiwan time.
const timeLabel = ms => displayTaipeiMinute(ms).slice(11);

module.exports = { HOLD_MS, clock, refreshHolds, heldCount, heldEntry, holdsAt, timeLabel };
