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

// timeout: a connection that finds the database locked by another writer waits up
// to 5 s (better-sqlite3's default, written out here) instead of failing at once.
// Check-in relies on this: the later of two simultaneous check-ins waits, then
// sees the new count (FP-25).
const db = new Database(DB_PATH, { timeout: 5000 });
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Demo accounts (FP-15). Passwords are stored only as scrypt hashes.
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    user_id       INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL UNIQUE,
    display_name  TEXT    NOT NULL,
    role          TEXT    NOT NULL CHECK (role IN ('student', 'staff')),
    student_number TEXT,
    password_hash TEXT    NOT NULL,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
`);

db.transaction(() => {
  if (!db.pragma('table_info(users)').some(column => column.name === 'student_number')) {
    db.exec('ALTER TABLE users ADD COLUMN student_number TEXT');
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_student_number ON users (student_number)');
}).immediate();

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

// Synthetic analytics history is separate from the live check-in records.
db.exec(`
  CREATE TABLE IF NOT EXISTS peak_hour_demo_visits (
    venue_id INTEGER NOT NULL REFERENCES venues(venue_id),
    entered_at TEXT NOT NULL,
    left_at TEXT NOT NULL CHECK (left_at > entered_at)
  );
  CREATE INDEX IF NOT EXISTS peak_hour_demo_visits_venue_time
    ON peak_hour_demo_visits (venue_id, entered_at, left_at);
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
  if (!db.pragma('table_info(venues)').some(column => column.name === 'temporary_capacity_until')) {
    db.exec('ALTER TABLE venues ADD COLUMN temporary_capacity_until INTEGER');
  }
  if (!db.pragma('table_info(venues)').some(column => column.name === 'temporary_capacity_reason')) {
    db.exec('ALTER TABLE venues ADD COLUMN temporary_capacity_reason TEXT');
  }
  if (!db.pragma('table_info(venues)').some(column => column.name === 'closure_reason')) {
    db.exec('ALTER TABLE venues ADD COLUMN closure_reason TEXT');
  }
  if (!db.pragma('table_info(venues)').some(column => column.name === 'closure_until')) {
    db.exec('ALTER TABLE venues ADD COLUMN closure_until INTEGER');
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS venue_closure_schedules (
      venue_id INTEGER PRIMARY KEY REFERENCES venues(venue_id),
      availability TEXT NOT NULL CHECK (availability IN ('課程使用中', '維護中')),
      reason TEXT NOT NULL,
      starts_at INTEGER NOT NULL,
      ends_at INTEGER NOT NULL CHECK (ends_at > starts_at)
    );
  `);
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

db.transaction(() => {
  if (!db.pragma('table_info(venues)').some(column => column.name === 'availability_changed_at')) {
    db.exec('ALTER TABLE venues ADD COLUMN availability_changed_at INTEGER');
  }
  if (!db.pragma('table_info(venues)').some(column => column.name === 'reopened_notice_until')) {
    db.exec('ALTER TABLE venues ADD COLUMN reopened_notice_until INTEGER');
  }
  if (!db.pragma('table_info(venue_reports)').some(column => column.name === 'merged_into')) {
    db.exec('ALTER TABLE venue_reports ADD COLUMN merged_into INTEGER REFERENCES venue_reports(report_id)');
  }
  if (!db.pragma('table_info(venue_reports)').some(column => column.name === 'status')) {
    db.exec(`ALTER TABLE venue_reports ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'
      CHECK (status IN ('pending', 'in_progress', 'resolved'))`);
  }
  if (!db.pragma('table_info(venue_reports)').some(column => column.name === 'staff_note')) {
    db.exec("ALTER TABLE venue_reports ADD COLUMN staff_note TEXT NOT NULL DEFAULT ''");
  }
  db.exec("UPDATE venue_reports SET status = 'resolved' WHERE resolved_at IS NOT NULL AND status <> 'resolved'");
}).immediate();

db.exec(`
  CREATE INDEX IF NOT EXISTS venue_reports_merged_into ON venue_reports(merged_into);
  CREATE TABLE IF NOT EXISTS venue_report_photos (
    report_id INTEGER PRIMARY KEY REFERENCES venue_reports(report_id),
    content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png')),
    contents BLOB NOT NULL CHECK (length(contents) BETWEEN 1 AND 2097152)
  );
  CREATE TABLE IF NOT EXISTS dashboard_bulletins (
    bulletin_id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('closure', 'campus')),
    venue_id INTEGER REFERENCES venues(venue_id),
    message TEXT NOT NULL,
    starts_at INTEGER NOT NULL,
    ends_at INTEGER NOT NULL CHECK (ends_at > starts_at),
    published_by INTEGER NOT NULL REFERENCES users(user_id),
    withdrawn_at INTEGER,
    CHECK ((kind = 'closure' AND venue_id IS NOT NULL) OR (kind = 'campus' AND venue_id IS NULL))
  );
  CREATE TABLE IF NOT EXISTS venue_availability_history (
    event_id INTEGER PRIMARY KEY,
    venue_id INTEGER NOT NULL REFERENCES venues(venue_id),
    availability TEXT NOT NULL,
    changed_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE INDEX IF NOT EXISTS venue_availability_history_venue
    ON venue_availability_history(venue_id, changed_at, event_id);
  INSERT INTO venue_availability_history (venue_id, availability)
    SELECT venue_id, availability FROM venues v WHERE availability <> '開放中'
      AND NOT EXISTS (SELECT 1 FROM venue_availability_history h WHERE h.venue_id = v.venue_id);
  CREATE TRIGGER IF NOT EXISTS venues_log_availability
    AFTER UPDATE OF availability ON venues WHEN OLD.availability <> NEW.availability
    BEGIN
      INSERT INTO venue_availability_history (venue_id, availability) VALUES (NEW.venue_id, NEW.availability);
    END;
  CREATE TABLE IF NOT EXISTS venue_setting_logs (
    log_id         INTEGER PRIMARY KEY AUTOINCREMENT,
    venue_id       INTEGER NOT NULL REFERENCES venues(venue_id),
    setting_type   TEXT    NOT NULL CHECK (setting_type IN ('availability', 'capacity', 'announcement')),
    action         TEXT    NOT NULL,
    previous_value TEXT    NOT NULL DEFAULT '',
    new_value      TEXT    NOT NULL DEFAULT '',
    detail         TEXT    NOT NULL DEFAULT '',
    changed_by     INTEGER REFERENCES users(user_id),
    changed_at     INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS venue_setting_logs_time
    ON venue_setting_logs (changed_at DESC, log_id DESC);
  CREATE INDEX IF NOT EXISTS venue_setting_logs_venue
    ON venue_setting_logs (venue_id, setting_type, changed_at DESC);
  CREATE TABLE IF NOT EXISTS kiosk_accounts (
    kiosk_id      INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL UNIQUE,
    display_name  TEXT    NOT NULL,
    password_hash TEXT    NOT NULL,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE TABLE IF NOT EXISTS student_cards (
    user_id  INTEGER PRIMARY KEY REFERENCES users(user_id),
    card_uid TEXT    NOT NULL UNIQUE,
    bound_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
`);

// Waitlist (FP-51, S7). One row per time a student joins a venue's waitlist.
// status: 'waiting' (in the queue), 'held' (S8: the freed place is held for this
// student until held_until, epoch ms), 'done' (checked in), 'cancelled' (left the
// queue), 'expired' (S8: did not come in time), 'skipped' (S8: reached the daily
// check-in limit, so cannot come today). The queue order is entry_id.
// A database made before S8 has no 'skipped' in its CHECK; SQLite cannot change a
// CHECK in place, so that table is rebuilt once with the same rows.
const oldWaitlist = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'waitlist_entries'").get();
if (oldWaitlist && !oldWaitlist.sql.includes("'skipped'")) {
  db.transaction(() => {
    db.exec('DROP INDEX IF EXISTS waitlist_one_active_per_venue; DROP INDEX IF EXISTS waitlist_queue;');
    db.exec('ALTER TABLE waitlist_entries RENAME TO waitlist_entries_before_s8');
  })();
}
db.exec(`
  CREATE TABLE IF NOT EXISTS waitlist_entries (
    entry_id   INTEGER PRIMARY KEY AUTOINCREMENT,
    venue_id   INTEGER NOT NULL REFERENCES venues(venue_id),
    user_id    INTEGER NOT NULL REFERENCES users(user_id),
    status     TEXT    NOT NULL DEFAULT 'waiting'
      CHECK (status IN ('waiting', 'held', 'done', 'cancelled', 'expired', 'skipped')),
    joined_at  TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    held_until INTEGER,
    ended_at   TEXT
  );
  -- A student can be in a venue's queue only once at a time (design rule, S7).
  CREATE UNIQUE INDEX IF NOT EXISTS waitlist_one_active_per_venue
    ON waitlist_entries (venue_id, user_id) WHERE status IN ('waiting', 'held');
  CREATE INDEX IF NOT EXISTS waitlist_queue ON waitlist_entries (venue_id, status, entry_id);
`);
if (oldWaitlist && !oldWaitlist.sql.includes("'skipped'")) {
  db.transaction(() => {
    db.exec(`INSERT INTO waitlist_entries (entry_id, venue_id, user_id, status, joined_at, held_until, ended_at)
      SELECT entry_id, venue_id, user_id, status, joined_at, held_until, ended_at FROM waitlist_entries_before_s8;
      DROP TABLE waitlist_entries_before_s8;`);
  })();
}

module.exports = { db, DB_PATH };
