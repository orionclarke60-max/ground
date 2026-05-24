require('dotenv').config();
const express = require('express');
const path    = require('path');
const fs      = require('fs');

const app  = express();
const PORT = process.env.PORT || 3000;

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ── API routes ────────────────────────────────────────────────────────────────
app.use('/api', require('./routes/api'));

// ── SPA fallback (serve index.html for any non-API route) ─────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ── Icon generation on first run ──────────────────────────────────────────────
async function ensureIcons() {
  const iconDir  = path.join(__dirname, 'public', 'icons');
  const sentinel = path.join(iconDir, 'icon-512.png');
  if (!fs.existsSync(sentinel)) {
    console.log('📐  Generating icons...');
    try {
      require('./generate-icons');
      console.log('✅  Icons generated');
    } catch (e) {
      console.warn('⚠️  Icon generation failed (canvas may need a rebuild):', e.message);
      console.warn('   Run: npm rebuild canvas');
    }
  }
}

// ── Start ─────────────────────────────────────────────────────────────────────
ensureIcons().then(() => {
  app.listen(PORT, () => {
    const interfaces = require('os').networkInterfaces();
    let localIP = 'localhost';
    Object.values(interfaces).flat().forEach(i => {
      if (i.family === 'IPv4' && !i.internal) localIP = i.address;
    });

    console.log('\n⛰️  GROUND is running\n');
    console.log(`   Local:   http://localhost:${PORT}`);
    console.log(`   Network: http://${localIP}:${PORT}  ← open this on your phone\n`);
    if (!process.env.ANTHROPIC_API_KEY) {
      console.warn('   ⚠️  No ANTHROPIC_API_KEY found — AI features will be disabled.');
      console.warn('   Add it to .env and restart.\n');
    }
  });
});

// ── Graceful shutdown ────────────────────────────────────────────────────────
['SIGINT','SIGTERM'].forEach(sig => process.on(sig, () => { console.log('\nShutting down.'); process.exit(0); }));
