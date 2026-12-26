
import { query } from './db.js';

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
  return (
    wickets >= MAX_WICKETS ||
    legalBalls >= MAX_OVERS * 6 ||
    (
      innings === 2 &&
      targetRuns !== null &&
      totalRuns >= targetRuns
    )
  );
}

function startNextInnings() {
  if (innings === 1) {
    targetRuns = totalRuns + 1;
    innings = 2;
  } else {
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

function mapBall(row) {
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

export async function getBalls(since = 0) {
  const result = await query(
    `SELECT * FROM balls
     WHERE match_id = $1 AND seq > $2
     ORDER BY seq ASC`,
    ['demo', since]
  );

  return result.rows.map(mapBall);
}

export async function makeBall() {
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

  await query(
    `INSERT INTO balls (
      seq, match_id, innings, over_number, ball_in_over,
      runs, wicket, legal, label, score, created_at, data
    )
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
    ON CONFLICT (seq) DO NOTHING`,
    [
      ball.seq,
      ball.matchId,
      ball.innings,
      ball.over,
      ball.ballInOver,
      ball.runs,
      ball.wicket,
      ball.legal,
      ball.label,
      JSON.stringify(ball.score),
      ball.createdAt,
      JSON.stringify({})
    ]
  );

  return ball;
}

export async function restoreSequence() {
  const result = await query(
    `SELECT * FROM balls
     WHERE match_id = $1
     ORDER BY seq ASC`,
    ['demo']
  );

  const balls = result.rows.map(mapBall);

  if (!balls.length) {
    sequence = 0;
    innings = 1;
    totalRuns = 0;
    wickets = 0;
    legalBalls = 0;
    partnershipRuns = 0;
    targetRuns = null;
    return;
  }

  const last = balls[balls.length - 1];

  sequence = last.seq;
  innings = last.innings || 1;
  totalRuns = Number(last.score.runs || 0);
  wickets = Number(last.score.wickets || 0);

  const [overs, ballCount] = last.score.overs
    .split('.')
    .map(Number);

  legalBalls = overs * 6 + ballCount;

  if (innings === 2) {
    const firstInningsBalls = balls.filter(
      ball => ball.innings === 1
    );

    if (firstInningsBalls.length) {
      const firstLast =
        firstInningsBalls[firstInningsBalls.length - 1];

      targetRuns = Number(firstLast.score.runs) + 1;
    }
  } else {
    targetRuns = null;
  }

  const currentInningsBalls = balls.filter(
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
