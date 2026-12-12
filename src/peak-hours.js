const express = require('express');
const { db } = require('./db');

const router = express.Router();
const weekdays = ['週一', '週二', '週三', '週四', '週五', '週六', '週日'];

function averageHeadcounts(venueId) {
  // Count person-seconds in each hour, including hours with zero visits.
  return db.prepare(`
    WITH RECURSIVE bounds AS (
      SELECT datetime(MIN(entered_at), 'start of day') AS first_hour,
             datetime(MAX(left_at), '-1 second', 'start of day', '+1 day') AS end_at
      FROM peak_hour_demo_visits WHERE venue_id = ?
    ), hours(start_at, end_at) AS (
      SELECT first_hour, datetime(first_hour, '+1 hour') FROM bounds WHERE first_hour IS NOT NULL
      UNION ALL
      SELECT hours.end_at, datetime(hours.end_at, '+1 hour') FROM hours, bounds
      WHERE hours.end_at < bounds.end_at
    ), totals AS (
      SELECT start_at, COALESCE(SUM(
        unixepoch(MIN(v.left_at, hours.end_at)) - unixepoch(MAX(v.entered_at, hours.start_at))
      ), 0) / 3600.0 AS headcount
      FROM hours LEFT JOIN peak_hour_demo_visits v ON v.venue_id = ?
        AND v.entered_at < hours.end_at AND v.left_at > hours.start_at
      GROUP BY start_at
    )
    SELECT (CAST(strftime('%w', start_at) AS INTEGER) + 6) % 7 AS weekday,
           strftime('%H:00', start_at) AS hour, AVG(headcount) AS average,
           date(first_hour) AS sample_start, date(end_at, '-1 day') AS sample_end
    FROM totals, bounds GROUP BY weekday, hour ORDER BY hour, weekday
  `).all(venueId, venueId);
}

router.get('/', (req, res) => {
  const venues = db.prepare('SELECT venue_id, name, capacity FROM venues ORDER BY venue_id').all();
  const venue = venues.find(item => String(item.venue_id) === req.query.venue) ?? venues[0];
  const cells = venue ? averageHeadcounts(venue.venue_id).map(cell => ({
    ...cell, value: Math.round(cell.average * 10) / 10,
  })) : [];
  const hours = new Map();
  for (const cell of cells) {
    // Use the standard venue capacity to keep the colour scale stable over time.
    const ratio = cell.average / venue.capacity;
    const band = ratio >= 0.6 ? 'high' : ratio >= 0.3 ? 'medium' : ratio > 0 ? 'low' : 'zero';
    if (!hours.has(cell.hour)) hours.set(cell.hour, { label: cell.hour, cells: Array(weekdays.length).fill(null) });
    hours.get(cell.hour).cells[cell.weekday] = { value: cell.value, band };
  }
  const peaks = cells.filter(cell => cell.average > 0)
    .sort((a, b) => b.average - a.average || a.weekday - b.weekday || a.hour.localeCompare(b.hour))
    .slice(0, 3)
    .map(cell => ({
      weekday: weekdays[cell.weekday],
      from: cell.hour,
      to: String(Number(cell.hour.slice(0, 2)) + 1).padStart(2, '0') + ':00',
      average: cell.value,
    }));

  res.render('staff/peak-hours', {
    title: '尖峰人潮圖', venues, venue, weekdays, hours: [...hours.values()], peaks,
    sample: cells[0],
  });
});

module.exports = { router, averageHeadcounts };
