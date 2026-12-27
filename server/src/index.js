
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { createServer } from 'node:http';

import {
  askGemini,
  generateBallCommentary
} from '../ai.js';
import { query, testDatabaseConnection } from './db.js';
import { requireAuth, requireAdmin } from './auth.js';

import {
  getScore,
  getBalls,
  makeBall,
  restoreSequence
} from './match.js';

// ==========================================
// ENVIRONMENT
// ==========================================

if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET is missing. Check your .env file.');
}

const PORT = Number(process.env.PORT) || 4000;
const SIMULATOR_INTERVAL = 3000;
const PREDICTION_WINDOW_DURATION = 15000;

const app = express();
const httpServer = createServer(app);
const wss = new WebSocketServer({ noServer: true });

// ==========================================
// MIDDLEWARE
// ==========================================

app.set('etag', false);

app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  next();
});

app.use(cors({
  origin: (origin, callback) => {
    const allowedOrigins = [
      process.env.CLIENT_ORIGIN,
      'http://localhost:5173'
    ].filter(Boolean);

    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  }
}));
app.use(express.json());

// ==========================================
// CONSTANTS AND SHARED STATE
// ==========================================

const RUN_BUCKETS = [
  { id: '0-5', label: '0–5 runs', min: 0, max: 5 },
  { id: '6-10', label: '6–10 runs', min: 6, max: 10 },
  { id: '11+', label: '11+ runs', min: 11, max: Infinity }
];

const blockedWords = [
  'idiot',
  'idiots',
  'stupid',
  'moron',
  'morons',
  'dumbass'
];

const clients = new Set();

let simulatorTimer = null;
let activePredictionWindow = null;

// Chat rate limit: maximum 5 messages per user every 10 seconds.
const chatRateLimits = new Map();
const CHAT_RATE_LIMIT = 5;
const CHAT_RATE_WINDOW = 10 * 1000;
// ==========================================
// HELPER FUNCTIONS
// ==========================================

function getBucket(runs) {
  return RUN_BUCKETS.find(
    bucket => runs >= bucket.min && runs <= bucket.max
  );
}

function containsAbuse(message) {
  const normalized = message.toLowerCase();

  return blockedWords.some(word =>
    new RegExp(`\\b${word}\\b`, 'i').test(normalized)
  );
}

async function getLatestBall() {
  const result = await query(
    `SELECT *
     FROM balls
     WHERE match_id = $1
     ORDER BY seq DESC
     LIMIT 1`,
    ['demo']
  );

  if (!result.rows.length) return null;

  const row = result.rows[0];

  return {
    ...row.data,
    seq: Number(row.seq),
    matchId: row.match_id,
    innings: row.innings,
    over: row.over_number,
    ballInOver: row.ball_in_over,
    runs: row.runs,
    wicket: row.wicket,
    legal: row.legal,
    label: row.label,
    score: row.score,
    createdAt: row.created_at.toISOString()
  };
}

function isInningsFinished(ball) {
  const completedOvers = Number(
    ball.score.overs.split('.')[0]
  );

  return (
    ball.score.wickets >= 10 ||
    completedOvers >= 20 ||
    (
      ball.innings === 2 &&
      ball.score.target !== null &&
      ball.score.runs >= ball.score.target
    )
  );
}

function getNextTargetAfterBall(ball) {
  if (isInningsFinished(ball)) {
    return {
      innings: ball.innings === 1 ? 2 : 1,
      over: 0
    };
  }

  return {
    innings: ball.innings,
    over: ball.over + 1
  };
}

function openPredictionWindow(
  ball,
  duration = PREDICTION_WINDOW_DURATION
) {
  const target = getNextTargetAfterBall(ball);

  activePredictionWindow = {
    open: true,
    innings: target.innings,
    over: target.over,
    expiresAt: Date.now() + duration
  };

  console.log(
    `Prediction window opened: Innings ${target.innings}, Over ${target.over + 1} (${Math.ceil(duration / 1000)} seconds)`
  );
}

function isPredictionWindowOpen(target) {
  return (
    activePredictionWindow?.open === true &&
    Date.now() < activePredictionWindow.expiresAt &&
    activePredictionWindow.innings === target.innings &&
    activePredictionWindow.over === target.over
  );
}

async function getTargetOver() {
  if (
    activePredictionWindow?.open &&
    Date.now() < activePredictionWindow.expiresAt
  ) {
    return {
      innings: activePredictionWindow.innings,
      over: activePredictionWindow.over
    };
  }

  const lastBall = await getLatestBall();

  if (!lastBall) {
    return {
      innings: 1,
      over: 0
    };
  }

  return getNextTargetAfterBall(lastBall);
}

function broadcast(message) {
  const payload = JSON.stringify(message);

  for (const client of clients) {
    if (client.readyState === 1) {
      client.send(payload);
    }
  }
}

// ==========================================
// PREDICTION SCORING
// ==========================================

async function scoreCompletedOver(innings, over) {
  const result = await query(
    `SELECT runs, legal
     FROM balls
     WHERE match_id = $1
       AND innings = $2
       AND over_number = $3
     ORDER BY seq ASC`,
    ['demo', innings, over]
  );

  const overBalls = result.rows;

  const legalBallCount = overBalls.filter(
    ball => ball.legal
  ).length;

  if (legalBallCount < 6) return;

  const actualRuns = overBalls.reduce(
    (total, ball) => total + Number(ball.runs),
    0
  );

  const actualBucket = getBucket(actualRuns);

  if (!actualBucket) return;

  const actualIndex = RUN_BUCKETS.findIndex(
    bucket => bucket.id === actualBucket.id
  );

  await query(
    `UPDATE predictions
     SET actual_runs = $1,
         actual_bucket = $2,
         points = CASE
           WHEN bucket_id = $2 THEN 10
           WHEN ABS(
             CASE bucket_id
               WHEN '0-5' THEN 0
               WHEN '6-10' THEN 1
               WHEN '11+' THEN 2
             END - $3
           ) = 1 THEN 3
           ELSE 0
         END,
         scored = TRUE
     WHERE match_id = $4
       AND innings = $5
       AND over_number = $6
       AND scored = FALSE
       AND bucket_id IN ('0-5', '6-10', '11+')`,
    [
      actualRuns,
      actualBucket.id,
      actualIndex,
      'demo',
      innings,
      over
    ]
  );

  console.log(
    `Predictions scored: Innings ${innings}, Over ${over + 1}, Runs ${actualRuns}`
  );
}

// ==========================================
// COMMENTARY
// ==========================================

function createCommentary(ball) {
  const runs = Number(ball.runs || 0);
  const totalRuns = ball.score?.runs ?? 0;
  const wickets = ball.score?.wickets ?? 0;
  const over = Number(ball.over ?? 0);
  const ballInOver = Number(ball.ballInOver ?? 0);

  const overText = `${over}.${ballInOver}`;

  if (ball.wicket) {
    return `WICKET! A breakthrough for the bowling side at ${overText}. The batting team is now ${totalRuns}/${wickets}.`;
  }

  if (!ball.legal) {
    return `EXTRA! ${ball.label || 'An extra delivery'} at ${overText}. The total moves to ${totalRuns}.`;
  }

  if (runs === 6) {
    return `SIX! A huge hit over the boundary at ${overText}! The scoreboard moves to ${totalRuns}.`;
  }

  if (runs === 4) {
    return `FOUR! Perfectly timed and into the boundary at ${overText}! The total is now ${totalRuns}.`;
  }

  if (runs === 0) {
    return `Dot ball at ${overText}! No runs added. The score remains ${totalRuns}/${wickets}.`;
  }

  return `${runs} run${runs === 1 ? '' : 's'} taken at ${overText}. The batting team moves to ${totalRuns}/${wickets}.`;
}

// ==========================================
// CREATE AND BROADCAST A BALL
// ==========================================


async function createAndBroadcastBall() {
  const ball = await makeBall();

  const inningsFinished = isInningsFinished(ball);

  if (ball.legal && ball.ballInOver === 6) {
    await scoreCompletedOver(ball.innings, ball.over);
  }

  if (
    (ball.legal && ball.ballInOver === 6) ||
    inningsFinished
  ) {
    openPredictionWindow(ball);
  }

  // Broadcast the ball immediately.
  broadcast({
    type: 'ball',
    ...ball
  });

  // Show fallback commentary immediately.
  broadcast({
    type: 'commentary',
    seq: ball.seq,
    commentary: createCommentary(ball)
  });

  // Generate Gemini commentary in the background.
  // Do not await: live scoring must never wait for Gemini.
  generateBallCommentary(ball)
    .then(commentary => {
      if (commentary) {
        broadcast({
          type: 'commentary',
          seq: ball.seq,
          commentary
        });
      }
    })
    .catch(error => {
      console.error('Live commentary error:', error);
    });

  return ball;
}


// ==========================================
// HEALTH
// ==========================================

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok'
  });
});

// ==========================================
// SIGNUP
// ==========================================

app.post('/api/auth/signup', async (req, res) => {
  try {
    const { email, password, name } = req.body || {};

    if (
      !email ||
      !password ||
      !name ||
      typeof password !== 'string' ||
      password.length < 8
    ) {
      return res.status(400).json({
        error: 'Name, valid email and password (8+ characters) are required.'
      });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const normalizedName = String(name).trim();

    if (
      !normalizedName ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
    ) {
      return res.status(400).json({
        error: 'Please enter a valid name and email address.'
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const result = await query(
      `INSERT INTO users (email, name, password_hash, role)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO NOTHING
       RETURNING id, email, name, role`,
      [
        normalizedEmail,
        normalizedName,
        passwordHash,
        'fan'
      ]
    );

    if (!result.rows.length) {
      return res.status(409).json({
        error: 'Email already registered.'
      });
    }

    const user = {
      ...result.rows[0],
      id: Number(result.rows[0].id)
    };

    const token = jwt.sign(
      {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role
      },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    return res.status(201).json({
      token,
      user
    });

  } catch (error) {
    console.error('Signup error:', error);

    return res.status(500).json({
      error: 'Unable to create account right now.'
    });
  }
});

// ==========================================
// LOGIN
// ==========================================

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};

    const normalizedEmail = String(email || '')
      .trim()
      .toLowerCase();

    const result = await query(
      `SELECT id, email, name, password_hash, role
       FROM users
       WHERE email = $1
       LIMIT 1`,
      [normalizedEmail]
    );

    const user = result.rows[0];

    if (
      !user ||
      !(await bcrypt.compare(
        typeof password === 'string' ? password : '',
        user.password_hash
      ))
    ) {
      return res.status(401).json({
        error: 'Invalid email or password.'
      });
    }

    const userId = Number(user.id);

    const token = jwt.sign(
      {
        id: userId,
        email: user.email,
        name: user.name,
        role: user.role
      },
      process.env.JWT_SECRET,
      { expiresIn: '7d' }
    );

    return res.json({
      token,
      user: {
        id: userId,
        email: user.email,
        name: user.name,
        role: user.role
      }
    });

  } catch (error) {
    console.error('Login error:', error);

    return res.status(500).json({
      error: 'Unable to log in right now.'
    });
  }
});

// ==========================================
// ASK THE MATCH
// ==========================================

app.post('/api/matches/:id/ask', requireAuth, async (req, res) => {
  try {
    if (req.params.id !== 'demo') {
      return res.status(404).json({
        error: 'Match not found.'
      });
    }

    const question = String(req.body?.question || '').trim();

    if (!question) {
      return res.status(400).json({
        error: 'Please enter a question.'
      });
    }

    if (question.length > 300) {
      return res.status(400).json({
        error: 'Question cannot exceed 300 characters.'
      });
    }

    const balls = await getBalls(0);

    const matchContext = {
      score: getScore(),
      recentBalls: balls.slice(-12).map(ball => ({
        innings: ball.innings,
        over: ball.over,
        ball: ball.ballInOver,
        runs: ball.runs,
        wicket: ball.wicket,
        label: ball.label
      }))
    };

    const answer = await askGemini(question, matchContext);

    return res.json({
      question,
      answer
    });

  } catch (error) {
    console.error('Ask Match error:', error);

    return res.status(500).json({
      error: 'Unable to answer right now. Please try again.'
    });
  }
});

// ==========================================
// MATCHES
// ==========================================

app.get('/api/matches', (_req, res) => {
  res.json([{
    id: 'demo',
    title: 'Live Demo Match',
    status: 'live',
    score: getScore()
  }]);
});

// ==========================================
// BALL-BY-BALL FEED
// ==========================================

app.get('/api/matches/:id/balls', async (req, res) => {
  try {
    if (req.params.id !== 'demo') {
      return res.status(404).json({
        error: 'Match not found.'
      });
    }

    const since = Math.max(
      0,
      Number(req.query.since) || 0
    );

    const balls = await getBalls(since);

    return res.json({ balls });

  } catch (error) {
    console.error('Balls fetch error:', error);

    return res.status(500).json({
      error: 'Unable to fetch match balls.'
    });
  }
});

// ==========================================
// PREDICTION STATUS
// ==========================================

app.get(
  '/api/matches/:id/predictions/status',
  requireAuth,
  async (req, res) => {
    try {
      if (req.params.id !== 'demo') {
        return res.status(404).json({
          error: 'Match not found.'
        });
      }

      const target = await getTargetOver();

      // Only the active prediction window controls locking.
      // Do not check historical balls here.
      const windowOpen = isPredictionWindowOpen(target);
      const locked = !windowOpen;

      const predictionResult = await query(
        `SELECT *
         FROM predictions
         WHERE user_id = $1
           AND match_id = $2
           AND innings = $3
           AND over_number = $4
         LIMIT 1`,
        [
          req.user.id,
          'demo',
          target.innings,
          target.over
        ]
      );

      const row = predictionResult.rows[0];

      const prediction = row
        ? {
            ...row.data,
            id: Number(row.id),
            userId: Number(row.user_id),
            matchId: row.match_id,
            innings: row.innings,
            over: row.over_number,
            bucketId: row.bucket_id,
            points: row.points,
            scored: row.scored,
            createdAt: row.created_at?.toISOString() ?? null
          }
        : null;

      const windowSecondsRemaining = windowOpen
        ? Math.max(
            0,
            Math.ceil(
              (activePredictionWindow.expiresAt - Date.now()) / 1000
            )
          )
        : 0;

      return res.json({
        targetInnings: target.innings,
        targetOver: target.over,
        locked,
        windowSecondsRemaining,
        buckets: RUN_BUCKETS.map(
          ({ id, label }) => ({ id, label })
        ),
        prediction
      });

    } catch (error) {
      console.error('Prediction status error:', error);

      return res.status(500).json({
        error: 'Unable to fetch prediction status.'
      });
    }
  }
);

// ==========================================
// SUBMIT PREDICTION
// ==========================================

app.post(
  '/api/matches/:id/predictions',
  requireAuth,
  async (req, res) => {
    try {
      if (req.params.id !== 'demo') {
        return res.status(404).json({
          error: 'Match not found.'
        });
      }

      const { bucketId, bucket: requestedBucket } = req.body || {};
const selectedBucket = bucketId || requestedBucket;

const bucket = RUN_BUCKETS.find(
  item => item.id === selectedBucket
);

      if (!bucket) {
        return res.status(400).json({
          error: 'Invalid prediction bucket.'
        });
      }

      const target = await getTargetOver();

      // Validate the requested innings and over when provided.
if (
  (req.body?.innings != null &&
    Number(req.body.innings) !== Number(target.innings)) ||
  (req.body?.over != null &&
    Number(req.body.over) !== Number(target.over))
) {
  return res.status(409).json({
    error: 'Predictions are only allowed for the current over.'
  });
}

      // A prediction can only be submitted during its active window.
      const windowOpen = isPredictionWindowOpen(target);

      if (!windowOpen) {
        return res.status(409).json({
          error: 'Predictions are currently closed.'
        });
      }

      // No historical-ball EXISTS check here.
      // The simulator waits until the prediction window expires.

      const result = await query(
        `INSERT INTO predictions (
           user_id,
           match_id,
           innings,
           over_number,
           bucket_id,
           scored,
           created_at
         )
         VALUES ($1, $2, $3, $4, $5, FALSE, NOW())
         ON CONFLICT (user_id, match_id, innings, over_number)
         DO NOTHING
         RETURNING *`,
        [
          req.user.id,
          'demo',
          target.innings,
          target.over,
          bucket.id
        ]
      );

      if (!result.rows.length) {
        return res.status(409).json({
          error: 'You have already submitted a prediction for this over.'
        });
      }

      const row = result.rows[0];

      return res.status(201).json({
        prediction: {
          id: Number(row.id),
          userId: Number(row.user_id),
          matchId: row.match_id,
          innings: row.innings,
          over: row.over_number,
          bucketId: row.bucket_id,
          points: row.points,
          scored: row.scored,
          createdAt: row.created_at.toISOString()
        }
      });

    } catch (error) {
      console.error('Prediction submission error:', error);

      return res.status(500).json({
        error: 'Unable to submit prediction.'
      });
    }
  }
);

// ==========================================
// LEADERBOARD
// ==========================================

// ==========================================
// LEADERBOARD
// ==========================================

const leaderboardHandler = async (_req, res) => {
  try {
    const result = await query(
      `SELECT
         u.id AS user_id,
         u.name,
         COALESCE(SUM(p.points), 0)::integer AS points,
         COUNT(p.id)::integer AS predictions
       FROM users u
       LEFT JOIN predictions p
         ON p.user_id = u.id
        AND p.scored = TRUE
       GROUP BY u.id, u.name
       ORDER BY points DESC, u.name ASC`
    );

    const leaderboard = result.rows.map((row, index) => ({
      rank: index + 1,
      userId: Number(row.user_id),
      name: row.name,
      points: Number(row.points),
      predictions: Number(row.predictions)
    }));

    return res.json({ leaderboard });

  } catch (error) {
    console.error('Leaderboard error:', error);

    return res.status(500).json({
      error: 'Unable to fetch leaderboard.'
    });
  }
};

app.get('/api/leaderboard', leaderboardHandler);

app.get('/api/matches/:id/leaderboard', (req, res) => {
  if (req.params.id !== 'demo') {
    return res.status(404).json({
      error: 'Match not found.'
    });
  }

  return leaderboardHandler(req, res);
});

// ==========================================
// FAN CHAT
// ==========================================

app.get('/api/matches/:id/chat', async (req, res) => {
  try {
    if (req.params.id !== 'demo') {
      return res.status(404).json({
        error: 'Match not found.'
      });
    }

    const result = await query(
      `SELECT id, match_id, user_id, name, message, created_at, data
       FROM chat_messages
       WHERE match_id = $1
       ORDER BY created_at ASC
       LIMIT 100`,
      ['demo']
    );

    const messages = result.rows.map(row => ({
      ...row.data,
      id: row.id,
      matchId: row.match_id,
      userId: Number(row.user_id),
      name: row.name,
      message: row.message,
      createdAt: row.created_at.toISOString()
    }));

    return res.json({ messages });

  } catch (error) {
    console.error('Chat fetch error:', error);

    return res.status(500).json({
      error: 'Unable to fetch chat messages.'
    });
  }
});

app.post('/api/matches/:id/chat', requireAuth, async (req, res) => {
  try {
    if (req.params.id !== 'demo') {
      return res.status(404).json({
        error: 'Match not found.'
      });
    }

    const message = String(
  req.body?.text ?? req.body?.message ?? ''
).trim();

    if (!message || message.length > 300) {
      return res.status(400).json({
        error: 'Message must contain between 1 and 300 characters.'
      });
    }

    if (containsAbuse(message)) {
  return res.status(422).json({
    error: 'Please avoid abusive language.'
  });
}

// Allow a maximum of 5 messages per user in 10 seconds.
const now = Date.now();
const userId = String(req.user.id);

let rateLimit = chatRateLimits.get(userId);

if (!rateLimit || now - rateLimit.startedAt >= CHAT_RATE_WINDOW) {
  rateLimit = {
    startedAt: now,
    count: 0
  };
}

if (rateLimit.count >= CHAT_RATE_LIMIT) {
  return res.status(429).json({
    error: 'Chat limit reached. Please wait 10 seconds before sending more messages.'
  });
}

rateLimit.count += 1;
chatRateLimits.set(userId, rateLimit);

    const result = await query(
      `INSERT INTO chat_messages (
         id,
         match_id,
         user_id,
         name,
         message,
         created_at,
         data
       )
       VALUES ($1, $2, $3, $4, $5, NOW(), $6)
       RETURNING *`,
      [
        crypto.randomUUID(),
        'demo',
        req.user.id,
        req.user.name,
        message,
        JSON.stringify({})
      ]
    );

    const row = result.rows[0];

    const savedMessage = {
      id: row.id,
      matchId: row.match_id,
      userId: Number(row.user_id),
      name: row.name,
      message: row.message,
      createdAt: row.created_at.toISOString()
    };

    broadcast({
      type: 'chat',
      message: savedMessage
    });

    return res.status(201).json({
      message: savedMessage
    });

  } catch (error) {
    console.error('Chat send error:', error);

    return res.status(500).json({
      error: 'Unable to send chat message.'
    });
  }
});

// ==========================================
// ADMIN SIMULATION
// ==========================================

app.post(
  '/api/matches/:id/simulate',
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      if (req.params.id !== 'demo') {
        return res.status(404).json({
          error: 'Match not found.'
        });
      }

      if (
        activePredictionWindow?.open &&
        Date.now() < activePredictionWindow.expiresAt
      ) {
        return res.status(409).json({
          error: 'Wait until the prediction window closes before simulating another ball.'
        });
      }

      if (simulatorTimer) {
        clearTimeout(simulatorTimer);
        simulatorTimer = null;
      }

      activePredictionWindow = null;

      const ball = await createAndBroadcastBall();

      runSimulator();

      return res.status(201).json(ball);

    } catch (error) {
      console.error('Admin simulation error:', error);

      return res.status(500).json({
        error: 'Unable to simulate ball.'
      });
    }
  }
);

// ==========================================
// WEBSOCKET UPGRADE
// ==========================================

httpServer.on('upgrade', (request, socket, head) => {
  const url = new URL(
    request.url,
    'http://localhost'
  );

  if (
    url.pathname !== '/ws' ||
    url.searchParams.get('matchId') !== 'demo'
  ) {
    socket.destroy();
    return;
  }

  wss.handleUpgrade(request, socket, head, ws => {
    wss.emit('connection', ws, request);
  });
});

// ==========================================
// WEBSOCKET CONNECTION
// ==========================================

wss.on('connection', async (ws, req) => {
  clients.add(ws);

  ws.on('close', () => {
    clients.delete(ws);
  });

  ws.on('error', error => {
    console.error('WebSocket error:', error);
    clients.delete(ws);
  });

  try {
    const url = new URL(
      req.url,
      'http://localhost'
    );

    const since = Math.max(
      0,
      Number(url.searchParams.get('since')) || 0
    );

    const balls = await getBalls(since);

    if (ws.readyState === 1) {
      ws.send(JSON.stringify({
        type: 'history',
        balls
      }));
    }

  } catch (error) {
    console.error('WebSocket history error:', error);

    if (ws.readyState === 1) {
      ws.send(JSON.stringify({
        type: 'error',
        message: 'Unable to load match history.'
      }));
    }
  }
});

// ==========================================
// LIVE MATCH SIMULATOR
// ==========================================

async function runSimulator() {
  if (simulatorTimer) {
    clearTimeout(simulatorTimer);
    simulatorTimer = null;
  }

  try {
    // Wait while the prediction window is open.
    if (activePredictionWindow?.open) {
      const remaining =
        activePredictionWindow.expiresAt - Date.now();

      if (remaining > 0) {
        simulatorTimer = setTimeout(
          runSimulator,
          remaining
        );

        return;
      }

      // Close the expired window before the next ball.
      activePredictionWindow = null;
    }

    const latestBall = await getLatestBall();

    if (latestBall) {
      const elapsed =
        Date.now() - new Date(latestBall.createdAt).getTime();

      if (elapsed < SIMULATOR_INTERVAL) {
        simulatorTimer = setTimeout(
          runSimulator,
          SIMULATOR_INTERVAL - elapsed
        );

        return;
      }
    }

    await createAndBroadcastBall();

  } catch (error) {
    console.error('Simulator error:', error);
  }

  const nextDelay = activePredictionWindow?.open
    ? Math.max(
        0,
        activePredictionWindow.expiresAt - Date.now()
      )
    : SIMULATOR_INTERVAL;

  simulatorTimer = setTimeout(
    runSimulator,
    nextDelay
  );
}

// ==========================================
// RESTORE PREDICTION WINDOW AFTER RESTART
// ==========================================

async function restorePredictionWindow() {
  const lastBall = await getLatestBall();

  if (!lastBall) return;

  const completedOver =
    lastBall.legal && lastBall.ballInOver === 6;

  const inningsFinished = isInningsFinished(lastBall);

  if (!completedOver && !inningsFinished) {
    return;
  }

  const elapsed =
    Date.now() - new Date(lastBall.createdAt).getTime();

  const remaining =
    PREDICTION_WINDOW_DURATION - elapsed;

  if (remaining <= 0) {
    return;
  }

  openPredictionWindow(lastBall, remaining);

  console.log(
    `Restored prediction window with ${Math.ceil(remaining / 1000)} seconds remaining.`
  );
}

// ==========================================
// START SERVER
// ==========================================

async function startServer() {
  try {
    await testDatabaseConnection();

    await restoreSequence();

    await restorePredictionWindow();

    httpServer.listen(PORT, () => {
      console.log(
        `Krikbuzz API running at http://localhost:${PORT}`
      );

      runSimulator();
    });

  } catch (error) {
    console.error('Server startup failed:', error);
    process.exit(1);
  }
}

startServer();
