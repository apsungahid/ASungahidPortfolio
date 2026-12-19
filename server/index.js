// Entry point: load config, open and migrate the database, start listening.
import { loadConfig, loadEnvFile } from './config.js';
import { openDb, migrate } from './db.js';
import { createApp } from './app.js';
import { applyContestsFile } from './contests.js';

loadEnvFile();
let config;
try { config = loadConfig(); } catch (e) { console.error(e.message); process.exit(1); }

const db = openDb(config.dbPath);
const applied = migrate(db);
if (applied.length) console.log(`Applied migrations: ${applied.join(', ')}`);
try { applyContestsFile(db, config.contestsFile, m => console.log(m)); } catch (e) { console.error('content/contests.md could not be applied:', e.message); }

const app = createApp({ config, db });
// Express 5 passes a failed listen (such as a port already in use) to this callback instead of throwing.
const server = app.listen(config.port, config.host, err => {
  if (err) {
    console.error(err.code === 'EADDRINUSE'
      ? `Port ${config.port} is already in use: the site is probably already running in another terminal (stop it with Ctrl-C there), or set PORT to use another port.`
      : `Could not start: ${err.message}`);
    db.close();
    process.exit(1);
  }
  console.log(`Portfolio listening on http://${config.host}:${config.port} (${config.env})`);
});

function shutdown() {
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(1), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
