
# Krikbuzz Live

A mobile-first, real-time cricket match centre built with React, Node.js, Express, WebSockets and Neon PostgreSQL. It provides live score updates, ball-by-ball commentary, match predictions, a leaderboard, fan chat and an AI-powered match assistant.

## Live Deployment

- **Frontend:** https://krikbuzz-live-ruddy-phi.vercel.app
- **Backend API:** https://krikbuzz-live-api-2ezq.onrender.com
- **Health Check:** https://krikbuzz-live-api-2ezq.onrender.com/api/health
- **GitHub Repository:** https://github.com/ShravanyaNaik/krikbuzz-live

## Features

- **Live Scoreboard:** Displays runs, wickets, overs, run rate and partnership.
- **Ball-by-Ball Feed:** Automatically receives match delivery updates.
- **Real-Time Updates:** WebSockets broadcast live match events and support reconnecting clients.
- **User Authentication:** Signup, login, password hashing and role-based authorization.
- **Match Predictions:** Predict runs per over using three scoring buckets.
- **Prediction Scoring:** 10 points for an exact prediction and 3 points for an adjacent prediction.
- **Leaderboard:** Displays accumulated prediction scores.
- **Fan Chat:** Real-time messaging with keyword-based moderation and rate limiting.
- **Ask the Match:** Gemini-powered assistant that answers questions using supplied match context.
- **Admin Controls:** Protected match simulation endpoint.

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React.js, Vite |
| Backend | Node.js, Express.js |
| Real-time communication | WebSockets (`ws`) |
| Database | Neon PostgreSQL |
| Database driver | Node.js `pg` |
| Authentication | JWT, bcryptjs |
| AI integration | Google Gemini API |
| Styling | CSS |
| Deployment | Vercel (frontend), Render (backend) |

## Architecture

The application follows a client-server architecture.

- React communicates with the backend through REST APIs.
- WebSockets provide real-time match updates.
- Express handles authentication, match operations, predictions, chat and AI requests.
- Neon PostgreSQL stores users, ball records, predictions and chat messages.
- Google Gemini powers the Ask the Match feature.

See [ARCHITECTURE.md](ARCHITECTURE.md) for more details.

## Requirements

- Node.js 20 or later
- npm
- Neon PostgreSQL database
- Google Gemini API key

## Run Locally

### 1. Clone the repository

```bash
git clone https://github.com/ShravanyaNaik/krikbuzz-live.git
cd krikbuzz-live
```

### 2. Configure the backend

```bash
cd server
npm install
```

Create a `.env` file in the `server` directory using the root `server/.env.example` template.

Configure these variables:

```env
PORT=4000
DATABASE_URL=your_neon_postgresql_connection_string
JWT_SECRET=your_long_random_secret
GEMINI_API_KEY=your_gemini_api_key
CLIENT_ORIGIN=http://localhost:5173
```

Do not commit your actual `.env` file or secrets.

### 3. Start the backend

```bash
npm run dev
```

The API runs at:

`http://localhost:4000`

Health check:

`http://localhost:4000/api/health`

### 4. Start the frontend

Open another terminal:

```bash
cd client
npm install
```

Create a `client/.env` file containing:

```env
VITE_API_URL=http://127.0.0.1:4000
```

Start the frontend:

```bash
npm run dev
```

Open the Vite development URL, usually:

`http://localhost:5173`

## API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | API health check |
| POST | `/api/auth/signup` | Register a user |
| POST | `/api/auth/login` | Authenticate a user |
| GET | `/api/matches` | Retrieve matches |
| GET | `/api/matches/:id/balls?since=<seq>` | Retrieve ball history |
| POST | `/api/matches/:id/predictions` | Submit a prediction |
| GET | `/api/matches/:id/leaderboard` | Retrieve leaderboard |
| POST | `/api/matches/:id/chat` | Send a chat message |
| POST | `/api/matches/:id/ask` | Ask the AI assistant |
| POST | `/api/matches/:id/simulate` | Admin match simulation |

### WebSocket

Connection endpoint:

`/ws?matchId=demo&since=<seq>`

The sequence number supports replaying missed ball events after reconnection.

## Database and Persistence

The production backend uses Neon PostgreSQL.

The application uses the following database tables:

- `users` — user accounts, password hashes and roles.
- `balls` — ball-by-ball match records, sequence numbers and score information.
- `predictions` — user predictions and scoring results.
- `chat_messages` — fan chat messages.

The backend uses the `pg` connection pool to communicate with PostgreSQL.

The match state is reconstructed from persisted ball history when the backend starts.

A migration script is included at:

`server/scripts/migrate-json-to-neon.js`

## AI Implementation

- **Ask the Match:** Uses Google Gemini API with supplied match context.
- **Ball Commentary:** Currently uses rule-based generation.
- **Chat Moderation:** Currently uses keyword-based filtering rather than an LLM moderation model.

AI-generated commentary for every delivery and LLM-based chat moderation are not currently implemented.

Gemini availability and API quota can affect AI assistant responses.

## Security

- Passwords are hashed using bcryptjs.
- JWT is used for authenticated sessions.
- Protected admin operations use server-side role verification.
- Chat messages undergo validation and rate limiting.
- Environment variables are used for sensitive configuration.
- Secrets must never be committed to GitHub.

## Testing

Users can create an account through the signup page and log in to access the match centre.

The deployed application has been manually checked for login, live score updates, predictions, chat and leaderboard loading.

## Deployment

- Frontend is deployed on Vercel.
- Backend is deployed on Render.
- PostgreSQL database is hosted on Neon.

The Render free instance may spin down after inactivity, which can cause a delay on the first request.

## Future Improvements

- LLM-based chat moderation.
- AI-generated commentary for every delivery.
- Redis pub/sub for multi-instance WebSocket broadcasting.
- Improved AI match summaries.
- Production monitoring and error logging.

## 13. Technical Trade-offs and Design Decisions

### PostgreSQL for persistent storage
Neon PostgreSQL was selected to store users, ball events, predictions and chat messages in a relational database. This provides structured data storage, transaction support and persistent records across backend restarts.

### WebSockets for real-time updates
WebSockets provide a persistent, bidirectional connection between the backend and connected clients. This avoids relying entirely on repeated polling for live match updates. Sequence numbers support replaying missed ball events after reconnection.

### REST APIs for application operations
REST APIs handle operations such as authentication, retrieving match data, submitting predictions, sending chat messages and asking match-related questions. This keeps request-response operations separate from continuous real-time updates.

### Single-instance deployment
The current WebSocket broadcasting implementation is designed for the deployed backend instance. If the application scales across multiple backend instances, Redis Pub/Sub or a similar message broker would be needed to distribute live events between instances.

### AI quota and fallback handling
Gemini is used for the Ask the Match feature. API quota limitations and temporary service errors are handled by the backend. Rule-based commentary and keyword-based chat moderation are used in the current implementation rather than claiming that every delivery receives LLM-generated commentary or every chat message receives AI moderation.