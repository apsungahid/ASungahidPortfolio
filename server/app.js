// Express app wiring. Kept separate from index.js so tests can build an app without listening.
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import { publicRoutes } from './routes/public.js';
import { adminRoutes } from './routes/admin.js';
import { publicContentRoutes, adminContentRoutes } from './content.js';
import { tileRoutes, placeRoutes } from './maps.js';
import { contestRoutes } from './contests.js';
import { storageRoutes } from './storage.js';
import { pageMeta } from './meta.js';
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
        styleSrc: ["'self'"],
        fontSrc: ["'self'"],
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

  app.use('/api', tileRoutes(config));
  app.use('/api', publicRoutes(db, config));
  app.use('/api', publicContentRoutes(db));

  app.use('/api/admin', sessionMiddleware(config, db), authRoutes(db));
  const signedIn = requireAdmin(db);
  app.use('/api/admin', signedIn, csrf, adminRoutes(db, config));
  app.use('/api/admin', signedIn, csrf, adminContentRoutes(db));
  app.use('/api/admin', signedIn, csrf, placeRoutes(config));
  app.use('/api/admin', signedIn, csrf, contestRoutes(db, config));
  app.use('/api/admin', signedIn, csrf, storageRoutes(db, config));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // Derivatives only; originals in data/uploads are never served. Filenames are content-unique.
  app.use('/media', express.static(config.mediaDir, { index: false, dotfiles: 'deny', immutable: true, maxAge: '365d', fallthrough: true }));

  // Page addresses. The public pages share index.html (the script reads the path), with a head written
  // for each address (title, description, link-preview tags) and a 404 status for addresses that do not exist.
  const meta = pageMeta(db, config);
  const publicPage = (req, res) => { const { status, html } = meta.render(req.path); res.status(status).set('Cache-Control', 'no-cache').type('html').send(html); };
  app.get(['/', '/index.html'], publicPage);
  app.get('/sitemap.xml', (req, res) => res.set('Cache-Control', 'no-cache').type('application/xml').send(meta.sitemap()));
  app.get('/robots.txt', (req, res) => res.set('Cache-Control', 'no-cache').type('text/plain').send(meta.robots()));

  // Leaflet (map library, BSD-2-Clause) straight from its npm package.
  app.use('/vendor/leaflet', express.static(path.join(config.publicDir, '..', 'node_modules', 'leaflet', 'dist'), { index: false, maxAge: config.isProd ? '7d' : 0 }));
  app.use(express.static(config.publicDir, { index: false, maxAge: config.isProd ? '1h' : 0 }));

  app.get('/admin', (req, res) => res.sendFile(path.join(config.publicDir, 'admin.html'), { headers: { 'Cache-Control': 'no-cache' } }));
  // Every other page address (gallery, albums, stories, awards, about, contact, and unknown ones).
  app.use((req, res, next) => {
    if (req.method !== 'GET' || !req.accepts('html') || path.extname(req.path)) return next();
    publicPage(req, res);
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    // Our own errors (httpError) carry a message meant for the user, also for 502/503 from the map and
    // suggestion services; anything else that fails is logged and shown as a generic message.
    if (status >= 500 && !err.expose) console.error(err);
    const message = err.expose && err.message ? err.message : status >= 500 ? 'Something went wrong on the server.' : 'Bad request';
    if (req.path.startsWith('/api')) res.status(status).json(err.fields && status < 500 ? { error: message, field: err.field, fields: err.fields } : { error: message });
    else res.status(status).type('text').send(message);
  });

  return app;
}
