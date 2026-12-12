// Student card binding (FP-97 / S26): allows students to bind/unbind an RFID or
// student ID card UID to their account for self-service kiosk check-in/out.
const express = require('express');
const { db } = require('./db');

function normalizeCardUid(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[\s:-]+/g, '').toUpperCase();
  return /^[A-Z0-9]{4,32}$/.test(cleaned) ? cleaned : null;
}

function getStudentCard(userId) {
  return db
    .prepare('SELECT user_id, card_uid, bound_at FROM student_cards WHERE user_id = ?')
    .get(userId);
}

function findStudentByCardUid(rawUid) {
  const uid = normalizeCardUid(rawUid);
  if (!uid) return null;
  return db.prepare(`
    SELECT u.user_id, u.username, u.display_name, c.card_uid, c.bound_at
    FROM student_cards c
    JOIN users u ON u.user_id = c.user_id
    WHERE c.card_uid = ? AND u.role = 'student'
  `).get(uid) || null;
}

function hasStudentNumberColumn() {
  return db.pragma('table_info(users)').some(column => column.name === 'student_number');
}

function findStudentByIdentifier(rawIdentifier) {
  if (typeof rawIdentifier !== 'string') return null;
  const identifier = rawIdentifier.trim();
  if (!identifier) return null;
  if (hasStudentNumberColumn()) {
    return db.prepare(`
      SELECT user_id, username, display_name, student_number
      FROM users
      WHERE role = 'student' AND (username = ? OR student_number = ?)
    `).get(identifier, identifier) || null;
  }
  return db.prepare(`
    SELECT user_id, username, display_name
    FROM users
    WHERE role = 'student' AND username = ?
  `).get(identifier) || null;
}

const bindStudentCardTransaction = db.transaction((userId, uid) => {
  const student = db
    .prepare("SELECT user_id, username, display_name FROM users WHERE user_id = ? AND role = 'student'")
    .get(userId);
  if (!student) return { error: 'unknown-student' };

  const owner = db
    .prepare('SELECT user_id FROM student_cards WHERE card_uid = ?')
    .get(uid);
  if (owner && owner.user_id !== userId) {
    return { error: 'card-in-use' };
  }

  db.prepare(`
    INSERT INTO student_cards (user_id, card_uid, bound_at)
    VALUES (?, ?, datetime('now', 'localtime'))
    ON CONFLICT(user_id) DO UPDATE SET
      card_uid = excluded.card_uid,
      bound_at = datetime('now', 'localtime')
  `).run(userId, uid);

  return { card: getStudentCard(userId) };
});

function bindStudentCard(userId, rawUid) {
  const uid = normalizeCardUid(rawUid);
  if (!uid) return { error: 'invalid-card' };
  return bindStudentCardTransaction.immediate(userId, uid);
}

function unbindStudentCard(userId) {
  return db.prepare('DELETE FROM student_cards WHERE user_id = ?').run(userId).changes > 0;
}

const studentCardRouter = express.Router();

function renderCardPage(res, req, { status = 200, message = null, error = null, cardInput = '' } = {}) {
  res.status(status).render('student-card', {
    title: '綁定學生證',
    card: getStudentCard(req.user.userId),
    message,
    error,
    cardInput,
  });
}

studentCardRouter.get('/', (req, res) => {
  const status = req.query.status;
  let message = null;
  if (status === 'bound') message = '已完成學生證卡片綁定，可至登記站刷卡進出場。';
  if (status === 'unbound') message = '已解除目前的學生證卡片綁定。';
  renderCardPage(res, req, { message });
});

studentCardRouter.post('/bind', (req, res) => {
  const raw = typeof req.body?.card_uid === 'string' ? req.body.card_uid : '';
  const result = bindStudentCard(req.user.userId, raw);
  if (result.error === 'invalid-card') {
    return renderCardPage(res, req, {
      status: 400,
      error: '請輸入有效的卡號（4–32 碼英數字，可由讀卡機直接掃描）。',
      cardInput: raw,
    });
  }
  if (result.error === 'card-in-use') {
    return renderCardPage(res, req, {
      status: 409,
      error: '這張卡片已綁定其他學生帳號，請先解除原本綁定。',
      cardInput: raw,
    });
  }
  if (result.error) {
    return renderCardPage(res, req, { status: 400, error: '無法完成綁定，請稍後再試。', cardInput: raw });
  }
  res.redirect(303, '/card?status=bound');
});

studentCardRouter.post('/unbind', (req, res) => {
  unbindStudentCard(req.user.userId);
  res.redirect(303, '/card?status=unbound');
});

module.exports = {
  studentCardRouter,
  normalizeCardUid,
  getStudentCard,
  findStudentByCardUid,
  findStudentByIdentifier,
  bindStudentCard,
  unbindStudentCard,
};
