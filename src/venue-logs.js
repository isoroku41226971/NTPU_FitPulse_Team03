// Front-desk audit log for venue configuration changes (FP-90 / S25):
// tracks who changed availability, temporary capacity, or announcements and when.
const express = require('express');
const { db } = require('./db');
const { pendingReportCount } = require('./reports');

const settingTypeLabels = {
  availability: '開放狀態',
  capacity: '臨時容量',
  announcement: '場地公告',
};

const taipeiOffsetMs = 8 * 60 * 60 * 1000;

function formatTaipeiTimestamp(ms) {
  return new Date(ms + taipeiOffsetMs).toISOString().slice(0, 19).replace('T', ' ');
}

function recordVenueSettingLog({
  venueId,
  settingType,
  action,
  previousValue = '',
  newValue = '',
  detail = '',
  changedBy = null,
  changedAt = Date.now(),
}) {
  return db.prepare(`
    INSERT INTO venue_setting_logs (
      venue_id, setting_type, action, previous_value, new_value, detail, changed_by, changed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(venueId, settingType, action, previousValue, newValue, detail, changedBy, changedAt);
}

function listVenueSettingLogs({ venueId = null, settingType = null, limit = 100 } = {}) {
  const conditions = [];
  const params = [];
  if (venueId !== null) {
    conditions.push('l.venue_id = ?');
    params.push(venueId);
  }
  if (settingType !== null) {
    conditions.push('l.setting_type = ?');
    params.push(settingType);
  }
  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const safeLimit = Math.max(1, Math.min(500, Number(limit) || 100));
  params.push(safeLimit);

  return db.prepare(`
    SELECT l.log_id, l.venue_id, v.name AS venue_name, l.setting_type, l.action,
           l.previous_value, l.new_value, l.detail, l.changed_by, l.changed_at,
           u.username, u.display_name
    FROM venue_setting_logs l
    JOIN venues v USING (venue_id)
    LEFT JOIN users u ON u.user_id = l.changed_by
    ${whereClause}
    ORDER BY l.changed_at DESC, l.log_id DESC
    LIMIT ?
  `).all(...params).map(row => ({
    ...row,
    setting_type_label: settingTypeLabels[row.setting_type] || row.setting_type,
    changed_at_label: formatTaipeiTimestamp(row.changed_at),
    actor_label: row.display_name ? `${row.display_name}（${row.username}）` : '系統自動',
  }));
}

const router = express.Router();

router.get('/', (req, res) => {
  const venues = db.prepare('SELECT venue_id, name FROM venues ORDER BY venue_id').all();
  const rawVenue = typeof req.query.venue_id === 'string' ? req.query.venue_id.trim() : '';
  const rawType = typeof req.query.setting_type === 'string' ? req.query.setting_type.trim() : '';

  let venueId = null;
  let settingType = null;
  let error = null;

  if (rawVenue) {
    const parsed = Number(rawVenue);
    if (!/^[1-9]\d*$/.test(rawVenue) || !Number.isSafeInteger(parsed) || !venues.some(v => v.venue_id === parsed)) {
      error = '篩選的場地或設定項目無效。';
    } else {
      venueId = parsed;
    }
  }

  if (rawType) {
    if (!Object.prototype.hasOwnProperty.call(settingTypeLabels, rawType)) {
      error = '篩選的場地或設定項目無效。';
    } else {
      settingType = rawType;
    }
  }

  const logs = error ? [] : listVenueSettingLogs({ venueId, settingType, limit: 100 });
  res.status(error ? 400 : 200).render('staff/venue-logs', {
    title: '場地設定變更紀錄',
    logs,
    venues,
    filters: { venueId: rawVenue, settingType: rawType },
    settingTypeLabels,
    reportCount: pendingReportCount(),
    error,
  });
});

module.exports = {
  router,
  recordVenueSettingLog,
  listVenueSettingLogs,
  settingTypeLabels,
  formatTaipeiTimestamp,
};
