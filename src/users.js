// Demo user accounts (FP-15): password hashing, seed data and lookups.
// All accounts are fictional; there are no real students, staff or passwords.
const crypto = require('crypto');
const { db } = require('./db');

const STUDENT_PASSWORD = 'student-demo';
const STAFF_PASSWORD = 'staff-demo';
const KIOSK_PASSWORD = 'kiosk-demo';

const DEMO_USERS = [
  ...['01', '02', '03', '04', '05', '06'].map(n => ({
    username: `student${n}`,
    displayName: `示範學生 ${n}`,
    studentNumber: `000000${n}`,
    role: 'student',
    password: STUDENT_PASSWORD,
  })),
  { username: 'staff01', displayName: '櫃台人員 01', role: 'staff', password: STAFF_PASSWORD },
  { username: 'staff02', displayName: '櫃台人員 02', role: 'staff', password: STAFF_PASSWORD },
];

const DEMO_KIOSKS = [
  { username: 'kiosk01', displayName: '學生登記站 01', password: KIOSK_PASSWORD },
];

// Stored format: "scrypt$<salt hex>$<hash hex>".
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// Add missing demo accounts and backfill the numbers on older demo student accounts.
function seedDemoUsers() {
  const exists = db.prepare('SELECT 1 FROM users WHERE username = ?');
  const insert = db.prepare(
    'INSERT INTO users (username, display_name, role, password_hash, student_number) VALUES (?, ?, ?, ?, ?)'
  );
  const backfill = db.prepare(`
    UPDATE users SET student_number = ? WHERE username = ? AND role = 'student' AND student_number IS NULL
  `);
  const kioskExists = db.prepare('SELECT 1 FROM kiosk_accounts WHERE username = ?');
  const insertKiosk = db.prepare(
    'INSERT INTO kiosk_accounts (username, display_name, password_hash) VALUES (?, ?, ?)'
  );
  db.transaction(() => {
    for (const user of DEMO_USERS) {
      if (!exists.get(user.username)) {
        insert.run(user.username, user.displayName, user.role, hashPassword(user.password), user.studentNumber ?? null);
      } else if (user.studentNumber) {
        backfill.run(user.studentNumber, user.username);
      }
    }
    for (const kiosk of DEMO_KIOSKS) {
      if (!kioskExists.get(kiosk.username)) {
        insertKiosk.run(kiosk.username, kiosk.displayName, hashPassword(kiosk.password));
      }
    }
  }).immediate();
}

function findUserByUsername(username) {
  return db
    .prepare('SELECT user_id, username, display_name, role, password_hash FROM users WHERE username = ?')
    .get(username);
}

function findKioskByUsername(username) {
  return db
    .prepare("SELECT kiosk_id, username, display_name, 'kiosk' AS role, password_hash FROM kiosk_accounts WHERE username = ?")
    .get(username);
}

// Used when the username does not exist, so a wrong username takes as long as
// a wrong password and the response does not reveal which accounts exist.
const DUMMY_HASH = hashPassword(crypto.randomBytes(16).toString('hex'));

// Returns the user (without the hash) when the username and password match, otherwise undefined.
function authenticate(username, password) {
  const user = findUserByUsername(username);
  const ok = verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) return undefined;
  const { password_hash, ...publicUser } = user;
  return publicUser;
}

function authenticateKiosk(username, password) {
  const kiosk = findKioskByUsername(username);
  const ok = verifyPassword(password, kiosk ? kiosk.password_hash : DUMMY_HASH);
  if (!kiosk || !ok) return undefined;
  const { password_hash, ...publicKiosk } = kiosk;
  return publicKiosk;
}

module.exports = {
  DEMO_USERS,
  DEMO_KIOSKS,
  STUDENT_PASSWORD,
  STAFF_PASSWORD,
  KIOSK_PASSWORD,
  hashPassword,
  verifyPassword,
  seedDemoUsers,
  findUserByUsername,
  findKioskByUsername,
  authenticate,
  authenticateKiosk,
};
