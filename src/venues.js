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

function listVenues() {
  return db.prepare('SELECT venue_id, name, capacity, current_count FROM venues ORDER BY venue_id').all().map(venue => {
    // Compare exact occupancy before rounding any display values.
    const ratio = venue.current_count / venue.capacity;
    const crowd = ratio >= 0.9 ? 'red' : ratio >= 0.6 ? 'yellow' : 'green';
    return { ...venue, crowd, label: { green: '空間充裕', yellow: '較為擁擠', red: '接近滿額' }[crowd] };
  });
}

module.exports = { seedVenues, listVenues };
