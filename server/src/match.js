
import { readDb, writeDb } from './db.js';

const MAX_OVERS = 20;
const MAX_WICKETS = 10;

const outcomes = [
  { runs: 0, wicket: false, legal: true, label: 'dot ball' },
  { runs: 1, wicket: false, legal: true, label: '1 run' },
  { runs: 2, wicket: false, legal: true, label: '2 runs' },
  { runs: 4, wicket: false, legal: true, label: 'FOUR' },
  { runs: 6, wicket: false, legal: true, label: 'SIX' },
  { runs: 0, wicket: true, legal: true, label: 'WICKET' },
  { runs: 1, wicket: false, legal: false, label: 'wide' },
  { runs: 1, wicket: false, legal: false, label: 'no-ball' }
];

let sequence = 0;
let innings = 1;
let totalRuns = 0;
let wickets = 0;
let legalBalls = 0;

function inningsCompleted() {
  return wickets >= MAX_WICKETS || legalBalls >= MAX_OVERS * 6;
}

function startNextInnings() {
  innings = innings >= 2 ? 1 : innings + 1;
  totalRuns = 0;
  wickets = 0;
  legalBalls = 0;
}

export function getScore() {
  return {
    innings,
    runs: totalRuns,
    wickets,
    overs: `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`,
    runRate: legalBalls
      ? Number((totalRuns / (legalBalls / 6)).toFixed(2))
      : 0
  };
}

export function getBalls(since = 0) {
  return readDb().balls.filter(ball => ball.seq > since);
}

export function makeBall() {
  // Start a fresh innings when the previous one is complete.
  if (inningsCompleted()) {
    startNextInnings();
  }

  const outcome = outcomes[
    Math.floor(Math.random() * outcomes.length)
  ];

  sequence++;
  totalRuns += outcome.runs;

  if (outcome.wicket) {
    wickets++;
  }

  if (outcome.legal) {
    legalBalls++;
  }

  const ball = {
    seq: sequence,
    matchId: 'demo',
    innings,
    over: Math.floor(
      (legalBalls - (outcome.legal ? 1 : 0)) / 6
    ),
    ballInOver: outcome.legal
      ? ((legalBalls - 1) % 6) + 1
      : legalBalls % 6,
    runs: outcome.runs,
    wicket: outcome.wicket,
    legal: outcome.legal,
    label: outcome.label,
    score: getScore(),
    createdAt: new Date().toISOString()
  };

  const db = readDb();
  db.balls.push(ball);
  writeDb();

  return ball;
}

export function restoreSequence() {
  const db = readDb();

  if (!db.balls.length) return;

  const last = db.balls[db.balls.length - 1];

  sequence = last.seq;
  innings = last.innings || 1;
  totalRuns = last.score.runs;
  wickets = last.score.wickets;

  const [overs, balls] = last.score.overs.split('.').map(Number);
  legalBalls = overs * 6 + balls;
}
