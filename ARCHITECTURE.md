# Krikbuzz Live – System Architecture

## 1. Overview

Krikbuzz Live is a real-time cricket match centre designed to provide live match updates, predictions, fan interaction and AI-powered match assistance.

The application follows a client-server architecture.

## 2. High-Level Architecture

```text
          USER
           |
           v
    REACT FRONTEND
           |
     HTTP REST API
           |
           v
    NODE.JS / EXPRESS
       /    |     \
      /     |      \
   AUTH   MATCH   PREDICTIONS
      \     |      /
       \    |     /
        JSON STORAGE
             |
       WEBSOCKET HUB
             |
       LIVE MATCH FEED

      EXPRESS BACKEND
             |
        GEMINI API
             |
       ASK THE MATCH
```

## 3. Frontend Architecture

Technology: React.js, Vite and CSS.

The frontend provides:

- User signup and login.
- Live match scoreboard.
- Ball-by-ball updates.
- Match predictions.
- Leaderboard.
- Fan chat.
- Ask the Match AI interface.

The frontend communicates with the backend through REST APIs and WebSockets.

## 4. Backend Architecture

Technology: Node.js and Express.js.

The backend handles:

- Authentication and authorization.
- Match information and score calculations.
- Ball generation and storage.
- Prediction submission and scoring.
- Leaderboard calculation.
- Chat messages and moderation.
- AI-powered match questions.
- Admin-only simulation operations.

## 5. Real-Time Communication

Technology: WebSockets using the `ws` library.

The WebSocket connection uses:

`/ws?matchId=demo&since=<seq>`

Each delivery has an increasing sequence number (`seq`).

The backend broadcasts new ball events to connected clients. When a client reconnects, it supplies its last received sequence number so the backend can replay missed deliveries.

## 6. Data Storage

The current implementation uses JSON file-based storage.

The application stores:

- User accounts and roles.
- Ball-by-ball match records.
- Prediction records.
- Chat messages.

The database access logic is maintained separately in the backend.

For production deployment and larger-scale usage, persistent database infrastructure such as PostgreSQL is recommended.

## 7. Authentication and Authorization

Authentication uses:

- bcryptjs for password hashing.
- JSON Web Tokens (JWT) for authenticated sessions.
- Role-based middleware for protected admin operations.

Fan and admin permissions are enforced on the server.

## 8. Prediction System

Users predict the total runs scored in an upcoming over using three buckets:

- 0–5 runs
- 6–10 runs
- 11+ runs

Predictions are locked when the over begins.

Scoring:

- Exact prediction: 10 points.
- Adjacent prediction: 3 points.
- Incorrect prediction: 0 points.

The leaderboard displays users' accumulated prediction scores.

## 9. AI Integration

Google Gemini API is integrated for the Ask the Match feature.

The backend supplies match context to the AI assistant and instructs it to answer only using the provided information.

The application handles temporary API errors and quota-related failures.

Current implementation note: ball-by-ball commentary uses rule-based generation. AI-generated commentary for every delivery and LLM-based chat moderation are not yet implemented.

## 10. Security Considerations

- Password hashing.
- JWT-based authentication.
- Admin role verification.
- Chat message validation.
- Chat rate limiting.
- Environment variable protection.
- Server-side validation of protected operations.

## 11. Future Improvements

- PostgreSQL persistent database.
- Redis pub/sub for multi-instance WebSocket broadcasting.
- LLM-based chat moderation.
- AI-generated commentary for every delivery.
- Improved AI innings summaries.
- Production monitoring and error logging.
