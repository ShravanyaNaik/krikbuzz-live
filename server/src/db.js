import fs from 'node:fs';
import path from 'node:path';

const dataDir = path.resolve('data');
fs.mkdirSync(dataDir, { recursive: true });
const file = path.join(dataDir, 'krikbuzz.json');

const initial = { balls: [], users: [], predictions: [], chat: [] };
let state = initial;
if (fs.existsSync(file)) {
  try { state = { ...initial, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; }
  catch { console.warn('Could not read database file; starting with empty data.'); }
}
export function readDb() { return state; }
export function writeDb() {
  fs.writeFileSync(file, JSON.stringify(state, null, 2));
}
export function nextUserId() { return state.users.reduce((m, u) => Math.max(m, u.id), 0) + 1; }
