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

module.exports = { db, DB_PATH };
