const express = require('express');
const { db } = require('./db');
const { listVenues } = require('./venues');

const categories = ['器材故障', '環境問題', '其他'];
const studentReports = express.Router();
const staffReports = express.Router();

studentReports.use((req, res, next) => {
  if (!req.user) return res.redirect('/login');
  if (req.user.role !== 'student') return res.sendStatus(403);
  next();
});

// Student-facing wording for each staff status (FP-72).
const studentStatusLabels = { pending: '已收到', in_progress: '處理中', resolved: '已處理' };

// A student's own reports, newest first. A report merged into another one
// follows the main report's status and staff note.
function studentReportList(userId) {
  return db.prepare(`
    SELECT r.report_id, r.category, r.message, r.created_at, r.merged_into,
           v.name AS venue_name,
           COALESCE(m.status, r.status) AS status,
           COALESCE(m.resolved_at, r.resolved_at) AS resolved_at,
           COALESCE(m.staff_note, r.staff_note) AS staff_note,
           EXISTS (SELECT 1 FROM venue_report_photos p WHERE p.report_id = r.report_id) AS has_photo
    FROM venue_reports r
    JOIN venues v ON v.venue_id = r.venue_id
    LEFT JOIN venue_reports m ON m.report_id = r.merged_into
    WHERE r.user_id = ?
    ORDER BY r.report_id DESC
  `).all(userId).map(row => {
    const status = row.resolved_at ? 'resolved' : (studentStatusLabels[row.status] ? row.status : 'pending');
    return { ...row, status, status_label: studentStatusLabels[status] };
  });
}

function renderReportForm(res, { status = 200, submitted = false, error = null, values = {} } = {}) {
  res.status(status).render('report-venue', {
    title: '回報場地問題', venues: listVenues(), categories, submitted, error, values,
    myReports: studentReportList(res.req.user.userId),
  });
}

studentReports.get('/', (req, res) => {
  res.set('Cache-Control', 'no-store');
  renderReportForm(res, { submitted: req.query.submitted === '1' });
});
const maxPhotoBytes = 2 * 1024 * 1024;
const multipart = express.raw({ type: 'multipart/form-data', limit: maxPhotoBytes + 32 * 1024 });
const pngHeader = Buffer.from('89504e470d0a1a0a', 'hex');

function storeReport(venueId, userId, category, content, photo) {
  const result = db.prepare('INSERT INTO venue_reports (venue_id, user_id, category, message) VALUES (?, ?, ?, ?)')
    .run(venueId, userId, category, content);
  if (photo) {
    db.prepare('INSERT INTO venue_report_photos (report_id, content_type, contents) VALUES (?, ?, ?)')
      .run(result.lastInsertRowid, photo.type, photo.contents);
  }
}
const insertReport = db.transaction(storeReport);

studentReports.post('/', multipart, async (req, res) => {
  let values = req.body || {};
  let photo;
  if (req.is('multipart/form-data')) {
    let form;
    try {
      form = await new Response(req.body, { headers: { 'Content-Type': req.get('Content-Type') } }).formData();
    } catch {
      return renderReportForm(res, { status: 400, error: '無法讀取回報表單，請重新選擇照片後再送出。' });
    }
    values = Object.fromEntries(form);
    const hasMultipleFiles = form.getAll('photo').length > 1;
    const file = form.get('photo');
    if (hasMultipleFiles || (file !== null && typeof file === 'string') || file?.size > maxPhotoBytes) {
      return renderReportForm(res, { status: 400, error: '請上傳一張不超過 2 MB 的 JPG 或 PNG 照片。' });
    }
    if (file?.name || file?.size) {
      const contents = Buffer.from(await file.arrayBuffer());
      if (contents.length > 24 && contents.subarray(0, 8).equals(pngHeader) && contents.toString('ascii', 12, 16) === 'IHDR') {
        photo = { type: 'image/png', contents };
      } else if (contents.length > 4 && contents.subarray(0, 3).equals(Buffer.from([255, 216, 255])) &&
        contents.subarray(-2).equals(Buffer.from([255, 217]))) {
        photo = { type: 'image/jpeg', contents };
      } else {
        return renderReportForm(res, { status: 400, error: '請選擇有效的 JPG 或 PNG 照片。' });
      }
    }
  }
  const { venue_id, category, message } = values;
  const venueId = typeof venue_id === 'string' && /^[1-9]\d*$/.test(venue_id) ? Number(venue_id) : NaN;
  const content = typeof message === 'string' ? message.trim() : '';
  const venueExists = Number.isSafeInteger(venueId) && db.prepare('SELECT 1 FROM venues WHERE venue_id = ?').get(venueId);
  if (!venueExists || !categories.includes(category) || !content || content.length > 400) {
    return renderReportForm(res, {
      status: 400,
      error: '請選擇有效的場地與分類，並填寫 1–400 字的說明。',
      values: { venueId, category, message: content.slice(0, 400) }
    });
  }
  insertReport(venueId, req.user.userId, category, content, photo);
  res.redirect(303, '/reports?submitted=1#my-reports');
});
studentReports.use((error, req, res, next) => {
  if (error.type !== 'entity.too.large') return next(error);
  renderReportForm(res, { status: 413, error: '照片太大，請改用不超過 2 MB 的 JPG 或 PNG。' });
});

const reportStatuses = [
  { value: 'pending', label: '待處理' },
  { value: 'in_progress', label: '處理中' },
  { value: 'resolved', label: '已解決' },
];
const validStatusValues = new Set(reportStatuses.map(item => item.value));
const statusLabels = Object.fromEntries(reportStatuses.map(item => [item.value, item.label]));

function pendingReportCount() {
  return db.prepare('SELECT COUNT(*) AS count FROM venue_reports WHERE resolved_at IS NULL AND merged_into IS NULL').get().count;
}

staffReports.get('/pending-count', (req, res) => {
  res.set('Cache-Control', 'no-store').json({ count: pendingReportCount() });
});

staffReports.get('/', (req, res) => {
  const venueFilter = typeof req.query.venue_id === 'string' && /^[1-9]\d*$/.test(req.query.venue_id)
    ? Number(req.query.venue_id)
    : null;
  const statusFilter = typeof req.query.status === 'string' && validStatusValues.has(req.query.status)
    ? req.query.status
    : 'all';

  const allReports = db.prepare(`
    SELECT r.report_id, r.venue_id, r.category, r.message, r.created_at, r.resolved_at,
           r.merged_into, r.status, r.staff_note, v.name AS venue_name, u.display_name,
           EXISTS (SELECT 1 FROM venue_report_photos p WHERE p.report_id = r.report_id) AS has_photo
    FROM venue_reports r
    JOIN venues v ON v.venue_id = r.venue_id
    JOIN users u ON u.user_id = r.user_id
    ORDER BY r.resolved_at IS NOT NULL, r.status = 'pending' DESC, r.report_id DESC
  `).all().map(row => {
    const normalizedStatus = row.resolved_at ? 'resolved' : (validStatusValues.has(row.status) ? row.status : 'pending');
    return { ...row, status: normalizedStatus, status_label: statusLabels[normalizedStatus] };
  });

  const rootReports = allReports.filter(report => !report.merged_into);
  const statusCounts = {
    all: rootReports.length,
    pending: rootReports.filter(report => report.status === 'pending').length,
    in_progress: rootReports.filter(report => report.status === 'in_progress').length,
    resolved: rootReports.filter(report => report.status === 'resolved').length,
  };

  const reports = allReports.filter(report => {
    if (venueFilter !== null && report.venue_id !== venueFilter) return false;
    if (statusFilter !== 'all' && report.status !== statusFilter) return false;
    return true;
  });

  res.set('Cache-Control', 'no-store').render('staff/reports', {
    title: '場地問題回報',
    reports,
    allReports,
    venues: listVenues(),
    reportStatuses,
    statusCounts,
    filters: { venueId: venueFilter, status: statusFilter },
  });
});

function reportId(value) {
  const id = Number(value);
  return typeof value === 'string' && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(id) ? id : null;
}

staffReports.get('/:id/photo', (req, res) => {
  const photo = db.prepare('SELECT content_type, contents FROM venue_report_photos WHERE report_id = ?')
    .get(reportId(req.params.id));
  if (!photo) return res.sendStatus(404);
  res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' })
    .type(photo.content_type).send(photo.contents);
});

const mergeReports = db.transaction((sourceId, targetId) => {
  const find = db.prepare('SELECT * FROM venue_reports WHERE report_id = ? AND resolved_at IS NULL AND merged_into IS NULL');
  const source = find.get(sourceId);
  const target = find.get(targetId);
  if (!source || !target || sourceId === targetId ||
      source.venue_id !== target.venue_id || source.category !== target.category) return false;
  db.prepare('UPDATE venue_reports SET merged_into = ? WHERE report_id = ? OR merged_into = ?')
    .run(targetId, sourceId, sourceId);
  return true;
});

staffReports.post('/:id/merge', (req, res) => {
  if (!mergeReports.immediate(reportId(req.params.id), reportId(req.body?.target_id))) {
    return res.status(409).send('只能合併同一場地與分類下、尚未處理的兩筆回報。');
  }
  res.redirect(303, '/staff/reports');
});

const updateReportState = db.transaction((id, status, note) => {
  const report = db.prepare('SELECT 1 FROM venue_reports WHERE report_id = ? AND merged_into IS NULL').get(id);
  if (!report) return false;
  if (status === 'resolved') {
    db.prepare(`
      UPDATE venue_reports
      SET status = 'resolved',
          resolved_at = COALESCE(resolved_at, CURRENT_TIMESTAMP),
          staff_note = CASE WHEN report_id = ? THEN ? ELSE staff_note END
      WHERE report_id = ? OR merged_into = ?
    `).run(id, note, id, id);
  } else {
    db.prepare(`
      UPDATE venue_reports
      SET status = ?,
          resolved_at = NULL,
          staff_note = CASE WHEN report_id = ? THEN ? ELSE staff_note END
      WHERE report_id = ? OR merged_into = ?
    `).run(status, id, note, id, id);
  }
  return true;
});

staffReports.post('/:id/update', (req, res) => {
  const id = reportId(req.params.id);
  const status = typeof req.body?.status === 'string' ? req.body.status : '';
  const note = typeof req.body?.staff_note === 'string' ? req.body.staff_note.trim() : '';
  if (!validStatusValues.has(status) || note.length > 400) {
    return res.status(400).send('請選擇有效的處理狀態，且處理備註不可超過 400 字。');
  }
  if (!updateReportState.immediate(id, status, note)) return res.sendStatus(404);
  res.redirect(303, `/staff/reports#report-${id}`);
});

staffReports.post('/:id/resolve', (req, res) => {
  const id = reportId(req.params.id);
  const report = db.prepare('SELECT 1 FROM venue_reports WHERE report_id = ? AND merged_into IS NULL').get(id);
  if (!report) return res.sendStatus(404);
  db.prepare(`
    UPDATE venue_reports
    SET status = 'resolved', resolved_at = COALESCE(resolved_at, CURRENT_TIMESTAMP)
    WHERE (report_id = ? OR merged_into = ?)
  `).run(id, id);
  res.redirect(303, '/staff/reports');
});

module.exports = { studentReports, staffReports, pendingReportCount, reportStatuses, studentReportList };
