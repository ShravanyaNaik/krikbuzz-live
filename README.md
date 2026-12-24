# Krikbuzz Live

A live cricket match centre starter built with React, Express, SQLite and native WebSockets.

## Requirements
- Node.js 20+
- npm

## Run locally
Open two terminals.

### 1. API
```bash
cd server
npm install
cp .env.example .env
npm run dev
```
API: http://localhost:4000
Health check: http://localhost:4000/api/health

### 2. Web app
```bash
cd client
npm install
npm run dev
```
Open the URL printed by Vite (usually http://localhost:5173).

The API starts a looping demo match (`demo`) and emits a ball at least every 3 seconds.
This is the first build milestone; auth, predictions, chat moderation, AI and leaderboard will be added in the next milestones.
