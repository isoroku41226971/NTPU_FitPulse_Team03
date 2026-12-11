// Visits: staff check-in (FP-19) and check-out (FP-21).
// The headcount is stored in venues.current_count; a check-in inserts a visit row
// and adds 1 to that count inside one transaction, so both change or neither does.
const { db } = require('./db');
const { notifyVenuesChanged } = require('./live');
const { refreshHolds, heldPlaces, heldEntry, consumeHold } = require('./holds');

// Students that staff can check in, for the front-desk form.
function listStudents() {
  return db
    .prepare("SELECT user_id, username, display_name FROM users WHERE role = 'student' ORDER BY username")
    .all();
}

// Everyone who is inside a venue right now (checked_out_at IS NULL), newest first.
function listOpenVisits() {
  return db
    .prepare(`
      SELECT v.visit_id, v.user_id, v.venue_id, v.checked_in_at,
             u.username, u.display_name, n.name AS venue_name
      FROM visits v
      JOIN users u ON u.user_id = v.user_id
      JOIN venues n ON n.venue_id = v.venue_id
      WHERE v.checked_out_at IS NULL
      ORDER BY v.visit_id DESC
    `)
    .all();
}

// One visit with the student's and the venue's names, or undefined.
function getVisit(visitId) {
  return db
    .prepare(`
      SELECT v.visit_id, v.user_id, v.venue_id, v.checked_in_at, v.checked_out_at,
             u.username, u.display_name, n.name AS venue_name
      FROM visits v
      JOIN users u ON u.user_id = v.user_id
      JOIN venues n ON n.venue_id = v.venue_id
      WHERE v.visit_id = ?
    `)
    .get(visitId);
}

// Runs as one write transaction. Throwing inside it rolls everything back, so a
// rejected check-in never leaves a visit row or a changed count behind.
const checkInTransaction = db.transaction((username, venueId, now) => {
  const user = db
    .prepare('SELECT user_id, username, display_name, role FROM users WHERE username = ?')
    .get(username);
  if (!user || user.role !== 'student') return { error: 'unknown-student' };

  const venue = db
    .prepare(`SELECT venue_id, name, COALESCE(temporary_capacity, capacity) AS capacity,
                     current_count, availability FROM venues WHERE venue_id = ?`)
    .get(venueId);
  if (!venue) return { error: 'unknown-venue' };
  refreshHolds(venueId, now);
  if (venue.availability !== '開放中') return { error: 'closed', venue };

  // Design rule 2: a student can be inside only one venue at a time.
  const open = db
    .prepare(`
      SELECT n.name AS venue_name FROM visits v JOIN venues n ON n.venue_id = v.venue_id
      WHERE v.user_id = ? AND v.checked_out_at IS NULL
    `)
    .get(user.user_id);
  if (open) return { error: 'already-inside', user, venue, insideVenue: open.venue_name };

  if (venue.current_count >= venue.capacity) return { error: 'full', user, venue };
  if (!heldEntry(user.user_id, venueId) && venue.current_count + heldPlaces(venueId) >= venue.capacity) {
    return { error: 'reserved', user, venue };
  }
  db.prepare('UPDATE venues SET current_count = current_count + 1 WHERE venue_id = ?').run(venue.venue_id);
  const info = db.prepare('INSERT INTO visits (user_id, venue_id) VALUES (?, ?)').run(user.user_id, venue.venue_id);
  consumeHold(user.user_id, venueId, now);
  return { visit: getVisit(info.lastInsertRowid) };
});

// Check a student in to a venue. Returns { visit } on success, or { error } with
// 'unknown-student', 'unknown-venue', 'closed', 'already-inside' or 'full'. Nothing is
// saved on error.
// Last place (FP-25, S6): `immediate` takes the write lock before the capacity is read.
// A second check-in from another connection waits for that lock, then reads the new
// count and gets 'full'. With an ordinary (deferred) transaction it would read the old
// count and then fail with SQLITE_BUSY, a 500 page for the staff.
// test/concurrency.test.js checks this with real parallel connections.
function checkIn(username, venueId, now = Date.now()) {
  const result = checkInTransaction.immediate(username, venueId, now);
  // After the commit: push the new headcount to open dashboards (FP-23).
  if (result.visit) notifyVenuesChanged(now);
  return result;
}

// Target a specific visit, not just a student: an old form must never check out
// a newer visit after that student has left and checked in again.
const checkOutTransaction = db.transaction((visitId, now) => {
  const visit = getVisit(visitId);
  if (!visit || visit.checked_out_at !== null) return { error: 'not-inside' };

  db.prepare(`UPDATE visits SET checked_out_at = datetime('now', 'localtime')
    WHERE visit_id = ? AND checked_out_at IS NULL`).run(visitId);
  db.prepare('UPDATE venues SET current_count = current_count - 1 WHERE venue_id = ?')
    .run(visit.venue_id);
  refreshHolds(visit.venue_id, now);
  return { visit: getVisit(visitId) };
});

// Serialize competing staff requests. Both writes commit together; failures
// roll back both, and a repeated request cannot decrement the count again.
// Closed venues still allow people to leave.
function checkOut(visitId, now = Date.now()) {
  const result = checkOutTransaction.immediate(visitId, now);
  if (result.visit) notifyVenuesChanged(now);
  return result;
}

module.exports = { listStudents, listOpenVisits, getVisit, checkIn, checkOut };
