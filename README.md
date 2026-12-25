# Krikbuzz Live 🏏

A real-time cricket match centre built with React, Node.js, Express and WebSockets, featuring live score updates, ball-by-ball commentary, match predictions, leaderboard, fan chat and an AI-powered match assistant.

## Features

- **Live Scoreboard:** Displays runs, wickets, overs, run rate and partnership.
- **Ball-by-Ball Feed:** Updates automatically as deliveries are generated.
- **Real-Time Updates:** WebSockets deliver live match events and support reconnection.
- **User Authentication:** Signup, login and role-based access for fans and admins.
- **Match Predictions:** Predict runs per over using three scoring buckets.
- **Leaderboard:** Awards 10 points for exact predictions and 3 points for adjacent predictions.
- **Fan Chat:** Real-time messaging with keyword-based moderation and rate limiting.
- **Ask the Match:** Gemini-powered assistant that answers questions using supplied match data.
- **Admin Controls:** Protected match simulation endpoint.

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React.js, Vite |
| Backend | Node.js, Express.js |
| Real-time communication | WebSockets (`ws`) |
| Authentication | JWT, bcryptjs |
| Database | JSON file-based storage |
| AI integration | Google Gemini API |
| Styling | CSS |

## Requirements

- Node.js 20+
- npm
- Gemini API key

## Run Locally

### 1. Clone the repository

```bash
git clone https://github.com/ShravanyaNaik/krikbuzz-live.git
cd krikbuzz-live
```

### 2. Start the backend

```bash
cd server
npm install
```

Create a `.env` file using `.env.example` and configure:

```env
GEMINI_API_KEY=your_gemini_api_key
JWT_SECRET=your_secret_value
```

Start the API:

```bash
npm run dev
```

API: http://localhost:4000

Health check: http://localhost:4000/api/health

### 3. Start the frontend

Open another terminal:

```bash
cd client
npm install
npm run dev
```

Open the Vite URL, usually http://localhost:5173.

## API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Health check |
| POST | `/api/auth/signup` | Register user |
| POST | `/api/auth/login` | Login |
| GET | `/api/matches` | Get matches |
| GET | `/api/matches/:id/balls` | Get ball history |
| POST | `/api/matches/:id/predictions` | Submit prediction |
| GET | `/api/matches/:id/leaderboard` | Get leaderboard |
| POST | `/api/matches/:id/chat` | Send chat message |
| POST | `/api/matches/:id/ask` | Ask the AI assistant |
| POST | `/api/matches/:id/simulate` | Admin match simulation |

WebSocket endpoint:

`/ws?matchId=demo&since=<seq>`

## Current Implementation Notes

- The demo match runs automatically.
- Match data is stored in a local JSON file.
- Chat moderation currently uses keyword filtering, not an LLM moderation model.
- Ball commentary currently uses rule-based generation, not an LLM call for every delivery.
- Ask the Match uses the Google Gemini API and depends on API availability and quota.
- Production deployment requires appropriate persistent storage and environment configuration.

## Security

- Environment variables and secrets must not be committed.
- Passwords are hashed before storage.
- Protected endpoints use JWT authentication.
- Admin operations require admin authorization.

## Repository

https://github.com/ShravanyaNaik/krikbuzz-live
