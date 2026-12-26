
import pg from 'pg';

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is missing. Check your server/.env file.');
}

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  },
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000
});

pool.on('error', (err) => {
  console.error('Unexpected Neon database connection error:', err.message);
});

export async function query(text, params = []) {
  return pool.query(text, params);
}

export async function testDatabaseConnection() {
  const result = await query(
    'SELECT current_database() AS database, NOW() AS connected_at'
  );

  console.log('Connected to Neon PostgreSQL:', result.rows[0].database);

  return result.rows[0];
}
