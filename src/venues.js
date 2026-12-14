const { db } = require('./db');
const { displayTaipeiMinute, taipeiMinute } = require('./taipei-time');
const { refreshHolds } = require('./holds');
const { textFor, venueName } = require('./i18n');

function seedVenues() {
  const insert = db.prepare(`
    INSERT INTO venues (venue_id, name, capacity) VALUES (?, ?, ?)
    ON CONFLICT(venue_id) DO NOTHING
  `);
  db.transaction(() => {
    for (const row of [[1, '重訓室', 30], [2, '羽球場', 24], [3, '桌球室', 16], [4, '排球場', 12]]) {
      insert.run(...row);
    }
  })();
}

const availabilityOptions = ['開放中', '課程使用中', '維護中'];
const closedAvailabilityOptions = ['課程使用中', '維護中'];
const CLOSURE_NOTICE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const REOPEN_NOTICE_TTL_MS = 3 * 24 * 60 * 60 * 1000;

function applyScheduledClosures(now) {
  const changes = db.prepare(`
    UPDATE venues AS v
    SET availability = s.availability, availability_changed_at = s.starts_at,
        closure_reason = s.reason, closure_until = s.ends_at,
        temporary_capacity = NULL, temporary_capacity_until = NULL, temporary_capacity_reason = NULL
    FROM venue_closure_schedules s
    WHERE v.venue_id = s.venue_id AND v.availability = '開放中'
      AND s.starts_at <= ? AND s.ends_at > ?
  `).run(now, now).changes;
  db.prepare('DELETE FROM venue_closure_schedules WHERE starts_at <= ?').run(now);
  return changes;
}

function scheduleVenueClosure(id, { availability, reason, startsAt, endsAt }) {
  return db.prepare(`
    INSERT INTO venue_closure_schedules (venue_id, availability, reason, starts_at, ends_at)
    SELECT venue_id, ?, ?, ?, ? FROM venues WHERE venue_id = ? AND availability = '開放中'
    ON CONFLICT(venue_id) DO UPDATE SET availability = excluded.availability,
      reason = excluded.reason, starts_at = excluded.starts_at, ends_at = excluded.ends_at
  `).run(availability, reason, startsAt, endsAt, id).changes > 0;
}

function listVenueClosureSchedules() {
  return db.prepare(`
    SELECT s.*, v.name FROM venue_closure_schedules s JOIN venues v USING (venue_id)
    WHERE v.availability = '開放中' ORDER BY s.starts_at, s.venue_id
  `).all();
}

function nextVenueClosureScheduleEvent(now) {
  return db.prepare(`
    SELECT MIN(CASE WHEN starts_at > ? THEN starts_at - ? ELSE starts_at END) AS next_at
    FROM venue_closure_schedules WHERE starts_at > ?
  `).get(now + CLOSURE_NOTICE_WINDOW_MS, CLOSURE_NOTICE_WINDOW_MS, now).next_at ?? Infinity;
}

function cancelVenueClosureSchedule(id) {
  db.prepare('DELETE FROM venue_closure_schedules WHERE venue_id = ?').run(id);
}

const syncVenueClosuresTransaction = db.transaction(now => {
  const changes = db.prepare(`
    UPDATE venues
    SET availability = '開放中', availability_changed_at = closure_until,
        closure_reason = NULL, closure_until = NULL
    WHERE closure_until <= ? AND availability <> '開放中'
  `).run(now).changes + applyScheduledClosures(now);
  if (changes) refreshHolds();
  return changes > 0;
});
const syncVenueClosures = (now = Date.now()) => syncVenueClosuresTransaction.immediate(now);

const expireTemporaryCapacitiesTransaction = db.transaction(now => {
  const changes = db.prepare(`
    UPDATE venues
    SET temporary_capacity = NULL,
        temporary_capacity_until = NULL,
        temporary_capacity_reason = NULL
    WHERE temporary_capacity IS NOT NULL
      AND temporary_capacity_until IS NOT NULL
      AND temporary_capacity_until <= ?
  `).run(now).changes;
  if (changes) refreshHolds();
  return changes > 0;
});
const expireTemporaryCapacities = (now = Date.now()) => expireTemporaryCapacitiesTransaction.immediate(now);

// Every change to a venue's status or capacity also updates held places (FP-53) in
// the same transaction: reopening a venue or raising its capacity frees places for
// the waitlist, and closing it puts current holds back to waiting.
const setAvailabilityTransaction = db.transaction((id, value) => {
  const changes = db.prepare(`
    UPDATE venues SET availability_changed_at = CASE WHEN availability <> ? THEN ? ELSE availability_changed_at END,
      closure_reason = CASE WHEN availability <> ? THEN NULL ELSE closure_reason END,
      closure_until = CASE WHEN availability <> ? THEN NULL ELSE closure_until END,
      reopened_notice_until = CASE WHEN ? <> '開放中' THEN NULL ELSE reopened_notice_until END,
      availability = ? WHERE venue_id = ?
  `).run(value, Date.now(), value, value, value, value, id).changes;
  if (changes) refreshHolds();
  return changes;
});
const setAvailability = (id, value) => setAvailabilityTransaction.immediate(id, value);

const closeAllOpenVenuesTransaction = db.transaction(() => {
  const changes = db.prepare(`
    UPDATE venues
    SET availability_changed_at = ?,
        reopened_notice_until = NULL,
        availability = '維護中'
    WHERE availability = '開放中'
  `).run(Date.now()).changes;
  if (changes) refreshHolds();
  return changes;
});
const closeAllOpenVenues = () => closeAllOpenVenuesTransaction.immediate();

const setTemporaryCapacityTransaction = db.transaction((id, limit, options = {}) => {
  const until = limit === null ? null : (options.until ?? null);
  const reason = limit === null ? null : (options.reason || null);
  const changes = db.prepare(`
    UPDATE venues
    SET temporary_capacity = ?,
        temporary_capacity_until = ?,
        temporary_capacity_reason = ?,
        reopened_notice_until = CASE WHEN ? IS NOT NULL THEN NULL ELSE reopened_notice_until END
    WHERE venue_id = ? AND (? IS NULL OR ? <= capacity)
  `).run(limit, until, reason, limit, id, limit, limit).changes;
  if (changes) refreshHolds();
  return changes;
});
const setTemporaryCapacity = (id, limit, options) => setTemporaryCapacityTransaction.immediate(id, limit, options);

function writeVenueStatus(id, { mode, closedReason = null, temporaryCapacity = null, reason = '', until = null }) {
  const now = Date.now();
  if (mode === 'open') {
    return db.prepare(`
      UPDATE venues
      SET availability_changed_at = CASE WHEN availability <> '開放中' THEN ? ELSE availability_changed_at END,
          availability = '開放中',
          closure_reason = NULL,
          closure_until = NULL,
          temporary_capacity = NULL,
          temporary_capacity_until = NULL,
          temporary_capacity_reason = NULL,
          reopened_notice_until = ?
      WHERE venue_id = ?
    `).run(now, now + REOPEN_NOTICE_TTL_MS, id).changes;
  }
  if (mode === 'closed') {
    if (!closedAvailabilityOptions.includes(closedReason)) return 0;
    return db.prepare(`
      UPDATE venues
      SET availability_changed_at = CASE WHEN availability <> ? THEN ? ELSE availability_changed_at END,
          availability = ?,
          closure_reason = ?,
          closure_until = ?,
          temporary_capacity = NULL,
          temporary_capacity_until = NULL,
          temporary_capacity_reason = NULL,
          reopened_notice_until = NULL
      WHERE venue_id = ?
    `).run(closedReason, now, closedReason, reason, until, id).changes;
  }
  if (mode === 'reduced') {
    return db.prepare(`
      UPDATE venues
      SET availability_changed_at = CASE WHEN availability <> '開放中' THEN ? ELSE availability_changed_at END,
          availability = '開放中',
          closure_reason = NULL,
          closure_until = NULL,
          temporary_capacity = ?,
          temporary_capacity_until = ?,
          temporary_capacity_reason = ?,
          reopened_notice_until = NULL
      WHERE venue_id = ? AND ? <= capacity
    `).run(now, temporaryCapacity, until ?? null, reason || null, id, temporaryCapacity).changes;
  }
  return 0;
}

const setVenueStatusTransaction = db.transaction((id, options) => {
  const changes = writeVenueStatus(id, options);
  if (changes) {
    cancelVenueClosureSchedule(id);
    refreshHolds();
  }
  return changes;
});
const setVenueStatus = (id, options) => setVenueStatusTransaction.immediate(id, options);

// Expected reopening (S23): same Taipei day shows only the time.
function reopenLabel(reopenAt, now, lang = 'zh') {
  const target = taipeiMinute(reopenAt);
  const sameDay = target.slice(0, 10) === taipeiMinute(now).slice(0, 10);
  const when = sameDay ? target.slice(11) : `${target.slice(5, 7)}/${target.slice(8, 10)} ${target.slice(11)}`;
  return textFor(lang).reopen(when);
}

// `lang` (FP-105) picks the language of the labels and venue names; Chinese by default.
function listVenues(now = Date.now(), lang = 'zh') {
  const words = textFor(lang);
  syncVenueClosures(now);
  expireTemporaryCapacities(now);
  // A paused venue reopens at the end time staff set on its status (FP-84) or, if none,
  // when a closure bulletin covering now ends (S23).
  const reopenings = new Map(db.prepare(`
    SELECT venue_id, MAX(ends_at) AS reopen_at FROM dashboard_bulletins
    WHERE kind = 'closure' AND withdrawn_at IS NULL AND starts_at <= ? AND ends_at > ?
    GROUP BY venue_id
  `).all(now, now).map(row => [row.venue_id, row.reopen_at]));
  return db.prepare(`
    SELECT v.venue_id, v.name, v.capacity AS standard_capacity,
           COALESCE(v.temporary_capacity, v.capacity) AS capacity,
           v.current_count, v.availability, v.temporary_capacity,
           v.temporary_capacity_until, v.temporary_capacity_reason,
           v.availability_changed_at, v.closure_reason, v.closure_until, v.reopened_notice_until,
           a.message AS announcement, a.expires_at AS announcement_expires_at,
           (SELECT COUNT(*) FROM waitlist_entries w
             WHERE w.venue_id = v.venue_id AND w.status IN ('waiting', 'held')) AS waitlist_count,
           (SELECT COUNT(*) FROM waitlist_entries w
             WHERE w.venue_id = v.venue_id AND w.status = 'held') AS held_count
    FROM venues v LEFT JOIN venue_announcements a
      ON a.venue_id = v.venue_id AND a.expires_at > ?
    ORDER BY v.venue_id
  `).all(now).map(venue => {
    // Held places (FP-53) are not free: only the waitlisted student can use them, so
    // they count as taken for the colour, the label and admission.
    const taken = venue.current_count + venue.held_count;
    // Compare exact occupancy before rounding any display values.
    const ratio = taken / venue.capacity;
    const crowd = ratio >= 0.9 ? 'red' : ratio >= 0.6 ? 'yellow' : 'green';
    const closed = venue.availability !== '開放中';
    const reduced = !closed && venue.temporary_capacity !== null;
    const displayStatus = closed ? (venue.availability === '維護中' ? 'maintenance' : 'closed') : (reduced ? 'reduced' : 'open');
    const canEnter = !closed && taken < venue.capacity;
    // Waitlist (FP-51): only an open venue with no free place can be waited for.
    const canJoinWaitlist = !closed && taken >= venue.capacity;
    const admission = closed
      ? words.admissionClosed(displayStatus === 'maintenance', Boolean(venue.closure_reason))
      : words.admissionOpen(words.openStatus(reduced),
        canEnter ? 'enter' : venue.current_count < venue.capacity ? 'held' : 'full');
    const held_label = venue.held_count ? words.heldLabel(venue.held_count) : '';
    const label = words.crowdLabel(closed ? 'closed' : taken >= venue.capacity
      ? (venue.current_count >= venue.capacity ? 'full' : 'held')
      : crowd);
    const changedAt = venue.availability_changed_at;
    const untilLabel = venue.temporary_capacity_until ? displayTaipeiMinute(venue.temporary_capacity_until) : null;
    let maintenanceLabel = null;
    if (venue.temporary_capacity !== null && (venue.temporary_capacity_reason || untilLabel)) {
      maintenanceLabel = words.reducedCapacity(venue.temporary_capacity, venue.temporary_capacity_reason, untilLabel);
    }
    const reopenAt = closed ? (venue.closure_until ?? reopenings.get(venue.venue_id) ?? null) : null;
    return { ...venue, name: venueName(venue.name, lang), canEnter, canJoinWaitlist, admission, held_label, crowd, label,
      display_status: displayStatus,
      reopen_at: reopenAt,
      reopen_label: reopenAt === null ? null : reopenLabel(reopenAt, now, lang),
      temporary_capacity_until_label: untilLabel,
      temporary_capacity_label: maintenanceLabel,
      availability_changed_label: changedAt === null ? null : displayTaipeiMinute(changedAt) };
  });
}

module.exports = {
  seedVenues,
  listVenues,
  availabilityOptions,
  closedAvailabilityOptions,
  setAvailability,
  setTemporaryCapacity,
  setVenueStatus,
  syncVenueClosures,
  scheduleVenueClosure,
  listVenueClosureSchedules,
  nextVenueClosureScheduleEvent,
  CLOSURE_NOTICE_WINDOW_MS,
  REOPEN_NOTICE_TTL_MS,
  expireTemporaryCapacities,
  closeAllOpenVenues,
};
