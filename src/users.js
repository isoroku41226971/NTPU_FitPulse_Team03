// Demo user accounts (FP-15): password hashing, seed data and lookups.
// All accounts are fictional; there are no real students, staff or passwords.
const crypto = require('crypto');
const { db } = require('./db');

const STUDENT_PASSWORD = 'student-demo';
const STAFF_PASSWORD = 'staff-demo';

const DEMO_USERS = [
  ...['01', '02', '03', '04', '05', '06'].map(n => ({
    username: `student${n}`,
    displayName: `示範學生 ${n}`,
    role: 'student',
    password: STUDENT_PASSWORD,
  })),
  { username: 'staff01', displayName: '櫃台人員 01', role: 'staff', password: STAFF_PASSWORD },
  { username: 'staff02', displayName: '櫃台人員 02', role: 'staff', password: STAFF_PASSWORD },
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

// Adds any demo account that is missing. Existing accounts are left unchanged,
// so restarting the server never resets anything.
function seedDemoUsers() {
  const exists = db.prepare('SELECT 1 FROM users WHERE username = ?');
  const insert = db.prepare(
    'INSERT INTO users (username, display_name, role, password_hash) VALUES (?, ?, ?, ?)'
  );
  for (const user of DEMO_USERS) {
    if (!exists.get(user.username)) {
      insert.run(user.username, user.displayName, user.role, hashPassword(user.password));
    }
  }
}

function findUserByUsername(username) {
  return db
    .prepare('SELECT user_id, username, display_name, role, password_hash FROM users WHERE username = ?')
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

module.exports = {
  DEMO_USERS,
  STUDENT_PASSWORD,
  STAFF_PASSWORD,
  hashPassword,
  verifyPassword,
  seedDemoUsers,
  findUserByUsername,
  authenticate,
};
