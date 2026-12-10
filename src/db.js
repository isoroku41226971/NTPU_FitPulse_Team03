// SQLite connection.
// The database is a single file (data/fitpulse.db by default), so data
// survives page refreshes and application restarts.
// Tables are added by the stories that need them (venues, visits, waitlist, ...).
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

module.exports = { db, DB_PATH };
