// Entry point: load config, open and migrate the database, start listening.
import { loadConfig, loadEnvFile } from './config.js';
import { openDb, migrate } from './db.js';
import { createApp } from './app.js';

loadEnvFile();
let config;
try { config = loadConfig(); } catch (e) { console.error(e.message); process.exit(1); }

const db = openDb(config.dbPath);
const applied = migrate(db);
if (applied.length) console.log(`Applied migrations: ${applied.join(', ')}`);

const app = createApp({ config, db });
const server = app.listen(config.port, config.host, () => {
  console.log(`Portfolio listening on http://${config.host}:${config.port} (${config.env})`);
});

function shutdown() {
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
