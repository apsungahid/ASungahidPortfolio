// CLI: npm run create-admin. Prompts for an email and password (input hidden). A new email adds
// another account that can sign in to the admin; an existing one gets the new password and is
// signed out on every device. Lists the accounts first.
import readline from 'node:readline';
import { loadConfig, loadEnvFile } from './config.js';
import { openDb, migrate } from './db.js';
import { saveUser, MIN_PASSWORD } from './auth.js';

// Reads answers line by line, so typed and piped input both work. Hidden prompts do not echo.
function prompter(rl) {
  const lines = rl[Symbol.asyncIterator]();
  let muted = false;
  const write = rl._writeToOutput ? rl._writeToOutput.bind(rl) : null;
  if (write) rl._writeToOutput = s => { if (!muted) write(s); };
  return async (question, hidden = false) => {
    process.stdout.write(question);
    muted = hidden && process.stdin.isTTY;
    const { value, done } = await lines.next();
    if (muted) process.stdout.write('\n');
    muted = false;
    if (done) throw new Error('Input ended before all answers were given.');
    return value;
  };
}

loadEnvFile();
const config = loadConfig();
const db = openDb(config.dbPath);
migrate(db);
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
const ask = prompter(rl);
try {
  const existing = db.prepare('SELECT email FROM users ORDER BY id').pluck().all();
  if (existing.length) console.log(`Accounts that can sign in: ${existing.join(', ')}.\nEnter one of these to change its password, or a new email to add an account.`);
  const email = await ask('Admin email: ');
  const pw = await ask(`Password (at least ${MIN_PASSWORD} characters): `, true);
  const pw2 = await ask('Repeat password: ', true);
  if (pw !== pw2) throw new Error('The passwords do not match.');
  const saved = await saveUser(db, email, pw);
  console.log(`Saved: ${saved} can sign in to the admin.`);
} catch (e) {
  console.error(e.issues ? 'That is not a valid email address.' : e.message);
  process.exitCode = 1;
} finally { rl.close(); db.close(); }
