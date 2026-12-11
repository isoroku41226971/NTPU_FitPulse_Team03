const { db } = require('./db');
const { displayTaipeiMinute } = require('./taipei-time');
const { refreshHolds } = require('./holds');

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

// Both setters also update held places (FP-53) in the same transaction: reopening a
// venue or raising its temporary capacity frees places for the waitlist, and closing
// it puts current holds back to waiting.
const setAvailabilityTransaction = db.transaction((id, value) => {
  const changes = db.prepare(`
    UPDATE venues SET availability_changed_at = CASE WHEN availability <> ? THEN ? ELSE availability_changed_at END,
      availability = ? WHERE venue_id = ?
  `).run(value, Date.now(), value, id).changes;
  if (changes) refreshHolds();
  return changes;
});
const setAvailability = (id, value) => setAvailabilityTransaction.immediate(id, value);

const setTemporaryCapacityTransaction = db.transaction((id, limit) => {
  const changes = db.prepare(`
    UPDATE venues SET temporary_capacity = ?
    WHERE venue_id = ? AND (? IS NULL OR ? <= capacity)
  `).run(limit, id, limit, limit).changes;
  if (changes) refreshHolds();
  return changes;
});
const setTemporaryCapacity = (id, limit) => setTemporaryCapacityTransaction.immediate(id, limit);

function listVenues() {
  return db.prepare(`
    SELECT v.venue_id, v.name, v.capacity AS standard_capacity,
           COALESCE(v.temporary_capacity, v.capacity) AS capacity,
           v.current_count, v.availability, v.temporary_capacity, v.availability_changed_at,
           a.message AS announcement, a.expires_at AS announcement_expires_at,
           (SELECT COUNT(*) FROM waitlist_entries w
             WHERE w.venue_id = v.venue_id AND w.status IN ('waiting', 'held')) AS waitlist_count,
           (SELECT COUNT(*) FROM waitlist_entries w
             WHERE w.venue_id = v.venue_id AND w.status = 'held') AS held_count
    FROM venues v LEFT JOIN venue_announcements a
      ON a.venue_id = v.venue_id AND a.expires_at > ?
    ORDER BY v.venue_id
  `).all(Date.now()).map(venue => {
    // Held places (FP-53) are not free: only the waitlisted student can use them, so
    // they count as taken for the colour, the label and admission.
    const taken = venue.current_count + venue.held_count;
    // Compare exact occupancy before rounding any display values.
    const ratio = taken / venue.capacity;
    const crowd = ratio >= 0.9 ? 'red' : ratio >= 0.6 ? 'yellow' : 'green';
    const canEnter = venue.availability === '開放中' && taken < venue.capacity;
    // Waitlist (FP-51): only an open venue with no free place can be waited for.
    const canJoinWaitlist = venue.availability === '開放中' && taken >= venue.capacity;
    const admission = venue.availability === '開放中'
      ? (canEnter ? '開放中 · 可入場' : venue.current_count < venue.capacity ? '開放中 · 名額保留給候補' : '開放中 · 已滿')
      : venue.availability;
    const held_label = venue.held_count ? `${venue.held_count} 個名額保留給候補中` : '';
    const label = taken >= venue.capacity
      ? (venue.current_count >= venue.capacity ? '已達容量上限' : '名額保留給候補')
      : { green: '空間充裕', yellow: '較為擁擠', red: '接近滿額' }[crowd];
    const changedAt = venue.availability_changed_at;
    return { ...venue, canEnter, canJoinWaitlist, admission, held_label, crowd, label,
      availability_changed_label: changedAt === null ? null : displayTaipeiMinute(changedAt) };
  });
}

module.exports = { seedVenues, listVenues, availabilityOptions, setAvailability, setTemporaryCapacity };
