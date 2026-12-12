// Front-desk routes, mounted at /staff (FP-19 check-in). app.js puts the staff-only
// check (FP-15) in front of this router, so every route here needs a staff login.
// Includes staff check-out (FP-21).
const express = require('express');
const { listVenues, availabilityOptions, setAvailability, setTemporaryCapacity } = require('./venues');
const { db } = require('./db');
const { notifyVenuesChanged } = require('./live');
const { refreshHolds } = require('./holds');
const { listStudents, listOpenVisits, getVisit, checkIn, checkOut } = require('./visits');
const { staffReports, pendingReportCount } = require('./reports');
const { parseTaipeiMinute, displayTaipeiMinute } = require('./taipei-time');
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
function renderDesk(res, { status = 200, message = null, error = null, values = {} } = {}) {
  // Held places (FP-53): viewing the desk passes on holds past their 10 minutes.
  if (refreshHolds()) notifyVenuesChanged();
  res.status(status).render('staff/index', {
    title: '櫃台專區',
    venues: listVenues(),
    availabilityOptions,
    students: listStudents(),
    openVisits: listOpenVisits(),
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
    venues: listVenues(),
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
  renderDesk(res, { message: statusMessageFromQuery(req.query) });
});

router.get('/check', (req, res) => {
  renderCheckPage(res, { message: statusMessageFromQuery(req.query) });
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
  const before = id ? db.prepare('SELECT capacity, temporary_capacity FROM venues WHERE venue_id = ?').get(id) : null;
  if (!id || limit === undefined || !setTemporaryCapacity(id, limit)) {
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
    return renderTarget(res, { status: 409, error: result.venue.name + '目前' + result.venue.availability + '，暫停入場', values });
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
  res.redirect(303, `${baseRedirect}?checked_out=${result.visit.visit_id}`);
});

module.exports = router;
