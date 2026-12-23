// מסד הנתונים: קובץ SQLite אחד. SQLite מגיע עם Node.js, אז אין מה להתקין.
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

function openDb(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  // UNIQUE (owner, request_id): אותה בקשה של אותו משתמש לא יכולה להישמר פעמיים.
  db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      id          INTEGER PRIMARY KEY,
      owner       TEXT NOT NULL,
      request_id  TEXT NOT NULL,
      product     TEXT NOT NULL,
      quantity    INTEGER NOT NULL CHECK (quantity > 0),
      pickup_time TEXT,
      UNIQUE (owner, request_id)
    )`);
  return db;
}

module.exports = { openDb };
