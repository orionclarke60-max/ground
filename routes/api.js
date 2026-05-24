const express = require('express');
const router  = express.Router();
const Anthropic = require('@anthropic-ai/sdk').default;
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
// GOOGLE CALENDAR
// ════════════════════════════════════════════════════════════════════════════

const GCAL_AUTH   = 'https://accounts.google.com/o/oauth2/v2/auth';
const GCAL_TOKEN  = 'https://oauth2.googleapis.com/token';
const GCAL_EVENTS = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

function gcalRedirectUri(req) {
  return process.env.GOOGLE_REDIRECT_URI ||
    `${req.protocol}://${req.get('host')}/api/gcal/callback`;
}

async function refreshGcalToken(req) {
  const refresh = db.getSetting('gcal_refresh_token');
  if (!refresh) return null;
  const r = await fetch(GCAL_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refresh,
      client_id:     process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      grant_type:    'refresh_token',
    }),
  });
  const t = await r.json();
  if (t.error) return null;
  db.setSetting('gcal_access_token', t.access_token);
  return t.access_token;
}

// GET /api/gcal/status
router.get('/gcal/status', wrap((req, res) => {
  res.json({ connected: !!db.getSetting('gcal_access_token') });
}));

// GET /api/gcal/auth  — starts OAuth flow
router.get('/gcal/auth', (req, res) => {
  if (!process.env.GOOGLE_CLIENT_ID) {
    return res.status(503).send('Add GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET to .env and restart.');
  }
  const params = new URLSearchParams({
    client_id:     process.env.GOOGLE_CLIENT_ID,
    redirect_uri:  gcalRedirectUri(req),
    response_type: 'code',
    scope:         'https://www.googleapis.com/auth/calendar.readonly',
    access_type:   'offline',
    prompt:        'consent',
  });
  res.redirect(`${GCAL_AUTH}?${params}`);
});

// GET /api/gcal/callback  — OAuth callback, exchanges code for tokens
router.get('/gcal/callback', wrap(async (req, res) => {
  const { code, error } = req.query;
  if (error || !code) return res.redirect('/?gcal=error');
  const r = await fetch(GCAL_TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id:     process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri:  gcalRedirectUri(req),
      grant_type:    'authorization_code',
    }),
  });
  const t = await r.json();
  if (t.error) return res.redirect('/?gcal=error');
  db.setSetting('gcal_access_token', t.access_token);
  if (t.refresh_token) db.setSetting('gcal_refresh_token', t.refresh_token);
  res.redirect('/?gcal=connected');
}));

// GET /api/gcal/events  — today's events
router.get('/gcal/events', wrap(async (req, res) => {
  let token = db.getSetting('gcal_access_token');
  if (!token) return res.json({ connected: false, events: [] });

  const start = new Date(); start.setHours(0,0,0,0);
  const end   = new Date(); end.setHours(23,59,59,999);
  const qs = new URLSearchParams({
    timeMin: start.toISOString(), timeMax: end.toISOString(),
    singleEvents: 'true', orderBy: 'startTime', maxResults: '25',
  });

  let resp = await fetch(`${GCAL_EVENTS}?${qs}`, { headers: { Authorization: `Bearer ${token}` } });

  // Token expired → try refresh once
  if (resp.status === 401) {
    token = await refreshGcalToken(req);
    if (!token) return res.json({ connected: false, events: [] });
    resp = await fetch(`${GCAL_EVENTS}?${qs}`, { headers: { Authorization: `Bearer ${token}` } });
  }

  if (!resp.ok) return res.json({ connected: true, events: [], error: `Calendar API ${resp.status}` });

  const data = await resp.json();
  const events = (data.items || []).map(e => ({
    id:     e.id,
    title:  e.summary || '(No title)',
    start:  e.start?.dateTime || e.start?.date || null,
    end:    e.end?.dateTime   || e.end?.date   || null,
    allDay: !e.start?.dateTime,
    color:  e.colorId || null,
  }));
  res.json({ connected: true, events });
}));

// DELETE /api/gcal/disconnect
router.delete('/gcal/disconnect', wrap((req, res) => {
  db.setSetting('gcal_access_token',  '');
  db.setSetting('gcal_refresh_token', '');
  res.json({ ok: true });
}));

module.exports = router;
