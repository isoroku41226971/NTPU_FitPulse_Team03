const { db } = require('../src/db');
const { taipeiMinute } = require('../src/taipei-time');
const { seedVenues } = require('../src/venues');

const weekFactors = [0.90, 1.04, 1, 1.07];
const weekdayFactors = [0.86, 0.93, 0.88, 0.98, 0.89, 0.72, 0.58];
const hourlyFactors = [0.07, 0.14, 0.24, 0.32, 0.40, 0.38, 0.30, 0.30, 0.39, 0.55, 0.78, 0.92, 0.70, 0.38, 0.16];

function seedPeakHours(now = Date.now()) {
  seedVenues();
  // Use a UTC Date as a calendar for Taipei wall times. Start four Mondays back.
  const day = new Date(taipeiMinute(now).slice(0, 10) + 'T00:00:00Z');
  const daysSinceMonday = (day.getUTCDay() + 6) % 7;
  day.setUTCDate(day.getUTCDate() - daysSinceMonday - 28);

  const venues = db.prepare('SELECT venue_id, capacity FROM venues ORDER BY venue_id').all();
  const insert = db.prepare('INSERT INTO peak_hour_demo_visits VALUES (?, ?, ?)');
  return db.transaction(() => {
    db.exec('DELETE FROM peak_hour_demo_visits');
    let total = 0;
    for (const week of weekFactors) {
      for (const weekday of weekdayFactors) {
        const date = day.toISOString().slice(0, 10);
        for (const { venue_id, capacity } of venues) {
          const firstHour = venue_id === 2 ? 8 : 7;
          hourlyFactors.forEach((hourFactor, offset) => {
            const count = Math.round(capacity * week * weekday * hourFactor);
            const hour = firstHour + offset;
            const enteredAt = `${date} ${String(hour).padStart(2, '0')}:00:00`;
            const leftAt = `${date} ${String(hour + 1).padStart(2, '0')}:00:00`;
            for (let person = 0; person < count; person++) insert.run(venue_id, enteredAt, leftAt);
            total += count;
          });
        }
        day.setUTCDate(day.getUTCDate() + 1);
      }
    }
    return total;
  }).immediate();
}

if (require.main === module) {
  console.log(`Seeded ${seedPeakHours()} fictional peak-hour visits.`);
  db.close();
}

module.exports = { seedPeakHours };
