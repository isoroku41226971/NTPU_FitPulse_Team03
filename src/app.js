// Express application setup. Each Jira story adds its own routes.
const path = require('path');
const express = require('express');
const { db } = require('./db');
const { seedDemoUsers } = require('./users');
const { seedVenues, listVenues } = require('./venues');
const { router: authRouter, loadUser, requireStaff, requireStudent, requireKiosk } = require('./auth');
const staffRouter = require('./staff');
const { studentCardRouter } = require('./cards');
const { kioskRouter } = require('./kiosk');
const { cardReaderRouter } = require('./pcsc-bridge');
const { studentReports } = require('./reports');
const { router: liveRouter } = require('./live');
const { router: waitlistRouter, renderDashboard, dashboardMessage } = require('./waitlist');
const { languageMiddleware, useVisitorLanguage } = require('./i18n');

seedDemoUsers();
seedVenues();

const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));

app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// English / Chinese switch for the public pages (FP-105): sets req.lang and the
// `lang`, `t` and `langSwitch` template variables.
app.use(languageMiddleware);

// Login state (FP-15): sets req.user and the `currentUser` template variable on
// every request, then adds GET /login, POST /login and POST /logout.
app.use(loadUser);
app.use(authRouter);
app.use('/reports', studentReports);
app.use('/card', requireStudent, studentCardRouter);
app.use('/kiosk', requireKiosk, kioskRouter);
app.use('/card-reader', cardReaderRouter);

app.get('/', (req, res) => {
  renderDashboard(req, res, { message: dashboardMessage(req) });
});

// Waitlist (FP-51): POST /waitlist, POST /waitlist/cancel, GET /waitlist/mine (students only).
app.use('/waitlist', waitlistRouter);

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
  useVisitorLanguage(req, res);
  res.status(404).render('not-found', { title: res.locals.t('notFound.title') });
});

module.exports = app;
