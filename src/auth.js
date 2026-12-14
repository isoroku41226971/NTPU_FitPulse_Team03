// Login sessions and the staff-only check (FP-15), adapted from the team's CampusFix project.
// Sessions live in memory, so everyone has to log in again after a server restart.
const crypto = require('crypto');
const express = require('express');
const { authenticate, authenticateKiosk } = require('./users');

const SESSION_COOKIE = 'sid';
const COOKIE_OPTIONS = { httpOnly: true, sameSite: 'lax', path: '/' };

// Session id -> { userId, username, name, role }.
const sessions = new Map();

// Read one cookie from the request header (avoids adding the cookie-parser package).
function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const index = part.indexOf('=');
    if (index !== -1 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return undefined;
}

function startSession(res, user) {
  const sessionId = crypto.randomBytes(32).toString('hex');
  sessions.set(sessionId, {
    userId: user.user_id ?? null,
    kioskId: user.kiosk_id ?? null,
    username: user.username,
    name: user.display_name,
    role: user.role,
  });
  res.cookie(SESSION_COOKIE, sessionId, COOKIE_OPTIONS);
}

// Forget the session on the server, so a copied cookie stops working after logout.
function endSession(req) {
  const sessionId = readCookie(req, SESSION_COOKIE);
  if (sessionId) sessions.delete(sessionId);
}

// Where to go after login. Only paths inside this site's /staff area are accepted;
// anything else ("//host", "https://...") is dropped, so the login form cannot
// send someone to an external site.
function safeNext(value) {
  if (typeof value !== 'string') return undefined;
  if (/[\\\u0000-\u001f]/.test(value)) return undefined;
  if (/^\/(staff|kiosk|card)(\/|\?|$)/.test(value)) return value;
  return undefined;
}

// Runs on every request: attaches the logged-in user (or null) to the request and
// to the templates, where the header uses it for the navigation links.
function loadUser(req, res, next) {
  const sessionId = readCookie(req, SESSION_COOKIE);
  req.user = (sessionId && sessions.get(sessionId)) || null;
  res.locals.currentUser = req.user;
  next();
}

// Staff-only check. Not logged in: go to the login page and come back afterwards.
// Logged in without the staff role: 403.
function requireStaff(req, res, next) {
  if (!req.user) {
    // A form post cannot be repeated by a redirect, so those return to the staff home.
    const target = req.method === 'GET' ? safeNext(req.originalUrl) : undefined;
    return res.redirect('/login?next=' + encodeURIComponent(target || '/staff'));
  }
  if (req.user.role !== 'staff') {
    return res.status(403).render('forbidden', { title: '沒有權限' });
  }
  next();
}

function requireStudent(req, res, next) {
  if (!req.user) {
    const target = req.method === 'GET' ? safeNext(req.originalUrl) : undefined;
    return res.redirect('/login?next=' + encodeURIComponent(target || '/card'));
  }
  if (req.user.role !== 'student') {
    return res.status(403).render('forbidden', { title: '沒有權限' });
  }
  next();
}

function requireKiosk(req, res, next) {
  if (!req.user) {
    const target = req.method === 'GET' ? safeNext(req.originalUrl) : undefined;
    return res.redirect('/login?next=' + encodeURIComponent(target || '/kiosk'));
  }
  if (req.user.role !== 'kiosk') {
    return res.status(403).render('forbidden', { title: '沒有權限' });
  }
  next();
}

const router = express.Router();

// The login page follows the English / Chinese choice (FP-105); `error` is a text key.
function renderLogin(res, { status = 200, error = null, username = '', next = '' } = {}) {
  const t = res.locals.t || (key => ({ 'login.title': '登入', 'login.missing': '請輸入帳號和密碼', 'login.invalid': '帳號或密碼錯誤' })[key]);
  res.status(status).render('login', { title: t('login.title'), error: error && t(error), username, next });
}

router.get('/login', (req, res) => {
  renderLogin(res, { next: safeNext(req.query.next) || '' });
});

// Wrong or empty input stays on the login page with a message; no session is created.
router.post('/login', (req, res) => {
  const username = typeof req.body.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const next = safeNext(req.body.next) || '';
  if (!username || !password) {
    return renderLogin(res, { status: 400, error: 'login.missing', username, next });
  }
  const user = authenticate(username, password) || authenticateKiosk(username, password);
  if (!user) {
    return renderLogin(res, { status: 401, error: 'login.invalid', username, next });
  }
  endSession(req);
  startSession(res, user);
  if (user.role === 'staff') {
    return res.redirect(303, next && next.startsWith('/staff') ? next : '/staff');
  }
  if (user.role === 'kiosk') {
    return res.redirect(303, next && next.startsWith('/kiosk') ? next : '/kiosk');
  }
  res.redirect(303, next && next.startsWith('/card') ? next : '/');
});

router.post('/logout', (req, res) => {
  endSession(req);
  res.clearCookie(SESSION_COOKIE, COOKIE_OPTIONS);
  res.redirect(303, '/');
});

module.exports = {
  router,
  loadUser,
  requireStaff,
  requireStudent,
  requireKiosk,
  safeNext,
  SESSION_COOKIE,
};
