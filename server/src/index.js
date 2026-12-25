
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { WebSocketServer } from 'ws';
import { createServer } from 'node:http';

import { askGemini } from '../ai.js';
import { readDb, writeDb, nextUserId } from './db.js';
import { requireAuth, requireAdmin } from './auth.js';
import {
  getScore,
  getBalls,
  makeBall,
  restoreSequence
} from './match.js';

if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET is missing. Check your .env file.');
}

const app = express();
const httpServer = createServer(app);

app.set('etag', false);

app.use('/api', (_req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  next();
});

app.use(cors({
  origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173'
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

const chatRateLimits = new Map();
const clients = new Set();

const wss = new WebSocketServer({ noServer: true });

let simulatorTimer = null;

// This is open only during the 15-second prediction window.
let activePredictionWindow = null;

// ==========================================
// HELPER FUNCTIONS
// ==========================================

function getBucket(runs) {
  return RUN_BUCKETS.find(
    bucket => runs >= bucket.min && runs <= bucket.max
  );
}

function getLatestBall() {
  const balls = readDb().balls
    .filter(ball => ball.matchId === 'demo')
    .sort((a, b) => b.seq - a.seq);

  return balls[0] || null;
}

// Finds the next over that will be played.
// It does NOT mean that predictions are currently open.
function getTargetOver() {
  // During the prediction window, use its exact target.
  if (activePredictionWindow?.open) {
    return {
      innings: activePredictionWindow.innings,
      over: activePredictionWindow.over
    };
  }

  const lastBall = getLatestBall();

  if (!lastBall) {
    return { innings: 1, over: 0 };
  }

  const completedOvers = Number(
    lastBall.score.overs.split('.')[0]
  );

  const inningsFinished =
    lastBall.score.wickets >= 10 ||
    completedOvers >= 20;

  if (inningsFinished) {
    return {
      innings: lastBall.innings === 1 ? 2 : 1,
      over: 0
    };
  }

  return {
    innings: lastBall.innings || 1,
    over: lastBall.over + 1
  };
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

function scoreCompletedOver(innings, over) {
  const db = readDb();

  const sortedBalls = db.balls
    .filter(ball => ball.matchId === 'demo')
    .sort((a, b) => a.seq - b.seq);

  // Use only the latest occurrence of this over.
  // This prevents old simulator cycles from being mixed in.
  let lastIndex = sortedBalls.length - 1;

  while (
    lastIndex >= 0 &&
    !(
      sortedBalls[lastIndex].innings === innings &&
      sortedBalls[lastIndex].over === over
    )
  ) {
    lastIndex--;
  }

  if (lastIndex < 0) return;

  const overBalls = [];

  for (let i = lastIndex; i >= 0; i--) {
    const ball = sortedBalls[i];

    if (
      ball.innings !== innings ||
      ball.over !== over
    ) {
      break;
    }

    overBalls.unshift(ball);
  }

  const legalBallCount = overBalls.filter(
    ball => ball.legal
  ).length;

  if (legalBallCount < 6) return;

  const actualRuns = overBalls.reduce(
    (total, ball) => total + ball.runs,
    0
  );

  const actualBucket = getBucket(actualRuns);

  if (!actualBucket) return;

  let changed = false;

  for (const prediction of db.predictions) {
    if (
      prediction.matchId !== 'demo' ||
      (prediction.innings || 1) !== innings ||
      prediction.over !== over ||
      prediction.scored
    ) {
      continue;
    }

    const predictedIndex = RUN_BUCKETS.findIndex(
      bucket => bucket.id === prediction.bucketId
    );

    const actualIndex = RUN_BUCKETS.findIndex(
      bucket => bucket.id === actualBucket.id
    );

    if (predictedIndex < 0) continue;

    const difference = Math.abs(
      predictedIndex - actualIndex
    );

    prediction.actualRuns = actualRuns;
    prediction.actualBucket = actualBucket.id;

    prediction.points =
      difference === 0 ? 10 :
      difference === 1 ? 3 : 0;

    prediction.scored = true;
    changed = true;
  }

  if (changed) {
    writeDb();
  }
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

function createAndBroadcastBall() {
  // Close the prediction window before a delivery begins.
  activePredictionWindow = null;

  const ball = makeBall();

  if (ball.legal && ball.ballInOver === 6) {
    scoreCompletedOver(ball.innings, ball.over);
  }

  broadcast({
    type: 'ball',
    ...ball
  });

  broadcast({
    type: 'commentary',
    seq: ball.seq,
    commentary: createCommentary(ball)
  });

  return ball;
}

// ==========================================
// HEALTH
// ==========================================

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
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

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({
        error: 'Please enter a valid email address.'
      });
    }

    const db = readDb();

    if (db.users.some(
      user => user.email.toLowerCase() === normalizedEmail
    )) {
      return res.status(409).json({
        error: 'Email already registered.'
      });
    }

    const user = {
      id: nextUserId(),
      email: normalizedEmail,
      name: String(name).trim(),
      passwordHash: await bcrypt.hash(password, 10),
      role: 'fan'
    };

    db.users.push(user);
    writeDb();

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
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role
      }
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

    const user = readDb().users.find(
      u => u.email === normalizedEmail
    );

    if (
      !user ||
      !(await bcrypt.compare(
        typeof password === 'string' ? password : '',
        user.passwordHash
      ))
    ) {
      return res.status(401).json({
        error: 'Invalid email or password.'
      });
    }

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

    return res.json({
      token,
      user: {
        id: user.id,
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

    const question = String(
      req.body?.question || ''
    ).trim();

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

    const db = readDb();

    const balls = db.balls
      .filter(ball => ball.matchId === 'demo')
      .sort((a, b) => a.seq - b.seq);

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

    const answer = await askGemini(
      question,
      matchContext
    );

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

app.get('/api/matches/:id/balls', (req, res) => {
  if (req.params.id !== 'demo') {
    return res.status(404).json({
      error: 'Match not found.'
    });
  }

  const since = Math.max(
    0,
    Number(req.query.since) || 0
  );

  return res.json({
    balls: getBalls(since)
  });
});

// ==========================================
// PREDICTION STATUS
// ==========================================

app.get(
  '/api/matches/:id/predictions/status',
  requireAuth,
  (req, res) => {
    if (req.params.id !== 'demo') {
      return res.status(404).json({
        error: 'Match not found.'
      });
    }

    const db = readDb();
    const target = getTargetOver();

    // Predictions are open ONLY while the timer window is active.
    const locked = !(
      activePredictionWindow?.open &&
      activePredictionWindow.innings === target.innings &&
      activePredictionWindow.over === target.over
    );

    const myPrediction = db.predictions.find(
      prediction =>
        prediction.userId === req.user.id &&
        prediction.matchId === 'demo' &&
        (prediction.innings || 1) === target.innings &&
        prediction.over === target.over
    );

    return res.json({
      targetInnings: target.innings,
      targetOver: target.over,
      locked,
      buckets: RUN_BUCKETS.map(({ id, label }) => ({
        id,
        label
      })),
      prediction: myPrediction || null
    });
  }
);

// ==========================================
// SUBMIT PREDICTION
// ==========================================

app.post(
  '/api/matches/:id/predictions',
  requireAuth,
  (req, res) => {
    if (req.params.id !== 'demo') {
      return res.status(404).json({
        error: 'Match not found.'
      });
    }

    const target = getTargetOver();

    const innings = Number(
      req.body?.innings ?? target.innings
    );

    const over = Number(
      req.body?.over ?? target.over
    );

    const bucketId =
      req.body?.bucket ?? req.body?.bucketId;

    if (
      !Number.isInteger(innings) ||
      !Number.isInteger(over) ||
      innings < 1 ||
      innings > 2 ||
      over < 0 ||
      over >= 20
    ) {
      return res.status(400).json({
        error: 'Invalid innings or over.'
      });
    }

    if (!RUN_BUCKETS.some(
      bucket => bucket.id === bucketId
    )) {
      return res.status(400).json({
        error: 'Choose a valid run bucket.'
      });
    }

    // Reject predictions unless the exact window is open.
    const windowIsOpen = Boolean(
      activePredictionWindow?.open &&
      activePredictionWindow.innings === innings &&
      activePredictionWindow.over === over &&
      innings === target.innings &&
      over === target.over
    );

    if (!windowIsOpen) {
      return res.status(409).json({
        error: 'Predictions are closed for this over.'
      });
    }

    const db = readDb();

    // One prediction per fan per over.
    const existing = db.predictions.find(
      prediction =>
        prediction.userId === req.user.id &&
        prediction.matchId === 'demo' &&
        (prediction.innings || 1) === innings &&
        prediction.over === over
    );

    if (existing) {
      return res.status(409).json({
        error: 'You have already predicted for this over.'
      });
    }

    const prediction = {
      userId: req.user.id,
      matchId: 'demo',
      innings,
      over,
      bucketId,
      points: null,
      scored: false,
      createdAt: new Date().toISOString()
    };

    db.predictions.push(prediction);
    writeDb();

    return res.status(201).json({
      message: 'Prediction submitted successfully!',
      prediction
    });
  }
);

// ==========================================
// LEADERBOARD
// ==========================================

app.get('/api/matches/:id/leaderboard', (req, res) => {
  if (req.params.id !== 'demo') {
    return res.status(404).json({
      error: 'Match not found.'
    });
  }

  const db = readDb();

  const leaderboard = db.users
    .map(user => {
      const predictions = db.predictions.filter(
        prediction => prediction.userId === user.id
      );

      return {
        userId: user.id,
        name: user.name,
        points: predictions.reduce(
          (total, prediction) =>
            total + (prediction.points || 0),
          0
        ),
        predictions: predictions.length,
        exactPredictions: predictions.filter(
          prediction =>
            prediction.scored &&
            prediction.points === 10
        ).length
      };
    })
    .filter(user => user.predictions > 0)
    .sort((a, b) => b.points - a.points);

  return res.json({ leaderboard });
});

// ==========================================
// FAN CHAT
// ==========================================

const blockedWords = [
  'idiot',
  'stupid',
  'moron'
];

function containsAbuse(message) {
  const normalized = message.toLowerCase();

  return blockedWords.some(word =>
    new RegExp(`\\b${word}\\b`, 'i').test(normalized)
  );
}

// Get recent chat messages
app.get('/api/matches/:id/chat', requireAuth, (req, res) => {
  if (req.params.id !== 'demo') {
    return res.status(404).json({
      error: 'Match not found.'
    });
  }

  const messages = readDb().chat
    .filter(message => message.matchId === 'demo')
    .slice(-50);

  return res.json({ messages });
});

// Send a chat message
app.post('/api/matches/:id/chat', requireAuth, (req, res) => {
  if (req.params.id !== 'demo') {
    return res.status(404).json({
      error: 'Match not found.'
    });
  }

  // Accept both the required "text" field and older "message" clients.
  const messageText = String(
    req.body?.text ?? req.body?.message ?? ''
  ).trim();

  if (!messageText) {
    return res.status(400).json({
      error: 'Message cannot be empty.'
    });
  }

  if (messageText.length > 500) {
    return res.status(400).json({
      error: 'Message cannot exceed 500 characters.'
    });
  }

  if (containsAbuse(messageText)) {
    return res.status(422).json({
      error: 'Please keep the chat respectful.'
    });
  }

  // Maximum 5 messages in a rolling 10-second window.
  const userId = req.user.id;
  const now = Date.now();

  const recentMessages = (
    chatRateLimits.get(userId) || []
  ).filter(time => now - time < 10000);

  if (recentMessages.length >= 5) {
    return res.status(429).json({
      error: 'You are sending messages too quickly. Please wait.'
    });
  }

  recentMessages.push(now);
  chatRateLimits.set(userId, recentMessages);

  const db = readDb();

  const chatMessage = {
    id: `${userId}-${now}`,
    matchId: 'demo',
    userId,
    name: req.user.name,
    message: messageText,
    createdAt: new Date().toISOString()
  };

  db.chat.push(chatMessage);
  writeDb();

  broadcast({
    type: 'chat',
    message: chatMessage
  });

  return res.status(201).json({
    message: 'Message sent successfully!',
    chatMessage
  });
});

// ==========================================
// ADMIN SIMULATION
// ==========================================

app.post(
  '/api/matches/:id/simulate',
  requireAuth,
  requireAdmin,
  (req, res) => {
    if (req.params.id !== 'demo') {
      return res.status(404).json({
        error: 'Match not found.'
      });
    }

    // Prevent the pending simulator timer from creating
    // an additional ball immediately after manual simulation.
    if (simulatorTimer) {
      clearTimeout(simulatorTimer);
      simulatorTimer = null;
    }

    const ball = createAndBroadcastBall();

    runSimulator();

    return res.status(201).json(ball);
  }
);

// ==========================================
// WEBSOCKET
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

wss.on('connection', (ws, request) => {
  const url = new URL(
    request.url,
    'http://localhost'
  );

  const since = Math.max(
    0,
    Number(url.searchParams.get('since')) || 0
  );

  // Register before replaying missed balls.
  clients.add(ws);

  const missedBalls = getBalls(since)
    .sort((a, b) => a.seq - b.seq);

  for (const ball of missedBalls) {
    if (ws.readyState !== 1) break;

    ws.send(JSON.stringify({
      type: 'ball',
      ...ball
    }));

    if (ws.readyState !== 1) break;

    ws.send(JSON.stringify({
      type: 'commentary',
      seq: ball.seq,
      commentary: createCommentary(ball)
    }));
  }

  ws.on('close', () => {
    clients.delete(ws);
  });

  ws.on('error', error => {
    console.error('WebSocket error:', error.message);
    clients.delete(ws);
  });
});

// ==========================================
// LIVE MATCH SIMULATOR
// ==========================================

function runSimulator() {
  const currentScore = getScore();

  const [completedOvers, ballsInOver] =
    currentScore.overs.split('.').map(Number);

  const lastBall = getLatestBall();

  const inningsFinished =
    currentScore.wickets >= 10 ||
    completedOvers >= 20;

  const currentOverAlreadyStarted = Boolean(
    lastBall &&
    lastBall.innings === currentScore.innings &&
    lastBall.over === completedOvers
  );

  const isStartOfOver =
    !inningsFinished &&
    ballsInOver === 0 &&
    !currentOverAlreadyStarted;

  const delay = isStartOfOver ? 15000 : 2500;

  // Open predictions only during the 15-second pause
  // before the first ball of a new over.
  if (isStartOfOver) {
    activePredictionWindow = {
      innings: currentScore.innings,
      over: completedOvers,
      open: true
    };
  } else {
    activePredictionWindow = null;
  }

  console.log(
    `[Simulator] Innings ${currentScore.innings}, ` +
    `Overs ${currentScore.overs}. ` +
    (
      isStartOfOver
        ? `Prediction window OPEN for 15 seconds: Over ${completedOvers + 1}.`
        : 'Next ball in 2.5 seconds.'
    )
  );

  simulatorTimer = setTimeout(() => {
    // Close the window before the delivery is generated.
    activePredictionWindow = null;

    createAndBroadcastBall();

    runSimulator();
  }, delay);
}

// ==========================================
// START SERVER
// ==========================================

restoreSequence();

const PORT = Number(process.env.PORT) || 4000;

httpServer.listen(PORT, () => {
  console.log(`Krikbuzz API running at http://localhost:${PORT}`);

  runSimulator();
});
