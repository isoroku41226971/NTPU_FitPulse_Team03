// Front-desk routes, mounted at /staff (FP-19 check-in). app.js puts the staff-only
// check (FP-15) in front of this router, so every route here needs a staff login.
// Includes staff check-out (FP-21).
const express = require('express');
const { listVenues, availabilityOptions, closedAvailabilityOptions, setAvailability, setTemporaryCapacity, setVenueStatus, closeAllOpenVenues } = require('./venues');
const { db } = require('./db');
const { listVenueClosureSchedules, scheduleVenueClosure, syncVenueClosures } = require('./venues');
const { notifyVenuesChanged } = require('./live');
const { refreshHolds } = require('./holds');
const { listStudents, listOpenVisits, getVisit, checkIn, checkOut } = require('./visits');
const { staffReports, pendingReportCount } = require('./reports');
const { parseTaipeiMinute, taipeiMinute, displayTaipeiMinute } = require('./taipei-time');
const { router: dailyUsage } = require('./daily-usage');
const { staffBulletins } = require('./bulletins');
const { router: peakHours } = require('./peak-hours');
const { router: venueLogsRouter, recordVenueSettingLog, listVenueSettingLogs } = require('./venue-logs');

const router = express.Router();
router.use((req, res, next) => {
  res.locals.staffSection = req.path.split('/')[1] || 'home';
  next();
});
router.use('/reports', staffReports);
router.use('/daily-usage', dailyUsage);
router.use('/bulletins', staffBulletins);
router.use('/peak-hours', peakHours);
router.use('/venue-logs', venueLogsRouter);

// Turn a form value ("3") into a positive integer, or undefined if it is not one.
function parseId(value) {
  const id = Number(value);
  return /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(id) ? id : undefined;
}

// `values` keeps the staff member's choices when the page is shown again with an error.
function renderDesk(res, { status = 200, message = null, error = null, values = {}, clearanceMode = false } = {}) {
  // Held places (FP-53): viewing the desk passes on holds past their 10 minutes.
  if (refreshHolds()) notifyVenuesChanged();
  const venues = listVenues(Date.now(), res.locals.lang);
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
    recentVenueLogs: listVenueSettingLogs({ limit: 5 }),
    reportCount: pendingReportCount(),
    message,
    error,
    values,
  });
}

function renderCheckPage(res, { status = 200, message = null, error = null, values = {} } = {}) {
  // Held places (FP-53): the check page also passes on holds past their 10 minutes.
  if (refreshHolds()) notifyVenuesChanged();
  res.status(status).render('staff/check', {
    title: '進出場登記',
    venues: listVenues(Date.now(), res.locals.lang),
    students: listStudents(),
    openVisits: listOpenVisits(),
    reportCount: pendingReportCount(),
    message,
    error,
    values,
  });
}

function statusMessageFromQuery(query) {
  const checkedOutId = parseId(query.checked_out);
  const checkedOut = checkedOutId && getVisit(checkedOutId);
  if (checkedOut?.checked_out_at) {
    return `已為 ${checkedOut.display_name}（${checkedOut.username}）check-out 離開${checkedOut.venue_name}，離場時間：${checkedOut.checked_out_at}`;
  }
  const visitId = parseId(query.checked_in);
  const visit = visitId && getVisit(visitId);
  return visit ? `已為 ${visit.display_name}（${visit.username}）check-in 到${visit.venue_name}` : null;
}

// Front-desk page: venue settings overview and link to check-in / check-out page.
router.get('/', (req, res) => {
  renderDesk(res, { clearanceMode: req.query.clearance === '1', message: statusMessageFromQuery(req.query) });
});

router.get('/check', (req, res) => {
  renderCheckPage(res, { message: statusMessageFromQuery(req.query) });
});

// Change log (S25): the 3-mode status control (FP-84) changes the opening status and the
// temporary capacity, so it records each of them the same way as the single-setting forms.
const venueSettings = id => db.prepare('SELECT capacity, temporary_capacity, availability FROM venues WHERE venue_id = ?').get(id);
function logVenueStatusChange(id, before, userId, detail = '') {
  const after = venueSettings(id);
  if (!before || !after) return;
  if (before.availability !== after.availability) {
    recordVenueSettingLog({ venueId: id, settingType: 'availability', action: '變更開放狀態',
      previousValue: before.availability, newValue: after.availability, detail, changedBy: userId });
  }
  if (before.temporary_capacity !== after.temporary_capacity) {
    recordVenueSettingLog({ venueId: id, settingType: 'capacity',
      action: after.temporary_capacity === null ? '恢復原容量' : '設定臨時容量',
      previousValue: before.temporary_capacity === null ? `原容量 ${before.capacity} 人` : `臨時容量 ${before.temporary_capacity} 人`,
      newValue: after.temporary_capacity === null ? `恢復原容量 ${after.capacity} 人` : `臨時容量 ${after.temporary_capacity} 人`,
      detail, changedBy: userId });
  }
}

router.post('/closing/start', (req, res) => {
  const opened = db.prepare("SELECT venue_id FROM venues WHERE availability = '開放中'").all()
    .map(row => [row.venue_id, venueSettings(row.venue_id)]);
  closeAllOpenVenues();
  for (const [id, before] of opened) logVenueStatusChange(id, before, req.user.userId, '閉館清場');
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
  const before = venueSettings(id);
  if (!['open', 'closed', 'reduced'].includes(mode)) {
    return renderDesk(res, { status: 400, error: '請選擇有效的場地狀態模式。' });
  }
  if (mode === 'open') {
    setVenueStatus(id, { mode: 'open' });
    logVenueStatusChange(id, before, req.user.userId);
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
    logVenueStatusChange(id, before, req.user.userId, reason);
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
    logVenueStatusChange(id, before, req.user.userId, reasonRaw);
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
  const before = db.prepare('SELECT availability FROM venues WHERE venue_id = ?').get(id);
  if (!setAvailability(id, value)) return renderDesk(res, { status: 404, error: '找不到這個場地' });
  if (before && before.availability !== value) {
    recordVenueSettingLog({
      venueId: id,
      settingType: 'availability',
      action: '變更開放狀態',
      previousValue: before.availability,
      newValue: value,
      changedBy: req.user.userId,
    });
  }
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
  const before = id ? db.prepare('SELECT capacity, temporary_capacity FROM venues WHERE venue_id = ?').get(id) : null;
  if (!id || limit === undefined || !setTemporaryCapacity(id, limit, { until, reason: reasonRaw })) {
    return renderDesk(res, { status: 400, error: '臨時容量須為 1 到原容量之間的整數。留空可恢復原容量。' });
  }
  if (before && before.temporary_capacity !== limit) {
    recordVenueSettingLog({
      venueId: id,
      settingType: 'capacity',
      action: limit === null ? '恢復原容量' : '設定臨時容量',
      previousValue: before.temporary_capacity === null ? `原容量 ${before.capacity} 人` : `臨時容量 ${before.temporary_capacity} 人`,
      newValue: limit === null ? `恢復原容量 ${before.capacity} 人` : `臨時容量 ${limit} 人`,
      changedBy: req.user.userId,
    });
  }
  notifyVenuesChanged();
  res.redirect(303, '/staff#capacity');
});

router.post('/venues/:id/announcement', (req, res) => {
  const id = parseId(req.params.id);
  if (!id || !db.prepare('SELECT 1 FROM venues WHERE venue_id = ?').get(id)) {
    return renderDesk(res, { status: 404, error: '找不到這個場地' });
  }
  const existing = db.prepare('SELECT message, expires_at FROM venue_announcements WHERE venue_id = ?').get(id);
  if (req.body?.action === 'remove') {
    db.prepare('DELETE FROM venue_announcements WHERE venue_id = ?').run(id);
    if (existing) {
      recordVenueSettingLog({
        venueId: id,
        settingType: 'announcement',
        action: '撤下場地公告',
        previousValue: `${existing.message}（至 ${displayTaipeiMinute(existing.expires_at)}）`,
        newValue: '已撤下',
        changedBy: req.user.userId,
      });
    }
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
    recordVenueSettingLog({
      venueId: id,
      settingType: 'announcement',
      action: existing ? '更新場地公告' : '發布場地公告',
      previousValue: existing ? `${existing.message}（至 ${displayTaipeiMinute(existing.expires_at)}）` : '無',
      newValue: `${message}（至 ${displayTaipeiMinute(expiresAt)}）`,
      changedBy: req.user.userId,
    });
  }
  notifyVenuesChanged();
  res.redirect(303, '/staff#announcements');
});

router.post('/check-in', (req, res) => {
  const toCheck = req.body?.return_to === 'check';
  const renderTarget = toCheck ? renderCheckPage : renderDesk;
  const baseRedirect = toCheck ? '/staff/check' : '/staff';
  const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
  const venueId = parseId(req.body.venue_id);
  const values = { username, venueId };
  if (!username || !venueId) {
    return renderTarget(res, { status: 400, error: '請選擇學生和場地', values });
  }
  const result = checkIn(username, venueId);
  if (result.error === 'closed') {
    const { name, availability, closure_reason: reason } = result.venue;
    const state = availability === '課程使用中' && reason ? '暫停開放' : availability;
    const details = reason ? `（${reason}）` : '';
    return renderTarget(res, { status: 409, error: `${name}目前${state}，暫停入場${details}`, values });
  }
  if (result.error === 'unknown-student') {
    return renderTarget(res, { status: 400, error: '查無此學生帳號', values });
  }
  if (result.error === 'unknown-venue') {
    return renderTarget(res, { status: 400, error: '找不到這個場地', values });
  }
  if (result.error === 'already-inside') {
    return renderTarget(res, {
      status: 409,
      error: `${result.user.display_name} 目前已在${result.insideVenue}，需要先 check-out 才能再 check-in`,
      values,
    });
  }
  if (result.error === 'daily-limit') {
    return renderTarget(res, {
      status: 409,
      error: `${result.user.display_name} 今天已 check-in ${result.used} 次，已達每日上限 ${result.limit} 次，明天才能再 check-in`,
      values,
    });
  }
  if (result.error === 'reserved') {
    const [first] = result.holds;
    return renderTarget(res, {
      status: 409,
      error: `${result.venue.name}的空位保留給候補學生${result.holds.map(h => h.display_name).join('、')}，`
        + `${first.held_until_label} 前未報到才會釋出（${result.venue.current_count} / ${result.venue.capacity} 人）`,
      values,
    });
  }
  if (result.error === 'full') {
    return renderTarget(res, {
      status: 409,
      error: `${result.venue.name}已滿，可加入候補（${result.venue.current_count} / ${result.venue.capacity} 人）`,
      values,
    });
  }
  res.redirect(303, `${baseRedirect}?checked_in=${result.visit.visit_id}`);
});

router.post('/check-out', (req, res) => {
  const toCheck = req.body?.return_to === 'check';
  const renderTarget = toCheck ? renderCheckPage : renderDesk;
  const baseRedirect = toCheck ? '/staff/check' : '/staff';
  const visitId = parseId(req.body?.visit_id);
  if (!visitId) {
    return renderTarget(res, { status: 400, error: '請選擇有效的場內紀錄' });
  }
  const result = checkOut(visitId);
  if (result.error === 'not-inside') {
    return renderTarget(res, { status: 409, error: '學生不在場內或此筆紀錄已 check-out，請確認目前場內名單' });
  }
  if (req.body?.return_to === 'clearance') {
    return res.redirect(303, `/staff?checked_out=${result.visit.visit_id}&clearance=1#closing-clearance`);
  }
  res.redirect(303, `${baseRedirect}?checked_out=${result.visit.visit_id}`);
});

module.exports = router;
