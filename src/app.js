// Express application setup. Each Jira story adds its own routes.
const path = require('path');
const express = require('express');
const { db } = require('./db');
const { seedDemoUsers } = require('./users');
const { seedVenues, listVenues } = require('./venues');
const { router: authRouter, loadUser, requireStaff } = require('./auth');
const staffRouter = require('./staff');
const { studentReports } = require('./reports');
const { publicBulletins } = require('./bulletins');
const { router: liveRouter } = require('./live');
const { notificationsFor } = require('./holds');

seedDemoUsers();
seedVenues();

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));

app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// Login state (FP-15): sets req.user and the `currentUser` template variable on
// every request, then adds GET /login, POST /login and POST /logout.
app.use(loadUser);
app.use(authRouter);
app.use('/reports', studentReports);

// Private notification inbox: never include recipient data in the public SSE.
app.get('/notifications', (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!req.user) return res.status(401).json({ error: '請先登入' });
  if (req.user.role !== 'student') return res.status(403).json({ error: '僅學生可查看候補通知' });
  res.json({ notifications: notificationsFor(req.user.userId) });
});

app.get('/', (req, res) => {
  res.render('index', { title: '各場地人數看板', venues: listVenues(), bulletins: publicBulletins() });
});

// Live dashboard updates (FP-23): GET /events, public like the dashboard.
app.use(liveRouter);

// Staff-only area (FP-15). Everything mounted under /staff below this line is
// protected; the check-in and check-out stories add their routes here.
app.use('/staff', requireStaff);

// Front-desk page and check-in (FP-19).
app.use('/staff', staffRouter);

// Quick check that the server and database are up.
app.get('/health', (req, res) => {
  db.prepare('SELECT 1').get();
  res.json({ status: 'ok' });
});

app.use((req, res) => {
  res.status(404).render('not-found', { title: '找不到頁面' });
});

module.exports = app;
