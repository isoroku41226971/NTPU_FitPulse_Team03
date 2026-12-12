// Front-desk routes, mounted at /staff (FP-19 check-in). app.js puts the staff-only
// check (FP-15) in front of this router, so every route here needs a staff login.
// Includes staff check-out (FP-21).
const express = require('express');
const { listVenues, availabilityOptions, closedAvailabilityOptions, setAvailability, setTemporaryCapacity, setVenueStatus, closeAllOpenVenues } = require('./venues');
const { db } = require('./db');
const { listVenueClosureSchedules, scheduleVenueClosure, syncVenueClosures } = require('./venues');
const { notifyVenuesChanged } = require('./live');
const { listStudents, listOpenVisits, getVisit, checkIn, checkOut } = require('./visits');
const { staffReports, pendingReportCount } = require('./reports');
const { parseTaipeiMinute, taipeiMinute } = require('./taipei-time');
const { router: dailyUsage } = require('./daily-usage');
const { staffBulletins } = require('./bulletins');

const router = express.Router();
router.use('/reports', staffReports);
router.use('/daily-usage', dailyUsage);
router.use('/bulletins', staffBulletins);

// Turn a form value ("3") into a positive integer, or undefined if it is not one.
function parseId(value) {
  const id = Number(value);
  return /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(id) ? id : undefined;
}

// `values` keeps the staff member's choices when the page is shown again with an error.
function renderDesk(res, { status = 200, message = null, error = null, values = {}, clearanceMode = false } = {}) {
  const venues = listVenues();
  const openVisits = listOpenVisits();
  const closedVenueIds = new Set(venues.filter(venue => venue.availability !== '開放中').map(venue => venue.venue_id));
  const clearanceVisits = openVisits.filter(visit => closedVenueIds.has(visit.venue_id));
  res.status(status).render('staff/index', {
    title: '櫃台專區',
    venues,
    closureSchedules: new Map(listVenueClosureSchedules().map(item => [item.venue_id, item])),
    venueStatusNow: Date.now(),
    availabilityOptions,
    closedAvailabilityOptions,
    students: listStudents(),
    openVisits,
    clearanceVisits,
    hasClosedVenues: closedVenueIds.size > 0,
    clearanceMode,
    taipeiMinute,
    reportCount: pendingReportCount(),
    message,
    error,
    values,
  });
}

// Front-desk page: check-in form, headcount per venue and who is inside now.
router.get('/', (req, res) => {
  const clearanceMode = req.query.clearance === '1';
  const checkedOutId = parseId(req.query.checked_out);
  const checkedOut = checkedOutId && getVisit(checkedOutId);
  if (checkedOut?.checked_out_at) {
    return renderDesk(res, {
      clearanceMode,
      message: `已為 ${checkedOut.display_name}（${checkedOut.username}）check-out 離開${checkedOut.venue_name}，離場時間：${checkedOut.checked_out_at}`,
    });
  }
  const visitId = parseId(req.query.checked_in);
  const visit = visitId && getVisit(visitId);
  renderDesk(res, {
    clearanceMode,
    message: visit ? `已為 ${visit.display_name}（${visit.username}）check-in 到${visit.venue_name}` : null,
  });
});

router.post('/closing/start', (req, res) => {
  closeAllOpenVenues();
  notifyVenuesChanged();
  res.redirect(303, '/staff?clearance=1#closing-clearance');
});

router.post('/venues/:id/status', (req, res) => {
  const now = Date.now();
  syncVenueClosures(now);
  const id = parseId(req.params.id);
  if (!id || !db.prepare('SELECT 1 FROM venues WHERE venue_id = ?').get(id)) {
    return renderDesk(res, { status: 404, error: '找不到這個場地' });
  }
  const mode = req.body?.mode;
  if (!['open', 'closed', 'reduced'].includes(mode)) {
    return renderDesk(res, { status: 400, error: '請選擇有效的場地狀態模式。' });
  }
  if (mode === 'open') {
    setVenueStatus(id, { mode: 'open' });
  } else if (mode === 'closed') {
    const closedReason = req.body?.closed_availability;
    if (!closedAvailabilityOptions.includes(closedReason)) {
      return renderDesk(res, { status: 400, error: '請選擇有效的停開類型。' });
    }
    const reason = typeof req.body?.closure_reason === 'string' ? req.body.closure_reason.trim() : '';
    const startInput = req.body?.closure_starts;
    const startsAt = startInput === undefined ? now : parseTaipeiMinute(startInput);
    const until = parseTaipeiMinute(req.body?.closure_until);
    if (!reason || reason.length > 120 || startsAt === null || until === null || until <= Math.max(now, startsAt)) {
      return renderDesk(res, { status: 400, error: '請填寫 1–120 字停開原因及有效起訖時間，恢復時間須晚於開始時間與現在。' });
    }
    if (startsAt > now) {
      if (!scheduleVenueClosure(id, { availability: closedReason, reason, startsAt, endsAt: until })) {
        return renderDesk(res, { status: 409, error: '場地目前已停開。請先恢復開放，再設定新的停開排程。' });
      }
      notifyVenuesChanged();
      return res.redirect(303, '/staff#venue-status');
    }
    setVenueStatus(id, { mode: 'closed', closedReason, reason, until });
  } else {
    const limit = parseId(req.body?.temporary_capacity);
    const reasonRaw = typeof req.body?.temporary_capacity_reason === 'string'
      ? req.body.temporary_capacity_reason.trim()
      : '';
    const untilRaw = typeof req.body?.temporary_capacity_until === 'string'
      ? req.body.temporary_capacity_until.trim()
      : '';
    let until = null;
    if (untilRaw) {
      until = parseTaipeiMinute(untilRaw);
      if (!until || until <= Date.now()) {
        return renderDesk(res, { status: 400, error: '自動恢復時間須為未來的有效台灣時間。' });
      }
    }
    if (reasonRaw.length > 120) {
      return renderDesk(res, { status: 400, error: '降容原因不可超過 120 字。' });
    }
    if (!limit || !setVenueStatus(id, { mode: 'reduced', temporaryCapacity: limit, reason: reasonRaw, until })) {
      return renderDesk(res, { status: 400, error: '維修縮減須輸入 1 到原容量之間的臨時人數上限。' });
    }
  }
  notifyVenuesChanged();
  res.redirect(303, '/staff#venue-status');
});

// Check a student in. Success redirects (303) so a refresh does not check in again.
// A rejected check-in shows the reason on the same page and saves nothing.
router.post('/venues/:id/availability', (req, res) => {
  const id = parseId(req.params.id);
  const value = req.body?.availability;
  if (!id || !availabilityOptions.includes(value)) {
    return renderDesk(res, { status: 400, error: '場地或開放狀態無效' });
  }
  if (!setAvailability(id, value)) return renderDesk(res, { status: 404, error: '找不到這個場地' });
  notifyVenuesChanged();
  res.redirect(303, '/staff#availability');
});

router.post('/venues/:id/capacity', (req, res) => {
  const id = parseId(req.params.id);
  const raw = req.body?.temporary_capacity;
  const limit = raw === '' ? null : parseId(raw);
  const reasonRaw = typeof req.body?.temporary_capacity_reason === 'string'
    ? req.body.temporary_capacity_reason.trim()
    : '';
  const untilRaw = typeof req.body?.temporary_capacity_until === 'string'
    ? req.body.temporary_capacity_until.trim()
    : '';
  let until = null;
  if (limit !== null && untilRaw) {
    until = parseTaipeiMinute(untilRaw);
    if (!until || until <= Date.now()) {
      return renderDesk(res, { status: 400, error: '自動恢復時間須為未來的有效台灣時間。' });
    }
  }
  if (limit !== null && reasonRaw.length > 120) {
    return renderDesk(res, { status: 400, error: '降容原因不可超過 120 字。' });
  }
  if (!id || limit === undefined || !setTemporaryCapacity(id, limit, { until, reason: reasonRaw })) {
    return renderDesk(res, { status: 400, error: '臨時容量須為 1 到原容量之間的整數。留空可恢復原容量。' });
  }
  notifyVenuesChanged();
  res.redirect(303, '/staff#capacity');
});

router.post('/venues/:id/announcement', (req, res) => {
  const id = parseId(req.params.id);
  if (!id || !db.prepare('SELECT 1 FROM venues WHERE venue_id = ?').get(id)) {
    return renderDesk(res, { status: 404, error: '找不到這個場地' });
  }
  if (req.body?.action === 'remove') {
    db.prepare('DELETE FROM venue_announcements WHERE venue_id = ?').run(id);
  } else {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const expiresAt = parseTaipeiMinute(req.body?.expires_at);
    if (!message || message.length > 240 || !expiresAt || expiresAt <= Date.now()) {
      return renderDesk(res, { status: 400, error: '請輸入 1–240 字的公告與未來的到期時間（台灣時間）' });
    }
    db.prepare(`
      INSERT INTO venue_announcements (venue_id, message, expires_at, published_by)
      VALUES (?, ?, ?, ?) ON CONFLICT(venue_id) DO UPDATE SET
        message = excluded.message, expires_at = excluded.expires_at, published_by = excluded.published_by
    `).run(id, message, expiresAt, req.user.userId);
  }
  notifyVenuesChanged();
  res.redirect(303, '/staff#announcements');
});

router.post('/check-in', (req, res) => {
  const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
  const venueId = parseId(req.body.venue_id);
  const values = { username, venueId };
  if (!username || !venueId) {
    return renderDesk(res, { status: 400, error: '請選擇學生和場地', values });
  }
  const result = checkIn(username, venueId);
  if (result.error === 'closed') {
    const { name, availability, closure_reason: reason } = result.venue;
    const state = availability === '課程使用中' && reason ? '暫停開放' : availability;
    const details = reason ? `（${reason}）` : '';
    return renderDesk(res, { status: 409, error: `${name}目前${state}，暫停入場${details}`, values });
  }
  if (result.error === 'unknown-student') {
    return renderDesk(res, { status: 400, error: '查無此學生帳號', values });
  }
  if (result.error === 'unknown-venue') {
    return renderDesk(res, { status: 400, error: '找不到這個場地', values });
  }
  if (result.error === 'already-inside') {
    return renderDesk(res, {
      status: 409,
      error: `${result.user.display_name} 目前已在${result.insideVenue}，需要先 check-out 才能再 check-in`,
      values,
    });
  }
  if (result.error === 'full') {
    return renderDesk(res, {
      status: 409,
      error: `${result.venue.name}已滿，可加入候補（${result.venue.current_count} / ${result.venue.capacity} 人）`,
      values,
    });
  }
  res.redirect(303, '/staff?checked_in=' + result.visit.visit_id);
});

router.post('/check-out', (req, res) => {
  const visitId = parseId(req.body?.visit_id);
  if (!visitId) {
    return renderDesk(res, { status: 400, error: '請選擇有效的場內紀錄' });
  }
  const result = checkOut(visitId);
  if (result.error === 'not-inside') {
    return renderDesk(res, { status: 409, error: '學生不在場內或此筆紀錄已 check-out，請確認目前場內名單' });
  }
  const suffix = req.body?.return_to === 'clearance' ? '&clearance=1#closing-clearance' : '';
  res.redirect(303, '/staff?checked_out=' + result.visit.visit_id + suffix);
});

module.exports = router;
