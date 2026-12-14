const express = require('express');
const { db } = require('./db');
const { parseTaipeiMinute, taipeiMinute, displayTaipeiMinute } = require('./taipei-time');
const { expireTemporaryCapacities, syncVenueClosures, listVenueClosureSchedules, CLOSURE_NOTICE_WINDOW_MS } = require('./venues');
const { textFor, venueName } = require('./i18n');

const staffBulletins = express.Router();
const previewWindowMs = 7 * 24 * 60 * 60 * 1000;

// `lang` (FP-105) picks the language of the generated text; Chinese by default.
function venueStatusBulletins(now, lang = 'zh') {
  const words = textFor(lang);
  syncVenueClosures(now);
  expireTemporaryCapacities(now);
  const activeClosures = db.prepare(`
    SELECT venue_id, name, availability, closure_reason, closure_until
    FROM venues WHERE availability <> '開放中' AND closure_until > ?
    ORDER BY availability_changed_at DESC, venue_id
  `).all(now).map(item => ({
    id: -3000 - item.venue_id,
    venueId: item.venue_id,
    kind: 'closure',
    text: words.closureBulletin(venueName(item.name, lang), item.availability === '維護中', item.closure_reason,
      displayTaipeiMinute(item.closure_until)),
    endsAt: item.closure_until,
  }));
  const capacityNotices = db.prepare(`
    SELECT venue_id, name, capacity, temporary_capacity, temporary_capacity_until, temporary_capacity_reason
    FROM venues
    WHERE temporary_capacity IS NOT NULL
    ORDER BY venue_id
  `).all().map(item => ({
    id: -2000 - item.venue_id,
    kind: 'capacity',
    venueId: item.venue_id,
    text: words.capacityBulletin(venueName(item.name, lang), item.temporary_capacity, item.capacity,
      item.temporary_capacity_reason,
      item.temporary_capacity_until ? displayTaipeiMinute(item.temporary_capacity_until) : null),
    endsAt: item.temporary_capacity_until ?? null,
  }));

  const openNotices = db.prepare(`
    SELECT venue_id, name, capacity, reopened_notice_until
    FROM venues
    WHERE availability = '開放中' AND temporary_capacity IS NULL AND reopened_notice_until > ?
    ORDER BY reopened_notice_until DESC, venue_id
  `).all(now).map(item => ({
    id: -4000 - item.venue_id,
    venueId: item.venue_id,
    kind: 'open',
    text: words.openBulletin(venueName(item.name, lang), item.capacity, displayTaipeiMinute(item.reopened_notice_until)),
    endsAt: item.reopened_notice_until,
  }));

  const upcomingClosures = listVenueClosureSchedules().map(item => ({
    id: -3000 - item.venue_id,
    venueId: item.venue_id,
    kind: 'closure',
    upcoming: true,
    publishesAt: item.starts_at - CLOSURE_NOTICE_WINDOW_MS,
    text: words.upcomingBulletin(venueName(item.name, lang), item.availability === '維護中',
      displayTaipeiMinute(item.starts_at), displayTaipeiMinute(item.ends_at), item.reason),
    endsAt: item.starts_at,
  }));
  return { activeClosures, openNotices, capacityNotices, upcomingClosures };
}

function publicBulletins(now = Date.now(), lang = 'zh') {
  const words = textFor(lang);
  const venueNotices = db.prepare(`
    SELECT a.venue_id, a.message, a.expires_at, v.name AS venue_name
    FROM venue_announcements a JOIN venues v USING (venue_id)
    WHERE a.expires_at > ?
    ORDER BY a.venue_id
  `).all(now).map(item => ({
    id: -1000 - item.venue_id,
    kind: 'venue',
    text: words.venueAnnouncement(venueName(item.venue_name, lang), item.message, displayTaipeiMinute(item.expires_at)),
    endsAt: item.expires_at,
  }));

  const { activeClosures, openNotices, capacityNotices, upcomingClosures } = venueStatusBulletins(now, lang);
  const publishedClosures = upcomingClosures.filter(item => item.publishesAt <= now);
  const scheduled = db.prepare(`
    SELECT b.bulletin_id, b.kind, b.message, b.starts_at, b.ends_at, v.name AS venue_name
    FROM dashboard_bulletins b LEFT JOIN venues v USING (venue_id)
    WHERE b.withdrawn_at IS NULL AND b.ends_at > ?
      AND b.starts_at <= CASE b.kind WHEN 'closure' THEN ? ELSE ? END
    ORDER BY b.bulletin_id DESC
  `).all(now, now + previewWindowMs, now).map(item => ({
    id: item.bulletin_id,
    kind: item.kind,
    text: item.kind === 'closure'
      ? words.scheduledClosure(venueName(item.venue_name, lang), displayTaipeiMinute(item.starts_at),
        displayTaipeiMinute(item.ends_at), item.message)
      : item.message,
    endsAt: item.ends_at,
  }));

  return [...venueNotices, ...activeClosures, ...openNotices, ...publishedClosures, ...capacityNotices, ...scheduled];
}

function renderSettings(res, { status = 200, error = null, editing = null } = {}) {
  const now = Date.now();
  const { activeClosures, openNotices, capacityNotices, upcomingClosures } = venueStatusBulletins(now, res.locals.lang);
  const items = db.prepare(`
    SELECT b.*, v.name AS venue_name FROM dashboard_bulletins b LEFT JOIN venues v USING (venue_id)
    WHERE b.withdrawn_at IS NULL ORDER BY b.ends_at <= ?, b.bulletin_id DESC
  `).all(now);
  const venues = db.prepare('SELECT venue_id, name FROM venues ORDER BY venue_id').all();
  res.status(status).render('staff/bulletins', {
    title: '首頁跑馬燈', items, statusNotices: [...activeClosures, ...openNotices, ...upcomingClosures, ...capacityNotices],
    venues, error, editing, taipeiMinute, displayTaipeiMinute, now,
  });
}

function findBulletin(id) {
  if (typeof id !== 'string' || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return null;
  return db.prepare('SELECT * FROM dashboard_bulletins WHERE bulletin_id = ? AND withdrawn_at IS NULL').get(Number(id));
}

staffBulletins.get('/', (req, res) => {
  const editing = typeof req.query.edit === 'string' ? findBulletin(req.query.edit) : null;
  if (req.query.edit && !editing) return res.sendStatus(404);
  renderSettings(res, { editing });
});

staffBulletins.post('/', (req, res) => {
  const fields = req.body || {};
  const editing = fields.id ? findBulletin(fields.id) : null;
  if (fields.id && !editing) return res.sendStatus(404);
  const kind = fields.kind;
  const message = typeof fields.message === 'string' ? fields.message.trim() : '';
  const startsAt = parseTaipeiMinute(fields.starts_at);
  const endsAt = parseTaipeiMinute(fields.ends_at);
  let venueId = null;
  if (kind === 'closure' && typeof fields.venue_id === 'string' && /^[1-9]\d*$/.test(fields.venue_id)) {
    venueId = db.prepare('SELECT venue_id FROM venues WHERE venue_id = ?').get(fields.venue_id)?.venue_id ?? null;
  }
  if (!['closure', 'campus'].includes(kind) || !message || message.length > 180 ||
      startsAt === null || endsAt === null || endsAt <= Math.max(startsAt, Date.now()) ||
      (kind === 'closure' && venueId === null)) {
    return renderSettings(res, { status: 400, editing,
      error: '請填寫有效類型、1–180 字訊息及起訖時間。可能停開訊息須選擇場地。' });
  }
  if (editing) {
    db.prepare(`
      UPDATE dashboard_bulletins SET kind = ?, venue_id = ?, message = ?, starts_at = ?, ends_at = ?, published_by = ?
      WHERE bulletin_id = ? AND withdrawn_at IS NULL
    `).run(kind, venueId, message, startsAt, endsAt, req.user.userId, editing.bulletin_id);
  } else {
    db.prepare(`
      INSERT INTO dashboard_bulletins (kind, venue_id, message, starts_at, ends_at, published_by) VALUES (?, ?, ?, ?, ?, ?)
    `).run(kind, venueId, message, startsAt, endsAt, req.user.userId);
  }
  require('./live').notifyVenuesChanged();
  return res.redirect(303, '/staff/bulletins');
});

staffBulletins.post('/:id/withdraw', (req, res) => {
  const item = findBulletin(req.params.id);
  if (!item) return res.sendStatus(404);
  db.prepare('UPDATE dashboard_bulletins SET withdrawn_at = ? WHERE bulletin_id = ?').run(Date.now(), item.bulletin_id);
  require('./live').notifyVenuesChanged();
  return res.redirect(303, '/staff/bulletins');
});

module.exports = { staffBulletins, publicBulletins };
