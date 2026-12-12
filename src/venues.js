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

function setAvailability(id, value) {
  return db.prepare(`
    UPDATE venues SET availability_changed_at = CASE WHEN availability <> ? THEN ? ELSE availability_changed_at END,
      availability = ? WHERE venue_id = ?
  `).run(value, Date.now(), value, id).changes;
}

function setTemporaryCapacity(id, limit) {
  return db.prepare(`
    UPDATE venues SET temporary_capacity = ?
    WHERE venue_id = ? AND (? IS NULL OR ? <= capacity)
  `).run(limit, id, limit, limit).changes;
}

function listVenues() {
  return db.prepare(`
    SELECT v.venue_id, v.name, v.capacity AS standard_capacity,
           COALESCE(v.temporary_capacity, v.capacity) AS capacity,
           v.current_count, v.availability, v.temporary_capacity, v.availability_changed_at,
           a.message AS announcement, a.expires_at AS announcement_expires_at,
           (SELECT COUNT(*) FROM waitlist_entries w
             WHERE w.venue_id = v.venue_id AND w.status IN ('waiting', 'held')) AS waitlist_count
    FROM venues v LEFT JOIN venue_announcements a
      ON a.venue_id = v.venue_id AND a.expires_at > ?
    ORDER BY v.venue_id
  `).all(Date.now()).map(venue => {
    // Compare exact occupancy before rounding any display values.
    const ratio = venue.current_count / venue.capacity;
    const crowd = ratio >= 0.9 ? 'red' : ratio >= 0.6 ? 'yellow' : 'green';
    const canEnter = venue.availability === '開放中' && venue.current_count < venue.capacity;
    // Waitlist (FP-51): only an open venue that is full can be waited for.
    const canJoinWaitlist = venue.availability === '開放中' && venue.current_count >= venue.capacity;
    const admission = venue.availability === '開放中'
      ? (canEnter ? '開放中 · 可入場' : '開放中 · 已滿')
      : venue.availability;
    const label = venue.current_count >= venue.capacity
      ? '已達容量上限'
      : { green: '空間充裕', yellow: '較為擁擠', red: '接近滿額' }[crowd];
    const changedAt = venue.availability_changed_at;
    return { ...venue, canEnter, canJoinWaitlist, admission, crowd, label,
      availability_changed_label: changedAt === null ? null : displayTaipeiMinute(changedAt) };
  });
}

module.exports = { seedVenues, listVenues, availabilityOptions, setAvailability, setTemporaryCapacity };
