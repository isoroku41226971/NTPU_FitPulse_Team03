// Waitlist (FP-51, S7): a student can join a venue's waitlist when it is full.
// Rules (docs/design.md): only an open venue with no free place, once per venue, not
// while the student is already inside that venue, and not after their 3rd check-in of
// the day (S9). The queue order is entry_id. Held places (S8) are in src/holds.js.
const express = require('express');
const { db } = require('./db');
const { listVenues } = require('./venues');
const { publicBulletins } = require('./bulletins');
const { notifyVenuesChanged } = require('./live');
const { atDailyLimit, DAILY_CHECK_IN_LIMIT } = require('./fair-use');
const { clock, refreshHolds, heldCount, timeLabel } = require('./holds');

const ACTIVE = "status IN ('waiting', 'held')";

// Position in the queue, counting from 1, for every venue the student waits for.
// A held entry (S8) also has its deadline: held_until and its label "21:40".
function myWaitlist(userId) {
  return db.prepare(`
    SELECT w.venue_id, n.name AS venue_name, w.status, w.held_until,
           (SELECT COUNT(*) FROM waitlist_entries o
             WHERE o.venue_id = w.venue_id AND o.${ACTIVE} AND o.entry_id <= w.entry_id) AS position
    FROM waitlist_entries w JOIN venues n ON n.venue_id = w.venue_id
    WHERE w.user_id = ? AND w.${ACTIVE}
    ORDER BY w.venue_id
  `).all(userId).map(entry => ({
    ...entry,
    held_until_label: entry.status === 'held' ? timeLabel(entry.held_until) : null,
  }));
}

// In-app notices (S8) for the student's own page, newest first: a place held for them,
// a hold that ran out in the last 30 minutes, or leaving a queue at the daily limit.
function myNotices(userId, now = clock.now()) {
  const held = myWaitlist(userId).filter(entry => entry.status === 'held').map(entry => ({
    venue_id: entry.venue_id,
    kind: 'held',
    text: `${entry.venue_name}的名額保留給你，請在 ${entry.held_until_label} 前到櫃台 check-in。`,
  }));
  const ended = db.prepare(`
    SELECT w.venue_id, n.name AS venue_name, w.status, w.held_until FROM waitlist_entries w
    JOIN venues n ON n.venue_id = w.venue_id
    WHERE w.user_id = ? AND ((w.status = 'expired' AND w.held_until > ?)
      OR (w.status = 'skipped' AND w.ended_at > datetime('now', 'localtime', '-30 minutes')))
    ORDER BY w.entry_id DESC
  `).all(userId, now - 30 * 60 * 1000).map(entry => ({
    venue_id: entry.venue_id,
    kind: entry.status,
    text: entry.status === 'expired'
      ? `${entry.venue_name}保留給你的名額已在 ${timeLabel(entry.held_until)} 過期，已讓給下一位。`
      : `你今天已 check-in ${DAILY_CHECK_IN_LIMIT} 次，已移出${entry.venue_name}的候補。`,
  }));
  return [...held, ...ended];
}

// Pass on expired holds before showing anything, and tell open dashboards (rule 4).
function refreshAndNotify() {
  if (refreshHolds()) notifyVenuesChanged();
}

// One write transaction: the checks and the insert see the same counts, so two
// students joining at once both get a place in the queue, in order.
const joinTransaction = db.transaction((userId, venueId) => {
  const holdsChanged = refreshHolds();
  const venue = db.prepare(`
    SELECT venue_id, name, COALESCE(temporary_capacity, capacity) AS capacity, current_count, availability
    FROM venues WHERE venue_id = ?
  `).get(venueId);
  if (!venue) return { error: 'unknown-venue', holdsChanged };
  if (venue.availability !== '開放中') return { error: 'closed', venue, holdsChanged };
  // A held place (S8) is not free for others, so they may wait for it.
  if (venue.current_count + heldCount(venueId) < venue.capacity) return { error: 'not-full', venue, holdsChanged };

  const inside = db.prepare('SELECT 1 FROM visits WHERE user_id = ? AND venue_id = ? AND checked_out_at IS NULL')
    .get(userId, venueId);
  if (inside) return { error: 'inside', venue, holdsChanged };

  const waiting = db.prepare(`SELECT 1 FROM waitlist_entries WHERE user_id = ? AND venue_id = ? AND ${ACTIVE}`)
    .get(userId, venueId);
  if (waiting) return { error: 'already-waiting', venue, holdsChanged };
  // S9: a student who cannot check in again today cannot use a place either.
  if (atDailyLimit(userId)) return { error: 'daily-limit', venue, holdsChanged };

  db.prepare('INSERT INTO waitlist_entries (venue_id, user_id) VALUES (?, ?)').run(venueId, userId);
  const { position } = myWaitlist(userId).find(entry => entry.venue_id === venueId);
  return { venue, position };
});

// Join a venue's waitlist. Returns { venue, position } or { error } with
// 'unknown-venue', 'closed', 'not-full', 'inside', 'already-waiting' or 'daily-limit'.
function joinWaitlist(userId, venueId) {
  const result = joinTransaction.immediate(userId, venueId);
  // The dashboard shows the waitlist length.
  if (!result.error || result.holdsChanged) notifyVenuesChanged();
  return result;
}

// Leaving a held place hands it to the next student in line (S8).
const cancelTransaction = db.transaction((userId, venueId) => {
  const { changes } = db.prepare(`
    UPDATE waitlist_entries SET status = 'cancelled', ended_at = datetime('now', 'localtime')
    WHERE user_id = ? AND venue_id = ? AND ${ACTIVE}
  `).run(userId, venueId);
  const holdsChanged = refreshHolds();
  return { changes, holdsChanged };
});

// Leave a venue's waitlist. Returns true when there was an entry to cancel.
function cancelWaitlist(userId, venueId) {
  const { changes, holdsChanged } = cancelTransaction.immediate(userId, venueId);
  if (changes || holdsChanged) notifyVenuesChanged();
  return changes > 0;
}

// The public dashboard. A logged-in student also sees their own queue positions.
function renderDashboard(req, res, { status = 200, message = null, error = null } = {}) {
  const student = req.user?.role === 'student';
  refreshAndNotify();
  res.status(status).render('index', {
    title: '各場地人數看板',
    venues: listVenues(),
    bulletins: publicBulletins(),
    student,
    waitlist: student ? myWaitlist(req.user.userId) : [],
    notices: student ? myNotices(req.user.userId) : [],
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
  'daily-limit': () => `你今天已 check-in ${DAILY_CHECK_IN_LIMIT} 次，已達每日上限，今天不能再加入候補。`,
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

// The dashboard script asks for fresh positions and notices after every live update,
// because the public SSE message carries only counts, never who a place is held for.
// It also asks when a hold's 10 minutes are up, which passes the hold on (rule 4).
router.get('/mine', (req, res) => {
  refreshAndNotify();
  res.set('Cache-Control', 'no-store');
  res.json({ entries: myWaitlist(req.user.userId), notices: myNotices(req.user.userId), now: clock.now() });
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

module.exports = { router, joinWaitlist, cancelWaitlist, myWaitlist, myNotices, renderDashboard, dashboardMessage };
