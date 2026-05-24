# GROUND — Personal Life OS

Gym progressive overload · Business metrics · Daily priorities · AI assistant

## Setup

```bash
cd ground
npm install
copy .env.example .env
```

Edit `.env` and add your Anthropic API key:
```
ANTHROPIC_API_KEY=sk-ant-...
PORT=3000
```

Then start:
```bash
npm start
```

Open **http://localhost:3000** in your browser.

---

## Install as a native app

### iPhone (Safari required)
1. Open `http://YOUR-COMPUTER-IP:3000` in Safari  
2. Tap **Share** → **Add to Home Screen** → **Add**  
3. GROUND appears on your home screen with the mountain icon

### Mac / Windows (Chrome or Edge)
1. Open `http://localhost:3000`  
2. Click the **install icon** in the address bar (looks like a monitor with a down arrow)  
3. App opens in its own window, appears in Dock / Start menu

### Android (Chrome)
1. Open in Chrome → three-dot menu → **Add to Home Screen**

---

## Find your local IP (to open on phone)

The server prints it on startup:
```
⛰️  GROUND is running

   Local:   http://localhost:3000
   Network: http://192.168.x.x:3000  ← open this on your phone
```

Your phone and computer must be on the same Wi-Fi network.

---

## Data

All data is stored in `ground.db` (SQLite) in the project root. It persists across server restarts. Nothing goes to the cloud.

---

## If icons don't generate

The `canvas` package requires native compilation. If you see a warning on startup:

```bash
npm rebuild canvas
npm start
```
