'use strict';
/**
 * db.js — uses Node 22+ built-in sqlite (node:sqlite), zero native deps.
 */
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs   = require('fs');

// DATA_DIR priority:
//   1. DATA_DIR env var (set this in Railway to your volume mount path, e.g. /data)
//   2. /data when NODE_ENV=production (Fly.io / Railway default volume mount)
//   3. The project directory when running locally
const DATA_DIR = process.env.DATA_DIR
  || (process.env.NODE_ENV === 'production' ? '/data' : __dirname);
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(path.join(DATA_DIR, 'ground.db'));

// ── Schema ───────────────────────────────────────────────────────────────────
db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE TABLE IF NOT EXISTS gym_logs (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    date       TEXT NOT NULL,
    exercise   TEXT NOT NULL,
    weight     REAL DEFAULT 0,
    reps       INTEGER NOT NULL,
    sets       INTEGER DEFAULT 1,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    type       TEXT NOT NULL,
    text       TEXT NOT NULL,
    done       INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS business_snapshots (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    date            TEXT NOT NULL,
    goal            REAL DEFAULT 0,
    current_revenue REAL DEFAULT 0,
    leads           INTEGER DEFAULT 0,
    deals           INTEGER DEFAULT 0,
    created_at      TEXT DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS streaks (
    type         TEXT PRIMARY KEY,
    count        INTEGER DEFAULT 0,
    last_updated TEXT
  );

  INSERT OR IGNORE INTO streaks (type, count) VALUES ('gym',      0);
  INSERT OR IGNORE INTO streaks (type, count) VALUES ('business', 0);
`);

// ── Settings ─────────────────────────────────────────────────────────────────
function getSetting(key) {
  return db.prepare('SELECT value FROM settings WHERE key = ?').get(key)?.value ?? null;
}
function setSetting(key, val) {
  db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(key, String(val));
}

// ── Gym logs ──────────────────────────────────────────────────────────────────
function getGymLogs(date) {
  return db.prepare('SELECT * FROM gym_logs WHERE date = ? ORDER BY id ASC').all(date);
}

/**
 * Smart upsert: one best-weight row per exercise per day.
 * Returns { id, replaced, skipped }
 *   replaced: true  → existing row was overwritten with a higher weight
 *   skipped:  true  → incoming weight ≤ existing best, row unchanged
 *   (both false)    → first log for this exercise today (inserted)
 */
function upsertGymLog(date, exercise, weight, reps, sets) {
  const existing = db.prepare(
    'SELECT * FROM gym_logs WHERE date = ? AND exercise = ? ORDER BY weight DESC LIMIT 1'
  ).get(date, exercise);

  if (existing) {
    if (weight > existing.weight) {
      db.prepare(
        "UPDATE gym_logs SET weight = ?, reps = ?, sets = ?, created_at = datetime('now') WHERE id = ?"
      ).run(weight, reps, sets, existing.id);
      return { id: existing.id, replaced: true, skipped: false };
    }
    return { id: existing.id, replaced: false, skipped: true };
  }

  const info = db.prepare(
    'INSERT INTO gym_logs (date, exercise, weight, reps, sets) VALUES (?, ?, ?, ?, ?)'
  ).run(date, exercise, weight, reps, sets);
  return { id: info.lastInsertRowid, replaced: false, skipped: false };
}

/** Direct field update — bypasses the weight-comparison guard (used by the Edit UI). */
function updateGymLog(id, weight, reps, sets) {
  db.prepare('UPDATE gym_logs SET weight = ?, reps = ?, sets = ? WHERE id = ?')
    .run(weight, reps, sets, id);
}

function getExerciseHistory(exercise) {
  return db.prepare(
    'SELECT date, MAX(weight) AS weight, MAX(reps) AS reps FROM gym_logs WHERE exercise = ? GROUP BY date ORDER BY date ASC'
  ).all(exercise);
}
function getDistinctExercises() {
  return db.prepare('SELECT DISTINCT exercise FROM gym_logs ORDER BY exercise ASC')
           .all()
           .map(r => r.exercise);
}
function getWeeklyData() {
  return db.prepare(`
    SELECT exercise,
           strftime('%Y-W%W', date) AS week,
           MAX(weight)              AS max_weight
    FROM   gym_logs
    GROUP  BY exercise, week
    ORDER  BY exercise, week
  `).all();
}

/** Best weight per exercise per day for the trailing 7 days (for daily progress chart). */
function getDailyBest() {
  const d = new Date();
  d.setDate(d.getDate() - 6);
  const cutoff = d.toISOString().split('T')[0];
  return db.prepare(`
    SELECT exercise, date, MAX(weight) AS best_weight
    FROM   gym_logs
    WHERE  date >= ? AND weight > 0
    GROUP  BY exercise, date
    ORDER  BY exercise, date
  `).all(cutoff);
}

// ── Tasks ────────────────────────────────────────────────────────────────────
function deleteGymLog(id)          { db.prepare('DELETE FROM gym_logs WHERE id = ?').run(id); }
function deleteExerciseAllLogs(ex) { db.prepare('DELETE FROM gym_logs WHERE exercise = ?').run(ex); }

function getTasks()           { return db.prepare('SELECT * FROM tasks ORDER BY id ASC').all(); }
function addTask(type, text)  { return db.prepare('INSERT INTO tasks (type, text) VALUES (?, ?)').run(type, text); }
function updateTask(id, done) { db.prepare('UPDATE tasks SET done = ? WHERE id = ?').run(done ? 1 : 0, id); }
function deleteTask(id)       { db.prepare('DELETE FROM tasks WHERE id = ?').run(id); }

function getAllTimeBest() {
  return db.prepare('SELECT exercise, MAX(weight) AS best_weight FROM gym_logs GROUP BY exercise').all();
}

// ── Business snapshots ────────────────────────────────────────────────────────
function getLatestSnapshot() {
  return db.prepare('SELECT * FROM business_snapshots ORDER BY id DESC LIMIT 1').get()
    ?? { goal: 0, current_revenue: 0, leads: 0, deals: 0 };
}
function addSnapshot(date, goal, current_revenue, leads, deals) {
  db.prepare('INSERT INTO business_snapshots (date, goal, current_revenue, leads, deals) VALUES (?, ?, ?, ?, ?)')
    .run(date, goal, current_revenue, leads, deals);
}
function getSnapshotHistory() {
  return db.prepare('SELECT * FROM business_snapshots ORDER BY id DESC LIMIT 12').all().reverse();
}

// ── Streaks ───────────────────────────────────────────────────────────────────
function getStreaks() {
  const rows = db.prepare('SELECT * FROM streaks').all();
  return Object.fromEntries(rows.map(r => [r.type, r.count]));
}
function incrementStreak(type) {
  db.prepare("UPDATE streaks SET count = count + 1, last_updated = datetime('now') WHERE type = ?").run(type);
}

module.exports = {
  getSetting, setSetting,
  getGymLogs, upsertGymLog, updateGymLog, deleteGymLog, deleteExerciseAllLogs,
  getExerciseHistory, getDistinctExercises, getWeeklyData, getDailyBest, getAllTimeBest,
  getTasks, addTask, updateTask, deleteTask,
  getLatestSnapshot, addSnapshot, getSnapshotHistory,
  getStreaks, incrementStreak
};
