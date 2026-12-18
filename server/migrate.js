// CLI: npm run migrate. Applies pending SQL migrations and exits.
import { loadConfig, loadEnvFile } from './config.js';
import { openDb, migrate } from './db.js';

loadEnvFile();
const config = loadConfig();
const db = openDb(config.dbPath);
const applied = migrate(db);
db.close();
console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Database is up to date.');
