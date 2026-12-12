// Fair use (S9): each student can check in at most 3 times per day, across all venues.
// Every successful check-in counts, so a check-out gives nothing back.
// Shared by check-in (src/visits.js), the waitlist (src/waitlist.js) and held places
// (src/holds.js), so all three use the same count.
const { db } = require('./db');

const DAILY_CHECK_IN_LIMIT = 3;

// "Today" is the server's local date, the same clock that fills checked_in_at,
// so the count starts again at local midnight.
function checkInsToday(userId) {
  return db.prepare(`SELECT COUNT(*) AS used FROM visits
    WHERE user_id = ? AND date(checked_in_at) = date('now', 'localtime')`).get(userId).used;
}

const atDailyLimit = userId => checkInsToday(userId) >= DAILY_CHECK_IN_LIMIT;

module.exports = { DAILY_CHECK_IN_LIMIT, checkInsToday, atDailyLimit };
