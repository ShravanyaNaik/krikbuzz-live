
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const jsonPath = path.join(currentDir, '../data/krikbuzz.json');

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is missing.');
}

if (!fs.existsSync(jsonPath)) {
  throw new Error(`JSON database not found: ${jsonPath}`);
}

const db = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 3,
  connectionTimeoutMillis: 20000,
  idleTimeoutMillis: 30000
});

const BATCH_SIZE = 200;

function makeValues(rows, columns) {
  const values = [];
  const placeholders = rows.map((row, rowIndex) => {
    const marks = columns.map((column, colIndex) => {
      values.push(row[column]);
      return `$${rowIndex * columns.length + colIndex + 1}`;
    });
    return `(${marks.join(',')})`;
  });

  return { values, placeholders };
}

async function insertBatches(table, columns, rows) {
  let inserted = 0;

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE);
    const { values, placeholders } = makeValues(batch, columns);

    const sql = `
      INSERT INTO ${table} (${columns.join(',')})
      VALUES ${placeholders.join(',')}
      ON CONFLICT DO NOTHING
    `;

    const client = await pool.connect();

    try {
      await client.query('BEGIN');
      await client.query(sql, values);
      await client.query('COMMIT');

      inserted += batch.length;
      console.log(`${table}: processed ${inserted}/${rows.length}`);
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // The connection may already be closed.
      }

      throw error;
    } finally {
      client.release();
    }
  }
}

async function migrate() {
  try {
    console.log('Starting JSON to Neon migration...');

    const users = (db.users || []).map(user => ({
      id: user.id,
      email: user.email,
      name: user.name,
      password_hash: user.passwordHash,
      role: user.role || 'fan',
      data: JSON.stringify({})
    }));

    const balls = (db.balls || []).map(ball => ({
      seq: ball.seq,
      match_id: ball.matchId,
      innings: ball.innings,
      over_number: ball.over,
      ball_in_over: ball.ballInOver,
      runs: ball.runs,
      wicket: ball.wicket,
      legal: ball.legal,
      label: ball.label,
      score: JSON.stringify(ball.score),
      created_at: ball.createdAt,
      data: JSON.stringify({})
    }));

    const predictions = (db.predictions || []).map(p => ({
      user_id: p.userId,
      match_id: p.matchId,
      innings: p.innings || 1,
      over_number: p.over,
      bucket_id: p.bucketId,
      points: p.points ?? null,
      scored: p.scored || false,
      actual_runs: p.actualRuns ?? null,
      actual_bucket: p.actualBucket ?? null,
      created_at: p.createdAt || null,
      data: JSON.stringify({})
    }));

    const messages = (db.chat || []).map(message => ({
      id: message.id,
      match_id: message.matchId,
      user_id: message.userId,
      name: message.name,
      message: message.message,
      created_at: message.createdAt,
      data: JSON.stringify({})
    }));

    await insertBatches(
      'users',
      ['id', 'email', 'name', 'password_hash', 'role', 'data'],
      users
    );

    await insertBatches(
      'balls',
      [
        'seq', 'match_id', 'innings', 'over_number',
        'ball_in_over', 'runs', 'wicket', 'legal',
        'label', 'score', 'created_at', 'data'
      ],
      balls
    );

    await insertBatches(
      'predictions',
      [
        'user_id', 'match_id', 'innings', 'over_number',
        'bucket_id', 'points', 'scored', 'actual_runs',
        'actual_bucket', 'created_at', 'data'
      ],
      predictions
    );

    await insertBatches(
      'chat_messages',
      [
        'id', 'match_id', 'user_id', 'name',
        'message', 'created_at', 'data'
      ],
      messages
    );

    await pool.query(`
      SELECT setval(
        pg_get_serial_sequence('users', 'id'),
        COALESCE((SELECT MAX(id) FROM users), 1),
        true
      )
    `);

    console.log('\nMigration completed!');
    console.log('Users:', users.length);
    console.log('Balls:', balls.length);
    console.log('Predictions:', predictions.length);
    console.log('Chat messages:', messages.length);
  } catch (error) {
    console.error('\nMigration failed:', error.message);
    console.error('You can rerun this script; existing records are skipped.');
  } finally {
    await pool.end();
  }
}

migrate();
