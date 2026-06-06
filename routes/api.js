const express = require('express');
const router  = express.Router();
const Anthropic = require('@anthropic-ai/sdk').default;
const ical = require('node-ical');
const db = require('../db');

// ── Anthropic client (lazy — initialised on first request) ────────────────────
let _ai = null;
function ai() {
  if (!_ai) _ai = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  return _ai;
}

const today = () => new Date().toISOString().split('T')[0];

// ── Helper ────────────────────────────────────────────────────────────────────
function wrap(fn) {
  return async (req, res) => {
    try { await fn(req, res); }
    catch (e) {
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  };
}

// ════════════════════════════════════════════════════════════════════════════
// GYM
// ════════════════════════════════════════════════════════════════════════════

// GET /api/gym/logs?date=YYYY-MM-DD
router.get('/gym/logs', wrap((req, res) => {
  const date = req.query.date || today();
  res.json(db.getGymLogs(date));
}));

// POST /api/gym/logs  { date, exercise, weight, reps, sets }
// Smart upsert: replaces today's entry for the same exercise only when the new
// weight is strictly higher.  Returns { ok, id, replaced, skipped }.
router.post('/gym/logs', wrap((req, res) => {
  const { date = today(), exercise, weight = 0, reps, sets = 1 } = req.body;
  if (!exercise || !reps) return res.status(400).json({ error: 'exercise and reps required' });
  const result = db.upsertGymLog(date, String(exercise).trim(), Number(weight), Number(reps), Number(sets));
  if (!result.skipped) db.incrementStreak('gym');
  res.json({ ok: true, id: result.id, replaced: result.replaced, skipped: result.skipped });
}));

// PATCH /api/gym/logs/:id  { weight, reps, sets }  — direct edit, bypasses weight guard
router.patch('/gym/logs/:id', wrap((req, res) => {
  const { weight = 0, reps, sets = 1 } = req.body;
  if (!reps) return res.status(400).json({ error: 'reps required' });
  db.updateGymLog(Number(req.params.id), Number(weight), Number(reps), Number(sets));
  res.json({ ok: true });
}));

// GET /api/gym/history/:exercise
router.get('/gym/history/:exercise', wrap((req, res) => {
  res.json(db.getExerciseHistory(req.params.exercise));
}));

// GET /api/gym/exercises
router.get('/gym/exercises', wrap((req, res) => {
  res.json(db.getDistinctExercises());
}));

// DELETE /api/gym/logs/:id
router.delete('/gym/logs/:id', wrap((req, res) => {
  db.deleteGymLog(Number(req.params.id));
  res.json({ ok: true });
}));

// DELETE /api/gym/exercises/:exercise  — wipes ALL logs for that exercise name
router.delete('/gym/exercises/:exercise', wrap((req, res) => {
  db.deleteExerciseAllLogs(req.params.exercise);
  res.json({ ok: true });
}));

// GET /api/gym/weekly
router.get('/gym/weekly', wrap((req, res) => {
  res.json(db.getWeeklyData());
}));

// GET /api/gym/daily  — best weight per exercise per day, trailing 7 days
router.get('/gym/daily', wrap((req, res) => {
  res.json(db.getDailyBest());
}));

// GET /api/gym/allbest  — all-time best weight per exercise
router.get('/gym/allbest', wrap((req, res) => {
  res.json(db.getAllTimeBest());
}));

// ════════════════════════════════════════════════════════════════════════════
// TASKS
// ════════════════════════════════════════════════════════════════════════════

// GET /api/tasks
router.get('/tasks', wrap((req, res) => {
  res.json(db.getTasks());
}));

// POST /api/tasks  { type, text }
router.post('/tasks', wrap((req, res) => {
  const { type, text } = req.body;
  if (!type || !text) return res.status(400).json({ error: 'type and text required' });
  const info = db.addTask(String(type), String(text).trim());
  res.json({ id: info.lastInsertRowid, ok: true });
}));

// PATCH /api/tasks/:id  { done: bool }
router.patch('/tasks/:id', wrap((req, res) => {
  db.updateTask(Number(req.params.id), req.body.done);
  res.json({ ok: true });
}));

// DELETE /api/tasks/:id
router.delete('/tasks/:id', wrap((req, res) => {
  db.deleteTask(Number(req.params.id));
  res.json({ ok: true });
}));

// ════════════════════════════════════════════════════════════════════════════
// BUSINESS
// ════════════════════════════════════════════════════════════════════════════

// GET /api/business/current
router.get('/business/current', wrap((req, res) => {
  res.json(db.getLatestSnapshot());
}));

// POST /api/business/snapshot  { goal, current_revenue, leads, deals }
router.post('/business/snapshot', wrap((req, res) => {
  const prev = db.getLatestSnapshot();
  const { goal = prev.goal, current_revenue = prev.current_revenue, leads = prev.leads, deals = prev.deals } = req.body;
  db.addSnapshot(today(), Number(goal), Number(current_revenue), Number(leads), Number(deals));
  db.incrementStreak('business');
  res.json({ ok: true });
}));

// GET /api/business/history
router.get('/business/history', wrap((req, res) => {
  res.json(db.getSnapshotHistory());
}));

// ════════════════════════════════════════════════════════════════════════════
// STREAKS
// ════════════════════════════════════════════════════════════════════════════

// GET /api/streaks
router.get('/streaks', wrap((req, res) => {
  res.json(db.getStreaks());
}));

// POST /api/streaks/increment  { type: 'gym'|'business' }
router.post('/streaks/increment', wrap((req, res) => {
  const { type } = req.body;
  if (!['gym','business'].includes(type)) return res.status(400).json({ error: 'invalid type' });
  db.incrementStreak(type);
  res.json({ ok: true });
}));

// ════════════════════════════════════════════════════════════════════════════
// SETTINGS
// ════════════════════════════════════════════════════════════════════════════

// GET /api/settings
router.get('/settings', wrap((req, res) => {
  res.json({
    has_api_key: !!process.env.ANTHROPIC_API_KEY,
    user_name:   db.getSetting('user_name') || ''
  });
}));

// POST /api/settings  { user_name? }
router.post('/settings', wrap((req, res) => {
  if (req.body.user_name !== undefined) db.setSetting('user_name', req.body.user_name);
  res.json({ ok: true });
}));

// ════════════════════════════════════════════════════════════════════════════
// AI PROXY
// ════════════════════════════════════════════════════════════════════════════

// POST /api/ai  { messages, system? }
router.post('/ai', wrap(async (req, res) => {
  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(503).json({ error: 'No ANTHROPIC_API_KEY set on server. Add it to .env and restart.' });
  }

  const { messages, system } = req.body;
  if (!messages || !Array.isArray(messages)) return res.status(400).json({ error: 'messages array required' });

  const params = {
    model:      'claude-sonnet-4-6',
    max_tokens: 1024,
    messages
  };
  if (system) params.system = system;

  const response = await ai().messages.create(params);
  res.json(response);
}));

// ════════════════════════════════════════════════════════════════════════════
// GOOGLE CALENDAR  (iCal / no-credentials approach)
// ════════════════════════════════════════════════════════════════════════════

async function getTodayEventsFromIcal(rawUrl) {
  const url = rawUrl.replace(/^webcal:\/\//, 'https://');
  const events = await ical.async.fromURL(url);
  const todayStr = new Date().toISOString().split('T')[0];
  const dayStart = new Date(todayStr + 'T00:00:00');
  const dayEnd   = new Date(todayStr + 'T23:59:59');

  const results = [];
  for (const ev of Object.values(events)) {
    if (ev.type !== 'VEVENT') continue;
    try {
      if (ev.rrule) {
        // Expand recurring event to find today's occurrence
        const occurrences = ev.rrule.between(dayStart, dayEnd, true);
        if (occurrences.length > 0) {
          const start = occurrences[0];
          results.push({
            id:     ev.uid + '_' + start.toISOString(),
            title:  ev.summary || '(No title)',
            start:  start.toISOString(),
            end:    null,
            allDay: !(ev.start instanceof Date && ev.start.getHours),
            color:  null,
          });
        }
      } else {
        const start = new Date(ev.start);
        const end   = new Date(ev.end || ev.start);
        if (start <= dayEnd && end >= dayStart) {
          const allDay = ev.start && ev.start.dateOnly;
          results.push({
            id:     ev.uid,
            title:  ev.summary || '(No title)',
            start:  allDay ? null : start.toISOString(),
            end:    allDay ? null : end.toISOString(),
            allDay: !!allDay,
            color:  null,
          });
        }
      }
    } catch(e) { /* skip malformed events */ }
  }
  return results.sort((a, b) => (a.allDay ? -1 : 0) - (b.allDay ? -1 : 0) || (a.start || '').localeCompare(b.start || ''));
}

// GET /api/gcal/status
router.get('/gcal/status', wrap((req, res) => {
  const connected = !!(db.getSetting('gcal_embed_url') || db.getSetting('gcal_ical_url'));
  res.json({ connected });
}));

// POST /api/gcal/embed  — save embed URL
router.post('/gcal/embed', wrap((req, res) => {
  const { url } = req.body;
  if (!url) return res.status(400).json({ error: 'url required' });
  db.setSetting('gcal_embed_url', String(url).trim());
  db.setSetting('gcal_ical_url', '');
  res.json({ ok: true });
}));

// POST /api/gcal/ical  — save iCal URL (no OAuth needed)
router.post('/gcal/ical', wrap(async (req, res) => {
  const { url } = req.body;
  if (!url) return res.status(400).json({ error: 'url required' });
  const normalized = String(url).trim().replace(/^webcal:\/\//, 'https://');
  try { await ical.async.fromURL(normalized); } catch(e) {
    return res.status(400).json({ error: 'Could not fetch calendar — check the URL and try again' });
  }
  db.setSetting('gcal_ical_url', normalized);
  db.setSetting('gcal_embed_url', '');
  res.json({ ok: true });
}));

// GET /api/gcal/events  — returns embedUrl or today's events from iCal
router.get('/gcal/events', wrap(async (req, res) => {
  const embedUrl = db.getSetting('gcal_embed_url');
  if (embedUrl) return res.json({ connected: true, embedUrl, events: [] });

  const icalUrl = db.getSetting('gcal_ical_url');
  if (!icalUrl) return res.json({ connected: false, events: [] });
  try {
    const events = await getTodayEventsFromIcal(icalUrl);
    res.json({ connected: true, events });
  } catch(e) {
    res.json({ connected: false, events: [], error: e.message });
  }
}));

// DELETE /api/gcal/disconnect
router.delete('/gcal/disconnect', wrap((req, res) => {
  db.setSetting('gcal_ical_url', '');
  db.setSetting('gcal_embed_url', '');
  res.json({ ok: true });
}));

module.exports = router;
