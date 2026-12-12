// Waitlist (FP-51, S7): a student can join a venue's waitlist when it is full.
// Rules (docs/design.md): only an open venue that is full, once per venue, and not
// while the student is already inside that venue. The queue order is entry_id.
// S8 adds the held place for the first in line; the 'held' status and held_until
// column already exist for that.
const express = require('express');
const { db } = require('./db');
const { listVenues } = require('./venues');
const { publicBulletins } = require('./bulletins');
const { notifyVenuesChanged } = require('./live');

const ACTIVE = "status IN ('waiting', 'held')";

// Position in the queue, counting from 1, for every venue the student waits for.
function myWaitlist(userId) {
  return db.prepare(`
    SELECT w.venue_id, n.name AS venue_name,
           (SELECT COUNT(*) FROM waitlist_entries o
             WHERE o.venue_id = w.venue_id AND o.${ACTIVE} AND o.entry_id <= w.entry_id) AS position
    FROM waitlist_entries w JOIN venues n ON n.venue_id = w.venue_id
    WHERE w.user_id = ? AND w.${ACTIVE}
    ORDER BY w.venue_id
  `).all(userId);
}

// One write transaction: the checks and the insert see the same counts, so two
// students joining at once both get a place in the queue, in order.
const joinTransaction = db.transaction((userId, venueId) => {
  const venue = db.prepare(`
    SELECT venue_id, name, COALESCE(temporary_capacity, capacity) AS capacity, current_count, availability
    FROM venues WHERE venue_id = ?
  `).get(venueId);
  if (!venue) return { error: 'unknown-venue' };
  if (venue.availability !== '開放中') return { error: 'closed', venue };
  if (venue.current_count < venue.capacity) return { error: 'not-full', venue };

  const inside = db.prepare('SELECT 1 FROM visits WHERE user_id = ? AND venue_id = ? AND checked_out_at IS NULL')
    .get(userId, venueId);
  if (inside) return { error: 'inside', venue };

  const waiting = db.prepare(`SELECT 1 FROM waitlist_entries WHERE user_id = ? AND venue_id = ? AND ${ACTIVE}`)
    .get(userId, venueId);
  if (waiting) return { error: 'already-waiting', venue };

  db.prepare('INSERT INTO waitlist_entries (venue_id, user_id) VALUES (?, ?)').run(venueId, userId);
  const { position } = myWaitlist(userId).find(entry => entry.venue_id === venueId);
  return { venue, position };
});

// Join a venue's waitlist. Returns { venue, position } or { error } with
// 'unknown-venue', 'closed', 'not-full', 'inside' or 'already-waiting'.
function joinWaitlist(userId, venueId) {
  const result = joinTransaction.immediate(userId, venueId);
  if (!result.error) notifyVenuesChanged(); // the dashboard shows the waitlist length
  return result;
}

// Leave a venue's waitlist. Returns true when there was an entry to cancel.
function cancelWaitlist(userId, venueId) {
  const { changes } = db.prepare(`
    UPDATE waitlist_entries SET status = 'cancelled', ended_at = datetime('now', 'localtime')
    WHERE user_id = ? AND venue_id = ? AND ${ACTIVE}
  `).run(userId, venueId);
  if (changes) notifyVenuesChanged();
  return changes > 0;
}

// The public dashboard. A logged-in student also sees their own queue positions.
function renderDashboard(req, res, { status = 200, message = null, error = null } = {}) {
  const student = req.user?.role === 'student';
  res.status(status).render('index', {
    title: '各場地人數看板',
    venues: listVenues(),
    bulletins: publicBulletins(),
    student,
    waitlist: student ? myWaitlist(req.user.userId) : [],
    message,
    error,
  });
}

const errorMessages = {
  'unknown-venue': '請選擇有效的場地。',
  closed: venue => `${venue.name}目前${venue.availability}，暫停入場，不能加入候補。`,
  'not-full': venue => `${venue.name}還有空位，請直接到櫃台 check-in，不需要候補。`,
  inside: venue => `你已經在${venue.name}裡面，不需要候補。`,
  'already-waiting': venue => `你已經在${venue.name}的候補名單中。`,
};

const router = express.Router();

// Students only: visitors go to the login page, staff get 403 (same as /reports).
router.use((req, res, next) => {
  if (!req.user) return res.redirect('/login');
  if (req.user.role !== 'student') return res.sendStatus(403);
  next();
});

const parseId = value => (/^[1-9]\d*$/.test(String(value ?? '')) ? Number(value) : null);

router.post('/', (req, res) => {
  const venueId = parseId(req.body?.venue_id);
  const result = venueId ? joinWaitlist(req.user.userId, venueId) : { error: 'unknown-venue' };
  if (result.error) {
    const text = errorMessages[result.error];
    return renderDashboard(req, res, {
      status: result.error === 'unknown-venue' ? 400 : 409,
      error: typeof text === 'function' ? text(result.venue) : text,
    });
  }
  res.redirect(303, '/?waitlist_joined=' + venueId);
});

router.post('/cancel', (req, res) => {
  const venueId = parseId(req.body?.venue_id);
  if (!venueId || !cancelWaitlist(req.user.userId, venueId)) {
    return renderDashboard(req, res, { status: 409, error: '你不在這個場地的候補名單中。' });
  }
  res.redirect(303, '/?waitlist_cancelled=' + venueId);
});

// The dashboard script asks for fresh positions after every live update, because
// the public SSE message carries only the waitlist length, not who is in it.
router.get('/mine', (req, res) => {
  res.json({ entries: myWaitlist(req.user.userId) });
});

// Message after the redirect from POST /waitlist or POST /waitlist/cancel.
function dashboardMessage(req) {
  const joined = parseId(req.query.waitlist_joined);
  const cancelled = parseId(req.query.waitlist_cancelled);
  if (req.user?.role !== 'student' || (!joined && !cancelled)) return null;
  if (joined) {
    const entry = myWaitlist(req.user.userId).find(e => e.venue_id === joined);
    // The position itself is shown on the venue card, which keeps it up to date.
    return entry ? `已加入${entry.venue_name}的候補，你的排位顯示在場地卡片上。` : null;
  }
  const venue = listVenues().find(v => v.venue_id === cancelled);
  return venue ? `已取消${venue.name}的候補。` : null;
}

module.exports = { router, joinWaitlist, cancelWaitlist, myWaitlist, renderDashboard, dashboardMessage };
