// Test helpers: an in-memory, migrated database and an app built on it.
import { loadConfig } from '../server/config.js';
import { openDb, migrate } from '../server/db.js';
import { createApp } from '../server/app.js';

export function makeApp(env = {}) {
  const config = loadConfig({ NODE_ENV: 'test', ...env });
  const db = openDb(':memory:');
  migrate(db);
  return { app: createApp({ config, db }), db, config };
}
