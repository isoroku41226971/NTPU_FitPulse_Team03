// Visits: staff check-in (FP-19) and check-out (FP-21).
// The headcount is stored in venues.current_count; a check-in inserts a visit row
// and adds 1 to that count inside one transaction, so both change or neither does.
const { db } = require('./db');
const { notifyVenuesChanged } = require('./live');
const { expireTemporaryCapacities, syncVenueClosures } = require('./venues');
// Fair use (S9): at most 3 check-ins per student per day, see src/fair-use.js.
const { DAILY_CHECK_IN_LIMIT, checkInsToday } = require('./fair-use');
const { clock, refreshHolds, heldCount, heldEntry, holdsAt } = require('./holds');

// Students that staff can check in, for the front-desk form.
function listStudents() {
  return db
    .prepare("SELECT user_id, username, display_name, student_number FROM users WHERE role = 'student' ORDER BY username")
    .all();
}

const OVERSTAY_MINUTES = 120;

function formatStayDuration(minutes) {
  const mins = Math.max(0, Math.floor(Number(minutes) || 0));
  if (mins < 60) return `已入場 ${mins} 分鐘`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem === 0 ? `已入場 ${hours} 小時` : `已入場 ${hours} 小時 ${rem} 分`;
}

// Everyone who is inside a venue right now (checked_out_at IS NULL), newest first.
function listOpenVisits() {
  return db
    .prepare(`
      SELECT v.visit_id, v.user_id, v.venue_id, v.checked_in_at,
             CAST((julianday('now', 'localtime') - julianday(v.checked_in_at)) * 1440 AS INTEGER) AS stay_minutes,
             u.username, u.display_name, n.name AS venue_name
      FROM visits v
      JOIN users u ON u.user_id = v.user_id
      JOIN venues n ON n.venue_id = v.venue_id
      WHERE v.checked_out_at IS NULL
      ORDER BY v.visit_id DESC
    `)
    .all()
    .map(row => {
      const stayMinutes = Math.max(0, Number(row.stay_minutes) || 0);
      return {
        ...row,
        stay_minutes: stayMinutes,
        stay_label: formatStayDuration(stayMinutes),
        is_overstay: stayMinutes >= OVERSTAY_MINUTES,
      };
    });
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
  syncVenueClosures(now);
  expireTemporaryCapacities(now);
  const user = db
    .prepare('SELECT user_id, username, display_name, role FROM users WHERE username = ?')
    .get(username);
  if (!user || user.role !== 'student') return { error: 'unknown-student' };

  const venue = db
    .prepare(`SELECT venue_id, name, COALESCE(temporary_capacity, capacity) AS capacity,
                     current_count, availability, closure_reason FROM venues WHERE venue_id = ?`)
    .get(venueId);
  if (!venue) return { error: 'unknown-venue' };
  // Held places (FP-53): expire old holds first, so a hold past its 10 minutes is free.
  const holdsChanged = refreshHolds(now);
  if (venue.availability !== '開放中') return { error: 'closed', venue, holdsChanged };

  // Design rule 2: a student can be inside only one venue at a time.
  const open = db
    .prepare(`
      SELECT n.name AS venue_name FROM visits v JOIN venues n ON n.venue_id = v.venue_id
      WHERE v.user_id = ? AND v.checked_out_at IS NULL
    `)
    .get(user.user_id);
  if (open) return { error: 'already-inside', user, venue, insideVenue: open.venue_name, holdsChanged };

  const used = checkInsToday(user.user_id);
  if (used >= DAILY_CHECK_IN_LIMIT) {
    return { error: 'daily-limit', user, venue, used, limit: DAILY_CHECK_IN_LIMIT, holdsChanged };
  }

  if (venue.current_count >= venue.capacity) return { error: 'full', user, venue, holdsChanged };
  // Design rule 2: a held place is only for the student it is held for.
  if (!heldEntry(user.user_id, venue.venue_id)
      && venue.current_count + heldCount(venue.venue_id) >= venue.capacity) {
    return { error: 'reserved', user, venue, holds: holdsAt(venue.venue_id), holdsChanged };
  }
  db.prepare('UPDATE venues SET current_count = current_count + 1 WHERE venue_id = ?').run(venue.venue_id);
  const info = db.prepare('INSERT INTO visits (user_id, venue_id) VALUES (?, ?)').run(user.user_id, venue.venue_id);
  // Waitlist (FP-51): a student who is now inside no longer waits for this venue.
  db.prepare(`UPDATE waitlist_entries SET status = 'done', ended_at = datetime('now', 'localtime')
    WHERE user_id = ? AND venue_id = ? AND status IN ('waiting', 'held')`).run(user.user_id, venue.venue_id);
  // Now inside: a hold this student has elsewhere goes back to waiting, and a student
  // who just used their 3rd check-in leaves the other queues.
  refreshHolds(now);
  return { visit: getVisit(info.lastInsertRowid) };
});

// Check a student in to a venue. Returns { visit } on success, or { error } with
// 'unknown-student', 'unknown-venue', 'closed', 'already-inside', 'daily-limit', 'full'
// or 'reserved' (the free places are held for waitlisted students, FP-53). No visit is
// saved on error; expired holds are still passed on (holdsChanged).
// Last place (FP-25, S6): `immediate` takes the write lock before the capacity is read.
// A second check-in from another connection waits for that lock, then reads the new
// count and gets 'full'. With an ordinary (deferred) transaction it would read the old
// count and then fail with SQLITE_BUSY, a 500 page for the staff.
// test/concurrency.test.js checks this with real parallel connections.
function checkIn(username, venueId, now = clock.now()) {
  const result = checkInTransaction.immediate(username, venueId, now);
  // After the commit: push the new headcount to open dashboards (FP-23).
  if (result.visit || result.holdsChanged) notifyVenuesChanged();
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
  // Held places (FP-53): the freed place is held for the first student in line.
  refreshHolds(now);
  return { visit: getVisit(visitId) };
});

// Serialize competing staff requests. Both writes commit together; failures
// roll back both, and a repeated request cannot decrement the count again.
// Closed venues still allow people to leave.
function checkOut(visitId, now = clock.now()) {
  const result = checkOutTransaction.immediate(visitId, now);
  if (result.visit) notifyVenuesChanged();
  return result;
}

module.exports = {
  DAILY_CHECK_IN_LIMIT,
  OVERSTAY_MINUTES,
  formatStayDuration,
  listStudents,
  listOpenVisits,
  getVisit,
  checkIn,
  checkOut,
};
