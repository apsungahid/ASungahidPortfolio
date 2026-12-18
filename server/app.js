// Express app wiring. Kept separate from index.js so tests can build an app without listening.
import express from 'express';
import helmet from 'helmet';
import { publicRoutes } from './routes/public.js';
import { adminRoutes } from './routes/admin.js';
import { sessionMiddleware, authRoutes, requireAdmin, csrf } from './auth.js';
import { createMailer } from './mail.js';

export function createApp({ config, db, mailer = createMailer(config) }) {
  const app = express();
  app.disable('x-powered-by');
  if (config.isProd) app.set('trust proxy', 'loopback'); // Caddy on the same host

  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        // TODO(phase 6): self-host fonts and drop the Google Fonts hosts below.
        styleSrc: ["'self'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        ...(config.isProd ? { upgradeInsecureRequests: [] } : {})
      }
    },
    hsts: config.isProd
  }));

  app.use('/api/admin', express.json({ limit: '1mb' })); // saved plans carry Markdown and structured output
  app.use('/api', express.json({ limit: '100kb' }));

  app.get('/api/health', (req, res) => {
    let dbOk = false;
    try { dbOk = db.prepare('SELECT 1').pluck().get() === 1; } catch { /* reported below */ }
    res.status(dbOk ? 200 : 503).json({ ok: dbOk, db: dbOk ? 'ok' : 'unavailable' });
  });

  app.use('/api', publicRoutes(db, { mailer }));

  app.use('/api/admin', sessionMiddleware(config, db), authRoutes(db));
  app.use('/api/admin', requireAdmin, csrf, adminRoutes(db, config));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // Derivatives only; originals in data/uploads are never served. Filenames are content-unique.
  app.use('/media', express.static(config.mediaDir, { index: false, dotfiles: 'deny', immutable: true, maxAge: '365d', fallthrough: true }));

  app.use(express.static(config.publicDir, { index: 'index.html', maxAge: config.isProd ? '1h' : 0 }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    const message = status >= 500 ? 'Something went wrong on the server.' : (err.expose && err.message) || 'Bad request';
    if (req.path.startsWith('/api')) res.status(status).json(err.fields && status < 500 ? { error: message, field: err.field, fields: err.fields } : { error: message });
    else res.status(status).type('text').send(message);
  });

  return app;
}
