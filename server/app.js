// Express app wiring. Kept separate from index.js so tests can build an app without listening.
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import { publicRoutes } from './routes/public.js';
import { adminRoutes } from './routes/admin.js';
import { publicContentRoutes, adminContentRoutes } from './content.js';
import { sessionMiddleware, authRoutes, requireAdmin, csrf } from './auth.js';

export function createApp({ config, db }) {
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

  app.use('/api', express.json({ limit: '100kb' }));

  app.get('/api/health', (req, res) => {
    let dbOk = false;
    try { dbOk = db.prepare('SELECT 1').pluck().get() === 1; } catch { /* reported below */ }
    res.status(dbOk ? 200 : 503).json({ ok: dbOk, db: dbOk ? 'ok' : 'unavailable' });
  });

  app.use('/api', publicRoutes(db));
  app.use('/api', publicContentRoutes(db));

  app.use('/api/admin', sessionMiddleware(config, db), authRoutes(db));
  app.use('/api/admin', requireAdmin, csrf, adminRoutes(db, config));
  app.use('/api/admin', requireAdmin, csrf, adminContentRoutes(db));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // Derivatives only; originals in data/uploads are never served. Filenames are content-unique.
  app.use('/media', express.static(config.mediaDir, { index: false, dotfiles: 'deny', immutable: true, maxAge: '365d', fallthrough: true }));

  app.use(express.static(config.publicDir, { index: 'index.html', maxAge: config.isProd ? '1h' : 0 }));

  // Page addresses. The public pages share index.html (the script reads the path); the admin has its own page.
  const page = file => (req, res) => res.sendFile(path.join(config.publicDir, file), { headers: { 'Cache-Control': 'no-cache' } });
  app.get(['/gallery', '/gallery/:slug', '/stories', '/stories/:slug', '/awards', '/about', '/contact'], page('index.html'));
  app.get('/admin', page('admin.html'));
  // Any other page address: the site's own "not found" page, with a real 404 status.
  app.use((req, res, next) => {
    if (req.method !== 'GET' || !req.accepts('html') || path.extname(req.path)) return next();
    res.status(404).sendFile(path.join(config.publicDir, 'index.html'), { headers: { 'Cache-Control': 'no-cache' } });
  });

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
