// SQLite connection and schema.
// The database is a single file (data/fitpulse.db by default), so data
// survives page refreshes and application restarts.
// Each story adds the tables it needs here.
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'fitpulse.db');

if (DB_PATH !== ':memory:') {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
}

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Demo accounts (FP-15). Passwords are stored only as scrypt hashes.
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    user_id       INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL UNIQUE,
    display_name  TEXT    NOT NULL,
    role          TEXT    NOT NULL CHECK (role IN ('student', 'staff')),
    password_hash TEXT    NOT NULL,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
`);

// Persist occupancy; constraints also protect future check-in/out writes.
db.exec(`
  CREATE TABLE IF NOT EXISTS venues (
    venue_id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    capacity INTEGER NOT NULL CHECK (typeof(capacity) = 'integer' AND capacity > 0),
    current_count INTEGER NOT NULL DEFAULT 0
      CHECK (typeof(current_count) = 'integer' AND current_count BETWEEN 0 AND capacity)
  );
`);

// Visits (FP-19): one row per check-in. A visit with checked_out_at IS NULL means
// the student is inside. The headcount itself is stored in venues.current_count and
// is changed in the same transaction as the visit row, so the two always agree.
db.exec(`
  CREATE TABLE IF NOT EXISTS visits (
    visit_id       INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id        INTEGER NOT NULL REFERENCES users(user_id),
    venue_id       INTEGER NOT NULL REFERENCES venues(venue_id),
    checked_in_at  TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    checked_out_at TEXT,
    created_at     TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  -- A student can be inside only one venue at a time (design rule 2).
  CREATE UNIQUE INDEX IF NOT EXISTS visits_one_open_per_user
    ON visits (user_id) WHERE checked_out_at IS NULL;
  CREATE INDEX IF NOT EXISTS visits_venue ON visits (venue_id);
`);

// Upgrade existing FP-5 databases in place, preserving counts and visits.
if (!db.pragma('table_info(venues)').some(column => column.name === 'availability')) {
  db.exec(`ALTER TABLE venues ADD COLUMN availability TEXT NOT NULL DEFAULT '開放中'
    CHECK (availability IN ('開放中', '課程使用中', '維護中'))`);
}

db.transaction(() => {
  if (!db.pragma('table_info(venues)').some(column => column.name === 'temporary_capacity')) {
    db.exec(`ALTER TABLE venues ADD COLUMN temporary_capacity INTEGER
      CHECK (temporary_capacity IS NULL OR
        (typeof(temporary_capacity) = 'integer' AND temporary_capacity BETWEEN 1 AND capacity))`);
  }
}).immediate();

db.exec(`
  CREATE TABLE IF NOT EXISTS venue_announcements (
    venue_id INTEGER PRIMARY KEY REFERENCES venues(venue_id),
    message TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    published_by INTEGER NOT NULL REFERENCES users(user_id)
  );
  CREATE TABLE IF NOT EXISTS venue_reports (
    report_id INTEGER PRIMARY KEY,
    venue_id INTEGER NOT NULL REFERENCES venues(venue_id),
    user_id INTEGER NOT NULL REFERENCES users(user_id),
    category TEXT NOT NULL CHECK (category IN ('器材故障', '環境問題', '其他')),
    message TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    resolved_at TEXT
  );
`);

module.exports = { db, DB_PATH };
