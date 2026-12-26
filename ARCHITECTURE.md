
# Krikbuzz Live – System Architecture

## 1. Overview

Krikbuzz Live is a mobile-first, real-time cricket match centre that provides live match updates, ball-by-ball information, predictions, fan interaction and AI-powered match assistance.

The application follows a client-server architecture using React, Node.js, Express, WebSockets and Neon PostgreSQL.

## 2. High-Level Architecture

```text
                 USER
                   |
                   v
            REACT FRONTEND
              (Vite + CSS)
                   |
          REST API / WebSocket
                   |
                   v
           NODE.JS / EXPRESS
                   |
        +----------+-----------+
        |          |           |
        v          v           v
   AUTHENTICATION MATCH      PREDICTIONS
        |       MANAGEMENT       |
        |          |             |
        +----------+-------------+
                   |
                   v
             NEON POSTGRESQL
                   |
        +----------+-----------+
        |          |           |
        v          v           v
      USERS       BALLS    PREDICTIONS
                              |
                         CHAT_MESSAGES

            EXPRESS BACKEND
                   |
                   v
              GEMINI API
                   |
                   v
             ASK THE MATCH

         EXPRESS BACKEND
                   |
                   v
             WEBSOCKET HUB
                   |
                   v
          CONNECTED CLIENTS
           LIVE MATCH FEED
```

## 3. Frontend Architecture

**Technologies:** React.js, Vite and CSS.

The frontend provides:

- User signup and login.
- Live match scoreboard.
- Ball-by-ball updates.
- Match predictions.
- Leaderboard.
- Fan chat.
- Ask the Match AI interface.
- Responsive mobile-first layout.

The frontend communicates with the backend through REST APIs and WebSocket connections.

## 4. Backend Architecture

**Technologies:** Node.js, Express.js and WebSockets.

The backend is responsible for:

- User authentication and authorization.
- Match information and score calculations.
- Ball generation and persistence.
- Prediction submission and scoring.
- Leaderboard calculation.
- Chat messages and moderation.
- AI-powered match questions.
- Admin-only simulation operations.

Database operations are handled through a shared PostgreSQL connection pool.

## 5. Database Architecture

**Database:** Neon PostgreSQL.

The application stores its persistent data in PostgreSQL.

### Main database tables

| Table | Purpose |
|---|---|
| `users` | Stores user accounts, names, email addresses, password hashes and roles. |
| `balls` | Stores ball-by-ball match events, sequence numbers and score information. |
| `predictions` | Stores user predictions and their scoring results. |
| `chat_messages` | Stores fan chat messages and related information. |

### Data persistence

- Ball records are inserted into the `balls` table.
- Ball history is retrieved in ascending sequence order.
- Prediction submissions and results are stored in `predictions`.
- User registration and authentication use the `users` table.
- Chat messages are stored in `chat_messages`.

The match's current in-memory score state can be reconstructed from the persisted ball history when the backend restarts.

A JSON-to-Neon migration script is available in `server/scripts/migrate-json-to-neon.js`.

## 6. Real-Time Communication

**Technology:** WebSockets using the `ws` library.

WebSocket endpoint:

`/ws?matchId=demo&since=<seq>`

Each delivery is assigned an increasing sequence number (`seq`).

The backend broadcasts new ball events to connected clients.

When a client reconnects, it supplies its last received sequence number. The backend can use the sequence number to replay missed ball events before continuing live updates.

## 7. Authentication and Authorization

Authentication and security use:

- **bcryptjs:** Password hashing.
- **JSON Web Tokens (JWT):** Authenticated sessions.
- **Role-based middleware:** Access control for protected operations.

Fan and admin permissions are checked on the server.

Admin-only match simulation operations require admin authorization.

## 8. Prediction System

Users predict the total runs scored in an upcoming over using three buckets:

- 0–5 runs
- 6–10 runs
- 11+ runs

Predictions are locked when the corresponding over begins.

### Prediction scoring

| Result | Points |
|---|---:|
| Exact prediction | 10 |
| Adjacent prediction | 3 |
| Incorrect prediction | 0 |

Prediction records and scoring results are stored in PostgreSQL. The leaderboard displays accumulated user scores.

## 9. AI Integration

**AI provider:** Google Gemini API.

The Ask the Match feature sends match context to the Gemini-powered assistant and instructs it to answer using the supplied information.

The backend handles temporary API errors and quota-related failures.

### Current AI implementation

- Ask the Match uses Google Gemini.
- Ball-by-ball commentary currently uses rule-based generation.
- Chat moderation currently uses keyword-based filtering.

LLM-based chat moderation and AI-generated commentary for every delivery are not currently implemented.

## 10. Security Considerations

- Password hashing using bcryptjs.
- JWT-based authentication.
- Server-side role verification.
- Admin authorization.
- Chat message validation.
- Chat rate limiting.
- Environment variable protection.
- Database credentials kept outside source control.

## 11. Deployment Architecture

| Component | Hosting |
|---|---|
| React frontend | Vercel |
| Node.js / Express backend | Render |
| PostgreSQL database | Neon |

### Deployment URLs

- Frontend: https://krikbuzz-live-ruddy-phi.vercel.app
- Backend: https://krikbuzz-live-api-2ezq.onrender.com
- Health check: https://krikbuzz-live-api-2ezq.onrender.com/api/health
- Source code: https://github.com/ShravanyaNaik/krikbuzz-live

## 12. Future Improvements

- LLM-based chat moderation.
- AI-generated commentary for every delivery.
- Redis pub/sub for multi-instance WebSocket broadcasting.
- Improved AI match summaries.
- Production monitoring and error logging.
