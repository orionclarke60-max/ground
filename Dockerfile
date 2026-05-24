# ── GROUND — Dockerfile ────────────────────────────────────────────────────────
# Uses Node 22 (required for the built-in node:sqlite module)
FROM node:22-alpine

WORKDIR /app

# Install dependencies first (cached layer)
COPY package*.json ./
RUN npm ci --omit=dev

# Copy source
COPY . .

# Create the /data mount point for the SQLite volume
RUN mkdir -p /data

EXPOSE 3000

CMD ["node", "server.js"]
