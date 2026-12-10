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

function renderReportForm(res, { status = 200, submitted = false, error = null, values = {} } = {}) {
  res.status(status).render('report-venue', {
    title: '回報場地問題', venues: listVenues(), categories, submitted, error, values
  });
}

studentReports.get('/', (req, res) => renderReportForm(res, { submitted: req.query.submitted === '1' }));
studentReports.post('/', (req, res) => {
  const { venue_id, category, message } = req.body || {};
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
  db.prepare('INSERT INTO venue_reports (venue_id, user_id, category, message) VALUES (?, ?, ?, ?)')
    .run(venueId, req.user.userId, category, content);
  res.redirect(303, '/reports?submitted=1');
});

function pendingReportCount() {
  return db.prepare('SELECT COUNT(*) AS count FROM venue_reports WHERE resolved_at IS NULL').get().count;
}

staffReports.get('/pending-count', (req, res) => {
  res.set('Cache-Control', 'no-store').json({ count: pendingReportCount() });
});

staffReports.get('/', (req, res) => {
  const reports = db.prepare(`
    SELECT r.report_id, r.category, r.message, r.created_at, r.resolved_at,
           v.name AS venue_name, u.display_name
    FROM venue_reports r
    JOIN venues v ON v.venue_id = r.venue_id
    JOIN users u ON u.user_id = r.user_id
    ORDER BY r.resolved_at IS NOT NULL, r.report_id DESC
  `).all();
  res.render('staff/reports', { title: '場地問題回報', reports });
});

staffReports.post('/:id/resolve', (req, res) => {
  const id = Number(req.params.id);
  if (!/^[1-9]\d*$/.test(req.params.id) || !Number.isSafeInteger(id)) return res.sendStatus(404);
  const report = db.prepare('SELECT 1 FROM venue_reports WHERE report_id = ?').get(id);
  if (!report) return res.sendStatus(404);
  db.prepare('UPDATE venue_reports SET resolved_at = CURRENT_TIMESTAMP WHERE report_id = ? AND resolved_at IS NULL').run(id);
  res.redirect(303, '/staff/reports');
});

module.exports = { studentReports, staffReports, pendingReportCount };
