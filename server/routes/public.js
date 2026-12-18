// Public read API and (later) the inquiry form. No auth.
import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { query, slug } from '../validate.js';
import * as S from '../serialize.js';
import { photoQueries } from '../photos.js';
import { parse, httpError } from '../validate.js';
import { validateInquiry, BUDGETS } from '../../public/js/inquiry-rules.js';
import { SAMPLE } from '../../public/js/seed.js';

const photosQuery = z.object({
  category: slug.optional(),
  series: slug.optional(),
  tag: z.string().trim().min(1).max(40).optional()
}).strict();

// Shape and length caps here; the business rules (dates, keys, consent) are the shared validateInquiry.
const str = max => z.string().max(max).default('');
const line = max => str(max).refine(v => !/[\u0000-\u001f\u007f]/.test(v), 'must be on one line'); // no CR/LF or control characters
const inquiryBody = z.object({
  name: line(200), email: line(200), phone: line(40), type: str(40), date: str(10), altDate: str(10), location: line(200),
  hours: z.union([z.number(), z.string().max(4)]), images: z.union([z.number(), z.string().max(4)]),
  usage: str(40), travel: str(40), budget: z.enum(BUDGETS.map(b => b[0])).default(''), message: str(2000),
  consent: z.literal(true, { error: 'Please confirm you are happy to be contacted about this enquiry.' }),
  website: z.string().max(500).optional() // honeypot: real people never fill it
}).strict();

const isoDay = d => d.toISOString().slice(0, 10);

export function publicRoutes(db, { mailer } = {}) {
  const r = Router();
  const q = {
    site: db.prepare('SELECT * FROM site WHERE id = 1'),
    categories: db.prepare(`
      SELECT c.id, c.name, c.slug, c.sort_order, COUNT(pc.photo_id) AS count,
        (SELECT p.id FROM photo_categories x JOIN photos p ON p.id = x.photo_id
          WHERE x.category_id = c.id ORDER BY p.lock_crop, p.sort_order, p.id LIMIT 1) AS lead_photo_id
      FROM categories c JOIN photo_categories pc ON pc.category_id = c.id
      GROUP BY c.id ORDER BY c.sort_order, c.name`),
    series: db.prepare('SELECT * FROM series ORDER BY sort_order, id'),
    gear: db.prepare('SELECT * FROM gear_items ORDER BY id')
  };

  r.use((req, res, next) => { res.set('Cache-Control', 'no-cache'); next(); });

  // null until the photographer has saved studio details (or run the seed).
  r.get('/site', (req, res) => res.json(S.site(q.site.get()) ?? null));

  r.get('/categories', (req, res) => res.json(q.categories.all().map(S.category)));

  const photos = photoQueries(db);
  r.get('/photos', query(photosQuery), (req, res) => res.json(photos.find(req.valid.query)));

  r.get('/series', (req, res) => res.json(q.series.all().map(S.series)));

  r.get('/gear', (req, res) => res.json(q.gear.all().map(S.gear)));

  // ---- booking form ----
  const inquiryLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false,
    skipFailedRequests: true, // a visitor fixing a rejected field is not penalised; accepted (and honeypot) posts count
    handler: (req, res) => res.status(429).json({ error: 'Too many enquiries from this connection. Please try again in an hour, or email directly.' })
  });
  const insertInquiry = db.prepare(`INSERT INTO inquiries (reference, name, email, phone, shoot_type, event_date, alt_date, location,
      hours, images, usage, travel, budget, message, consent_at)
    VALUES (@reference, @name, @email, @phone, @shoot_type, @event_date, @alt_date, @location, @hours, @images, @usage, @travel, @budget, @message, datetime('now'))`);
  const newReference = () => 'Q-' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + randomBytes(3).toString('hex').toUpperCase();

  r.post('/inquiries', inquiryLimiter, (req, res) => {
    const v = parse(inquiryBody, req.body ?? {});
    if (v.website && v.website.trim()) return res.status(201).json({ ok: true, reference: newReference() }); // honeypot: pretend, store nothing
    // Validate against the same rate card the visitor saw (sample until the owner saves one).
    const row = q.site.get(), site = S.site(row);
    const rules = site && site.rates.length && site.usage.length && site.travel.length ? site : SAMPLE.site;
    const yesterday = isoDay(new Date(Date.now() - 864e5)); // tolerate visitors in time zones ahead of the server
    const errors = validateInquiry(v, rules, yesterday);
    const first = Object.keys(errors)[0];
    if (first) { const e = httpError(400, errors[first]); e.field = first; e.fields = errors; throw e; }
    const t = s => String(s ?? '').trim();
    const rec = {
      reference: newReference(), name: t(v.name), email: t(v.email).toLowerCase(), phone: t(v.phone) || null, shoot_type: v.type,
      event_date: v.date, alt_date: t(v.altDate) || null, location: t(v.location), hours: Number(v.hours), images: Number(v.images),
      usage: v.usage, travel: v.travel, budget: v.budget || null, message: t(v.message)
    };
    insertInquiry.run(rec);
    if (mailer && mailer.enabled) mailer.notifyInquiry(rec, rules).catch(e => console.error('Inquiry notification failed:', e.message));
    res.status(201).json({ ok: true, reference: rec.reference });
  });

  return r;
}
