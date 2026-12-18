import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { loadConfig, ROOT } from '../server/config.js';

test('defaults are sensible for development', () => {
  const c = loadConfig({});
  assert.equal(c.env, 'development');
  assert.equal(c.port, 3000);
  assert.equal(c.dbPath, path.join(ROOT, 'data', 'portfolio.db'));
  assert.equal(c.smtp, null);
});

test('production requires a long SESSION_SECRET', () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'production' }), /SESSION_SECRET/);
  assert.throws(() => loadConfig({ NODE_ENV: 'production', SESSION_SECRET: 'short' }), /SESSION_SECRET/);
  const c = loadConfig({ NODE_ENV: 'production', SESSION_SECRET: 'x'.repeat(32), DATA_DIR: '/var/lib/portfolio' });
  assert.equal(c.isProd, true);
  assert.equal(c.dataDir, path.resolve('/var/lib/portfolio')); // absolute paths are kept (on Windows, on the current drive)
});

test('rejects a bad port and a bad public URL', () => {
  assert.throws(() => loadConfig({ PORT: 'abc' }), /PORT/);
  assert.throws(() => loadConfig({ PUBLIC_URL: 'not a url' }), /PUBLIC_URL/);
});

test('empty values from .env count as unset', () => {
  const c = loadConfig({ SMTP_HOST: '', NOTIFY_EMAIL: '', PORT: '' });
  assert.equal(c.smtp, null);
  assert.equal(c.port, 3000);
});
