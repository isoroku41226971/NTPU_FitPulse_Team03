const express = require('express');
const { db } = require('./db');

const router = express.Router();

function dailyUsage(date) {
  // Visit timestamps already use the server's local date and time.
  // Carry visitors across midnight and combine arrivals/departures at the same second.
  return db.prepare(`
    WITH bounds AS (
      SELECT datetime(?) AS start_at, datetime(?, '+1 day') AS end_at
    ), entries AS (
      SELECT venue_id, COUNT(*) AS total
      FROM visits, bounds WHERE checked_in_at >= start_at AND checked_in_at < end_at
      GROUP BY venue_id
    ), events AS (
      SELECT venue_id, start_at AS time, 1 AS change FROM visits, bounds
      WHERE checked_in_at < start_at AND (checked_out_at IS NULL OR checked_out_at > start_at)
      UNION ALL
      SELECT venue_id, checked_in_at, 1 FROM visits, bounds
      WHERE checked_in_at >= start_at AND checked_in_at < end_at
      UNION ALL
      SELECT venue_id, checked_out_at, -1 FROM visits, bounds
      WHERE checked_out_at < end_at AND
        (checked_out_at > start_at OR (checked_out_at = start_at AND checked_in_at = start_at))
    ), deltas AS (
      SELECT venue_id, time, SUM(change) AS change FROM events GROUP BY venue_id, time
    ), occupancy AS (
      SELECT venue_id, SUM(change) OVER (PARTITION BY venue_id ORDER BY time) AS count FROM deltas
    ), peaks AS (
      SELECT venue_id, MAX(count) AS peak FROM occupancy GROUP BY venue_id
    ), status_intervals AS (
      SELECT venue_id, availability, changed_at,
             LEAD(changed_at, 1, datetime('now', 'localtime'))
               OVER (PARTITION BY venue_id ORDER BY changed_at, event_id) AS until_at
      FROM venue_availability_history
    ), closures AS (
      SELECT venue_id, SUM(unixepoch(MIN(until_at, end_at)) - unixepoch(MAX(changed_at, start_at))) AS seconds
      FROM status_intervals, bounds WHERE availability <> '開放中'
        AND changed_at < end_at AND until_at > start_at
      GROUP BY venue_id
    )
    SELECT venues.name, COALESCE(entries.total, 0) AS total, COALESCE(peaks.peak, 0) AS peak,
           COALESCE(closures.seconds, 0) AS closed_seconds
    FROM venues LEFT JOIN entries USING (venue_id) LEFT JOIN peaks USING (venue_id)
                LEFT JOIN closures USING (venue_id)
    ORDER BY venues.venue_id
  `).all(date, date);
}

router.get('/', (req, res) => {
  const today = db.prepare("SELECT date('now', 'localtime') AS today").get().today;
  const date = req.query.date ?? today;
  const valid = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    db.prepare("SELECT date(?, '+0 days') AS day").get(date).day === date && date <= today;
  res.status(valid ? 200 : 400).render('staff/daily-usage', {
    title: '場地使用日報',
    date: valid ? date : today,
    today,
    error: valid ? null : '請選擇今天或過去的有效日期。',
    venues: valid ? dailyUsage(date) : [],
  });
});

module.exports = { router, dailyUsage };
