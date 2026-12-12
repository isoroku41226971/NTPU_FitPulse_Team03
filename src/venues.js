const { db } = require('./db');
const { displayTaipeiMinute } = require('./taipei-time');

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

function expireVenueClosures(now = Date.now()) {
  return db.prepare(`
    UPDATE venues
    SET availability = '開放中', availability_changed_at = closure_until,
        closure_reason = NULL, closure_until = NULL
    WHERE closure_until <= ? AND availability <> '開放中'
  `).run(now).changes > 0;
}

function expireTemporaryCapacities(now = Date.now()) {
  return db.prepare(`
    UPDATE venues
    SET temporary_capacity = NULL,
        temporary_capacity_until = NULL,
        temporary_capacity_reason = NULL
    WHERE temporary_capacity IS NOT NULL
      AND temporary_capacity_until IS NOT NULL
      AND temporary_capacity_until <= ?
  `).run(now).changes > 0;
}

function setAvailability(id, value) {
  return db.prepare(`
    UPDATE venues SET availability_changed_at = CASE WHEN availability <> ? THEN ? ELSE availability_changed_at END,
      closure_reason = CASE WHEN availability <> ? THEN NULL ELSE closure_reason END,
      closure_until = CASE WHEN availability <> ? THEN NULL ELSE closure_until END,
      availability = ? WHERE venue_id = ?
  `).run(value, Date.now(), value, value, value, id).changes;
}

function closeAllOpenVenues() {
  return db.prepare(`
    UPDATE venues
    SET availability_changed_at = ?,
        availability = '維護中'
    WHERE availability = '開放中'
  `).run(Date.now()).changes;
}

function setTemporaryCapacity(id, limit, options = {}) {
  const until = limit === null ? null : (options.until ?? null);
  const reason = limit === null ? null : (options.reason || null);
  return db.prepare(`
    UPDATE venues
    SET temporary_capacity = ?,
        temporary_capacity_until = ?,
        temporary_capacity_reason = ?
    WHERE venue_id = ? AND (? IS NULL OR ? <= capacity)
  `).run(limit, until, reason, id, limit, limit).changes;
}

function setVenueStatus(id, { mode, closedReason = null, temporaryCapacity = null, reason = '', until = null }) {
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
          temporary_capacity_reason = NULL
      WHERE venue_id = ?
    `).run(now, id).changes;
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
          temporary_capacity_reason = NULL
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
          temporary_capacity_reason = ?
      WHERE venue_id = ? AND ? <= capacity
    `).run(now, temporaryCapacity, until ?? null, reason || null, id, temporaryCapacity).changes;
  }
  return 0;
}

function listVenues(now = Date.now()) {
  expireVenueClosures(now);
  expireTemporaryCapacities(now);
  return db.prepare(`
    SELECT v.venue_id, v.name, v.capacity AS standard_capacity,
           COALESCE(v.temporary_capacity, v.capacity) AS capacity,
           v.current_count, v.availability, v.temporary_capacity,
           v.temporary_capacity_until, v.temporary_capacity_reason,
           v.availability_changed_at, v.closure_reason, v.closure_until,
           a.message AS announcement, a.expires_at AS announcement_expires_at
    FROM venues v LEFT JOIN venue_announcements a
      ON a.venue_id = v.venue_id AND a.expires_at > ?
    ORDER BY v.venue_id
  `).all(now).map(venue => {
    // Compare exact occupancy before rounding any display values.
    const ratio = venue.current_count / venue.capacity;
    const crowd = ratio >= 0.9 ? 'red' : ratio >= 0.6 ? 'yellow' : 'green';
    const closed = venue.availability !== '開放中';
    const reduced = !closed && venue.temporary_capacity !== null;
    const displayStatus = closed ? (venue.availability === '維護中' ? 'maintenance' : 'closed') : (reduced ? 'reduced' : 'open');
    const canEnter = !closed && venue.current_count < venue.capacity;
    const openStatus = reduced ? '維修縮減' : '開放中';
    const admission = closed
      ? (displayStatus === 'maintenance' ? '維護中 · 停止入場' : (venue.closure_reason ? '暫停開放' : '暫停開放 · 課程使用中'))
      : openStatus + (canEnter ? ' · 可入場' : ' · 已滿');
    const label = closed ? '暫停入場' : venue.current_count >= venue.capacity
      ? '已達容量上限'
      : { green: '空間充裕', yellow: '較為擁擠', red: '接近滿額' }[crowd];
    const changedAt = venue.availability_changed_at;
    const untilLabel = venue.temporary_capacity_until ? displayTaipeiMinute(venue.temporary_capacity_until) : null;
    let maintenanceLabel = null;
    if (venue.temporary_capacity !== null && (venue.temporary_capacity_reason || untilLabel)) {
      maintenanceLabel = `暫時降容至 ${venue.temporary_capacity} 人`;
      if (venue.temporary_capacity_reason) maintenanceLabel += `（${venue.temporary_capacity_reason}）`;
      if (untilLabel) maintenanceLabel += ` · 預計 ${untilLabel} 自動恢復`;
    }
    return { ...venue, canEnter, admission, crowd, label, display_status: displayStatus,
      reopen_at: venue.closure_until,
      reopen_label: venue.closure_until === null ? null : `預計 ${displayTaipeiMinute(venue.closure_until)} 恢復開放`,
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
  expireVenueClosures,
  expireTemporaryCapacities,
  closeAllOpenVenues,
};
