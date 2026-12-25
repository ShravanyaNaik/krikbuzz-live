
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

let partnershipRuns = 0;
let targetRuns = null;

function inningsCompleted() {
  const allOut = wickets >= MAX_WICKETS;
  const oversCompleted = legalBalls >= MAX_OVERS * 6;
  const targetReached =
    innings === 2 &&
    targetRuns !== null &&
    totalRuns >= targetRuns;

  return allOut || oversCompleted || targetReached;
}

function startNextInnings() {
  if (innings === 1) {
    // The second innings must score one more run to win.
    targetRuns = totalRuns + 1;
    innings = 2;
  } else {
    // Start a fresh demo match after the second innings.
    innings = 1;
    targetRuns = null;
  }

  totalRuns = 0;
  wickets = 0;
  legalBalls = 0;
  partnershipRuns = 0;
}

export function getScore() {
  const overs = `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;

  const runRate = legalBalls
    ? Number((totalRuns / (legalBalls / 6)).toFixed(2))
    : 0;

  let runsRequired = null;
  let ballsRemaining = null;
  let requiredRunRate = null;

  if (innings === 2 && targetRuns !== null) {
    runsRequired = Math.max(0, targetRuns - totalRuns);
    ballsRemaining = Math.max(0, MAX_OVERS * 6 - legalBalls);

    if (runsRequired === 0) {
      requiredRunRate = 0;
    } else if (ballsRemaining > 0) {
      requiredRunRate = Number(
        (runsRequired / (ballsRemaining / 6)).toFixed(2)
      );
    }
  }

  return {
    innings,
    runs: totalRuns,
    wickets,
    overs,
    runRate,
    partnership: partnershipRuns,
    target: innings === 2 ? targetRuns : null,
    runsRequired,
    ballsRemaining,
    requiredRunRate
  };
}

export function getBalls(since = 0) {
  return readDb().balls.filter(ball => ball.seq > since);
}

export function makeBall() {
  // Complete the previous innings before generating another delivery.
  if (inningsCompleted()) {
    startNextInnings();
  }

  const outcome = outcomes[
    Math.floor(Math.random() * outcomes.length)
  ];

  sequence++;

  totalRuns += outcome.runs;
  partnershipRuns += outcome.runs;

  if (outcome.wicket) {
    wickets++;
    partnershipRuns = 0;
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

  const sortedBalls = [...db.balls].sort(
    (a, b) => a.seq - b.seq
  );

  const last = sortedBalls[sortedBalls.length - 1];

  sequence = last.seq;
  innings = last.innings || 1;
  totalRuns = Number(last.score.runs || 0);
  wickets = Number(last.score.wickets || 0);

  const [overs, balls] = last.score.overs.split('.').map(Number);
  legalBalls = overs * 6 + balls;

  if (innings === 2) {
    const firstInningsBalls = sortedBalls.filter(
      ball => ball.innings === 1
    );

    if (firstInningsBalls.length > 0) {
      const firstInningsLastBall =
        firstInningsBalls[firstInningsBalls.length - 1];

      targetRuns = Number(firstInningsLastBall.score.runs) + 1;
    }
  } else {
    targetRuns = null;
  }

  const currentInningsBalls = sortedBalls.filter(
    ball => ball.innings === innings
  );

  partnershipRuns = 0;

  for (const ball of currentInningsBalls) {
    if (ball.wicket) {
      partnershipRuns = 0;
    } else {
      partnershipRuns += Number(ball.runs || 0);
    }
  }
}
