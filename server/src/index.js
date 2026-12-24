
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
import { getScore, getBalls, makeBall, restoreSequence } from './match.js';

if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET is missing. Check your .env file.');
}

const app = express();

app.use(cors({
  origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173'
}));
app.use(express.json());

const RUN_BUCKETS = [
  { id: '0-5', label: '0–5 runs', min: 0, max: 5 },
  { id: '6-10', label: '6–10 runs', min: 6, max: 10 },
  { id: '11-15', label: '11–15 runs', min: 11, max: 15 },
  { id: '16-20', label: '16–20 runs', min: 16, max: 20 },
  { id: '21+', label: '21+ runs', min: 21, max: Infinity }
];

function getBucket(runs) {
  return RUN_BUCKETS.find(bucket =>
    runs >= bucket.min && runs <= bucket.max
  );
}

function getTargetOver() {
  const balls = readDb().balls
    .filter(ball => ball.matchId === 'demo')
    .sort((a, b) => a.seq - b.seq);

  if (!balls.length) {
    return { innings: 1, over: 0 };
  }

  const lastBall = balls[balls.length - 1];
  const completedOvers = Number(lastBall.score.overs.split('.')[0]);
  const inningsFinished =
    lastBall.score.wickets >= 10 || completedOvers >= 20;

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

function scoreCompletedOver(innings, over) {
  const db = readDb();

  const overBalls = db.balls.filter(
    ball =>
      ball.matchId === 'demo' &&
      ball.innings === innings &&
      ball.over === over
  );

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

    const difference = Math.abs(
      predictedIndex - actualIndex
    );

    prediction.actualRuns = actualRuns;
    prediction.actualBucket = actualBucket.id;
    prediction.points =
      difference === 0 ? 10 : difference === 1 ? 3 : 0;

    prediction.scored = true;
    changed = true;
  }

  if (changed) writeDb();
}



function createCommentary(ball) {
  if (ball.wicket) {
    return `OUT! A wicket falls! ${ball.score.runs} runs on the board.`;
  }

  if (!ball.legal) {
    return `${ball.label}! An extra delivery.`;
  }

  if (ball.runs === 6) {
    return 'SIX! What a powerful hit!';
  }

  if (ball.runs === 4) {
    return 'FOUR! Beautiful boundary!';
  }

  if (ball.runs === 0) {
    return 'Dot ball! The bowler keeps things tight.';
  }

  return `${ball.runs} run${ball.runs > 1 ? 's' : ''} taken. The score moves to ${ball.score.runs}.`;
}

function createAndBroadcastBall() {
  const ball = makeBall();

  if (ball.legal && ball.ballInOver === 6) {
    scoreCompletedOver(ball.innings, ball.over);
  }

  broadcast({ type: 'ball', ...ball });

  broadcast({
    type: 'commentary',
    seq: ball.seq,
    commentary: createCommentary(ball)
  });

  return ball;
}




// Health
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// Signup
app.post('/api/auth/signup', async (req, res) => {
  const { email, password, name } = req.body || {};

  if (!email || !password || !name || password.length < 8) {
    return res.status(400).json({
      error: 'Name, valid email and password (8+ characters) are required.'
    });
  }

  const db = readDb();

  if (db.users.some(
    user => user.email.toLowerCase() === String(email).toLowerCase()
  )) {
    return res.status(409).json({ error: 'Email already registered.' });
  }

  const user = {
    id: nextUserId(),
    email: String(email).toLowerCase(),
    name: String(name),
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

  res.status(201).json({
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role
    }
  });
});

// Login
app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body || {};

  const user = readDb().users.find(
    u => u.email === String(email || '').toLowerCase()
  );

  if (!user || !(await bcrypt.compare(password || '', user.passwordHash))) {
    return res.status(401).json({ error: 'Invalid email or password.' });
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

  res.json({
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role
    }
  });
});

// ===== ASK THE MATCH =====
app.post('/api/matches/:id/ask', requireAuth, async (req, res) => {
  try {
    if (req.params.id !== 'demo') {
      return res.status(404).json({ error: 'Match not found.' });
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

    const db = readDb();
    const balls = db.balls.filter(ball => ball.matchId === 'demo');

    const matchContext = {
      score: getScore(),
      recentBalls: balls.slice(-12).map(ball => ({
        over: ball.over,
        ball: ball.ballInOver,
        runs: ball.runs,
        wicket: ball.wicket,
        label: ball.label
      }))
    };

    const answer = await askGemini(question, matchContext);

    res.json({ question, answer });

  } catch (error) {
    console.error('Ask Match error:', error.message);
    console.error('Full Gemini error:', error);

    res.status(500).json({
      error: 'Unable to answer right now. Please try again.'
    });
  }
});

// Matches
app.get('/api/matches', (_req, res) => {
  res.json([{
    id: 'demo',
    title: 'Live Demo Match',
    status: 'live',
    score: getScore()
  }]);
});

// Ball-by-ball feed
app.get('/api/matches/:id/balls', (req, res) => {
  if (req.params.id !== 'demo') {
    return res.status(404).json({ error: 'Match not found.' });
  }

  const since = Math.max(0, Number(req.query.since) || 0);

  res.json({ balls: getBalls(since) });
});

// Prediction status for the logged-in fan
// Prediction status for the logged-in fan
app.get('/api/matches/:id/predictions/status', requireAuth, (req, res) => {
  if (req.params.id !== 'demo') {
    return res.status(404).json({ error: 'Match not found.' });
  }

  const db = readDb();
  const target = getTargetOver();

  const overStarted = db.balls.some(
    ball =>
      ball.matchId === 'demo' &&
      ball.innings === target.innings &&
      ball.over === target.over
  );

  const myPrediction = db.predictions.find(
    prediction =>
      prediction.userId === req.user.id &&
      prediction.matchId === 'demo' &&
      (prediction.innings || 1) === target.innings &&
      prediction.over === target.over
  );

  res.json({
    targetInnings: target.innings,
    targetOver: target.over,
    locked: overStarted,
    buckets: RUN_BUCKETS.map(({ id, label }) => ({
      id,
      label
    })),
    prediction: myPrediction || null
  });
});

// Submit a prediction
app.post('/api/matches/:id/predictions', requireAuth, (req, res) => {
  if (req.params.id !== 'demo') {
    return res.status(404).json({ error: 'Match not found.' });
  }

  const { bucketId } = req.body || {};

  if (!RUN_BUCKETS.some(bucket => bucket.id === bucketId)) {
    return res.status(400).json({
      error: 'Choose a valid run bucket.'
    });
  }

  const target = getTargetOver();
  const db = readDb();



  const existing = db.predictions.find(
    prediction =>
      prediction.userId === req.user.id &&
      prediction.matchId === 'demo' &&
      (prediction.innings || 1) === target.innings &&
      prediction.over === target.over
  );

  if (existing) {
    return res.status(409).json({
      error: 'You have already predicted for this over.'
    });
  }

  const prediction = {
    userId: req.user.id,
    matchId: 'demo',
    innings: target.innings,
    over: target.over,
    bucketId,
    points: null,
    scored: false,
    createdAt: new Date().toISOString()
  };

  db.predictions.push(prediction);
  writeDb();

  res.status(201).json({
    message: 'Prediction submitted successfully!',
    prediction
  });
});

// Leaderboard
app.get('/api/matches/:id/leaderboard', (req, res) => {
  if (req.params.id !== 'demo') {
    return res.status(404).json({ error: 'Match not found.' });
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
          (total, prediction) => total + (prediction.points || 0),
          0
        ),
        predictions: predictions.length,
        exactPredictions: predictions.filter(
          prediction => prediction.scored && prediction.points === 10
        ).length
      };
    })
    .filter(user => user.predictions > 0)
    .sort((a, b) => b.points - a.points);

  res.json({ leaderboard });
});


// ===== FAN CHAT =====

const chatRateLimits = new Map();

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
    return res.status(404).json({ error: 'Match not found.' });
  }

  const messages = readDb().chat
    .filter(message => message.matchId === 'demo')
    .slice(-50);

  res.json({ messages });
});

// Send a chat message
app.post('/api/matches/:id/chat', requireAuth, (req, res) => {
  if (req.params.id !== 'demo') {
    return res.status(404).json({ error: 'Match not found.' });
  }

  const messageText = String(req.body?.message || '').trim();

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

  // Basic message moderation
  if (containsAbuse(messageText)) {
    return res.status(422).json({
      error: 'Please keep the chat respectful.'
    });
  }

  // Maximum 5 messages in a rolling 10-second window
  const userId = req.user.id;
  const now = Date.now();

  const recentMessages = (chatRateLimits.get(userId) || [])
    .filter(time => now - time < 10000);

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

  // Send the new message to connected fans
  broadcast({
    type: 'chat',
    message: chatMessage
  });

  res.status(201).json({
    message: 'Message sent successfully!',
    chatMessage
  });
});


// Admin simulation endpoint
app.post('/api/matches/:id/simulate', requireAuth, requireAdmin, (req, res) => {
  if (req.params.id !== 'demo') {
    return res.status(404).json({ error: 'Match not found.' });
  }

  res.status(201).json(createAndBroadcastBall());
});

// WebSocket
const httpServer = createServer(app);
const wss = new WebSocketServer({ noServer: true });
const clients = new Set();

function broadcast(message) {
  const payload = JSON.stringify(message);

  for (const client of clients) {
    if (client.readyState === 1) {
      client.send(payload);
    }
  }
}

httpServer.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url, 'http://localhost');

  if (
    url.pathname !== '/ws' ||
    url.searchParams.get('matchId') !== 'demo'
  ) {
    return socket.destroy();
  }

  wss.handleUpgrade(request, socket, head, ws => {
    wss.emit('connection', ws, request);
  });
});


wss.on('connection', (ws, request) => {
  const url = new URL(request.url, 'http://localhost');
  const since = Math.max(
    0,
    Number(url.searchParams.get('since')) || 0
  );

  // Register client before replaying missed events.
  clients.add(ws);

  // Replay missed balls in sequence order.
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
});


// Start server
restoreSequence();

httpServer.listen(Number(process.env.PORT) || 4000, () => {
  console.log(
    `Krikbuzz API running at http://localhost:${process.env.PORT || 4000}`
  );
});

// Always-live demo simulator
setInterval(() => {
  createAndBroadcastBall();
}, 2500);


