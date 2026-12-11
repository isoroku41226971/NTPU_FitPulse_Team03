const { db } = require('./db');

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
  return db.prepare('UPDATE venues SET availability = ? WHERE venue_id = ?').run(value, id).changes;
}

function listVenues() {
  return db.prepare('SELECT venue_id, name, capacity, current_count, availability FROM venues ORDER BY venue_id').all().map(venue => {
    // Compare exact occupancy before rounding any display values.
    const ratio = venue.current_count / venue.capacity;
    const crowd = ratio >= 0.9 ? 'red' : ratio >= 0.6 ? 'yellow' : 'green';
    let admission = venue.availability;
    if (admission === '開放中') admission = venue.current_count < venue.capacity ? '開放中 · 可入場' : '開放中 · 已滿';
    return { ...venue, admission, crowd, label: { green: '空間充裕', yellow: '較為擁擠', red: '接近滿額' }[crowd] };
  });
}

module.exports = { seedVenues, listVenues, availabilityOptions, setAvailability };
