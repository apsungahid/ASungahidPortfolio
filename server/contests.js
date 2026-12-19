// Photo contests (admin only): the list, settings (who can enter), imports and the AI search.
// Imports (AI, Markdown upload, content/contests.md) add new contests and update the descriptive
// fields of known ones (matched by ref, else by link); they never change status, result or notes.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { Router } from 'express';
import { z } from 'zod';
import { parse, httpError } from './validate.js';
import { withFallback, openaiText } from './llm.js';
import { normaliseContest, parseContestsMarkdown, researchPrompt, FIELDS } from './contests-md.js';

const STATUSES = ['watching', 'entered', 'results', 'skipped'];
const DEFAULT_PREFS = { residence: 'the Philippines', freeOnly: true, genres: [] };

const blankToNull = v => (typeof v === 'string' && v.trim() === '' ? null : v);
const text = max => z.preprocess(blankToNull, z.string().trim().max(max).nullable());
const isoDate = z.preprocess(blankToNull, z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a date (YYYY-MM-DD)').nullable());
const webUrl = z.preprocess(blankToNull, z.url().max(500).refine(u => /^https?:\/\//.test(u), 'must start with https://').nullable());
const fields = {
  title: z.string().trim().min(1, 'is required').max(200), organiser: text(200), url: webUrl, scope: z.preprocess(blankToNull, z.enum(['local', 'international']).nullable()),
  opens: isoDate, deadline: isoDate, fee: text(120), categories: text(300), prizes: text(400), eligibility: text(400), details: text(1000),
  status: z.enum(STATUSES), result: text(400), notes: text(2000)
};
const create = z.object(fields).partial().required({ title: true }).strict();
const patch = z.object(fields).partial().strict();
const prefsSchema = z.object({ residence: z.string().trim().min(2).max(80), freeOnly: z.boolean(), genres: z.array(z.string().trim().min(1).max(40)).max(20) }).strict();
// Items for import come from our own preview (Markdown or AI), but are checked again here.
const importItem = z.object({ ref: z.string().max(80).optional(), title: z.string().max(200) }).catchall(z.any());
const importBody = z.object({ items: z.array(importItem).min(1).max(200), source: z.enum(['ai', 'markdown']) }).strict();

const todayIso = () => new Date().toISOString().slice(0, 10);
const out = row => ({
  id: row.id, ref: row.ref, title: row.title, organiser: row.organiser, url: row.url, scope: row.scope, opens: row.opens, deadline: row.deadline,
  fee: row.fee, free: row.free == null ? null : !!row.free, categories: row.categories, prizes: row.prizes, eligibility: row.eligibility, details: row.details,
  status: row.status, result: row.result, notes: row.notes, source: row.source, createdAt: row.created_at, updatedAt: row.updated_at
});

export function contestStore(db) {
  const q = {
    all: db.prepare('SELECT * FROM contests ORDER BY deadline IS NULL, deadline, title'),
    byId: db.prepare('SELECT * FROM contests WHERE id = ?'),
    byRef: db.prepare('SELECT * FROM contests WHERE ref = ?'),
    byUrl: db.prepare('SELECT * FROM contests WHERE url = ? AND url IS NOT NULL'),
    getSetting: db.prepare('SELECT value FROM settings WHERE key = ?').pluck(),
    setSetting: db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
  };
  const descriptive = ['title', 'organiser', 'url', 'scope', 'opens', 'deadline', 'fee', 'free', 'categories', 'prizes', 'eligibility', 'details'];
  const freeOf = fee => normaliseContest({ title: 'x', fee }).item.free;

  const prefs = () => { try { return { ...DEFAULT_PREFS, ...JSON.parse(q.getSetting.get('contest_prefs') || '{}') }; } catch { return { ...DEFAULT_PREFS }; } };
  const find = item => q.byRef.get(item.ref) || (item.url && q.byUrl.get(item.url)) || null;

  // Adds or updates contests (normalised items). Returns { added, updated, unchanged }.
  const upsert = db.transaction((items, source) => {
    const r = { added: 0, updated: 0, unchanged: 0 };
    for (const it of items) {
      const cur = find(it);
      if (!cur) {
        let ref = it.ref, n = 2; while (q.byRef.get(ref)) ref = `${it.ref}-${n++}`;
        db.prepare(`INSERT INTO contests (ref, ${descriptive.join(', ')}, source) VALUES (@ref, ${descriptive.map(k => '@' + k).join(', ')}, @source)`)
          .run({ ...Object.fromEntries(descriptive.map(k => [k, it[k] ?? null])), ref, source });
        r.added++;
        continue;
      }
      // Only fields the import actually gives replace what is stored.
      const set = descriptive.filter(k => it[k] != null && it[k] !== cur[k]);
      if (!set.length) { r.unchanged++; continue; }
      db.prepare(`UPDATE contests SET ${set.map(k => `${k} = @${k}`).join(', ')}, updated_at = datetime('now') WHERE id = @id`)
        .run({ ...Object.fromEntries(set.map(k => [k, it[k]])), id: cur.id });
      r.updated++;
    }
    return r;
  });

  return { q, prefs, find, upsert, freeOf, list: () => q.all.all().map(out), setPrefs: p => q.setSetting.run('contest_prefs', JSON.stringify(p)) };
}

// content/contests.md: applied when the server starts, only if the file changed since last time.
export function applyContestsFile(db, file, log = () => {}) {
  if (!existsSync(file)) return null;
  const md = readFileSync(file, 'utf8');
  const hash = createHash('sha256').update(md).digest('hex');
  const store = contestStore(db);
  if (store.q.getSetting.get('contests_file_hash') === hash) return null;
  const { items, problems } = parseContestsMarkdown(md);
  const r = store.upsert(items, 'file');
  store.q.setSetting.run('contests_file_hash', hash);
  log(`contests.md: ${r.added} added, ${r.updated} updated, ${r.unchanged} unchanged${problems.length ? `; skipped: ${problems.join('; ')}` : ''}`);
  return { ...r, problems };
}

// ---- AI search (Gemini with Google Search). Returns normalised candidates; nothing is saved. ----
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models';
function firstJsonArray(t) {
  const s = String(t || '').replace(/```(?:json)?/g, '');
  const a = s.indexOf('['), b = s.lastIndexOf(']');
  if (a < 0 || b <= a) return null;
  try { const v = JSON.parse(s.slice(a, b + 1)); return Array.isArray(v) ? v : null; } catch { return null; }
}
async function linkWorks(url) {
  if (!url) return false;
  try {
    const res = await fetch(url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; portfolio-contest-check)' } });
    res.body?.cancel?.();
    return res.status < 400 || res.status === 403; // some sites refuse automated checks but exist
  } catch { return false; }
}

// Returns { items, provider }: normalised candidates from the first service that answers.
export async function findContests(config, { prefs, known, today = todayIso() }) {
  const prompt = researchPrompt({ prefs, known, today }).split('Format (copy it exactly')[0] +
    `Answer ONLY with a JSON array (no other text), at most 15 items, each an object with these string fields: title, ${FIELDS.map(([k]) => k).join(', ')}. ` +
    'scope is "Local" or "International"; opens and deadline are YYYY-MM-DD; url is the official contest page.';
  const { result: arr, provider } = await withFallback(config, {
    gemini: g => geminiSearch(g, prompt),
    openai: async o => {
      const list = firstJsonArray(await openaiText(o, { model: o.searchModel, tools: [{ type: 'web_search' }], input: prompt }, { timeout: 120000 }));
      if (!list) throw httpError(502, 'The search came back in an unexpected form. Try again.');
      return list;
    }
  }, 'The contest search is not set up yet: add GEMINI_API_KEY or OPENAI_API_KEY to .env and restart.').catch(e => {
    // Every service failed: point to the way that always works.
    if (e.expose && !/not set up/.test(e.message)) e.message += '\n\nMeanwhile: download "Research prompt (.md)", paste it into Claude or ChatGPT, then use "Import Markdown".';
    throw e;
  });
  const items = [];
  for (const raw of arr.slice(0, 15)) {
    if (!raw || typeof raw !== 'object') continue;
    const r = normaliseContest(Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, v == null ? '' : String(v)])));
    if (r.item && (!r.item.deadline || r.item.deadline >= today)) items.push(r.item);
  }
  const checks = await Promise.all(items.map(it => linkWorks(it.url)));
  return { items: items.map((it, i) => ({ ...it, linkOk: checks[i] })), provider };
}

async function geminiSearch(g, prompt) {
  let res;
  const send = () => fetch(`${GEMINI}/${g.searchModel}:generateContent`, {
    method: 'POST', signal: AbortSignal.timeout(60000),
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': g.key },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], tools: [{ google_search: {} }] })
  });
  try {
    res = await send();
    if (res.status === 500 || res.status === 503) { await new Promise(r => setTimeout(r, 1500)); res = await send(); }
  } catch { throw httpError(502, 'The contest search could not reach Google. Try again in a moment.'); }
  if (res.status === 500 || res.status === 503) throw httpError(503, 'Google\'s free service is busy right now. Try again in a minute.');
  // On Google's free plan, web search is "not available" for current models and answers 429.
  if (res.status === 429) throw httpError(429, 'Google\'s free plan has no web search (turn on billing for the key in Google AI Studio to use it).');
  if (res.status === 404) throw httpError(502, `The model "${g.searchModel}" is not available. Set GEMINI_SEARCH_MODEL in .env to a current Gemini model.`);
  if (!res.ok) { const m = (await res.json().catch(() => null))?.error?.message || ''; throw httpError(502, `The contest search failed${m ? ': ' + m.slice(0, 200) : '.'}`); }
  const data = await res.json().catch(() => null);
  const arr = firstJsonArray(data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '');
  if (!arr) throw httpError(502, 'The search came back in an unexpected form. Try again.');
  return arr;
}

export function contestRoutes(db, config) {
  const r = Router();
  const store = contestStore(db);
  const id = z.coerce.number().int().positive();
  const must = cid => { const row = store.q.byId.get(cid); if (!row) throw httpError(404, 'Contest not found.'); return row; };
  const known = () => store.list().filter(c => !c.deadline || c.deadline >= todayIso());
  // Marks which preview items are new and which match a contest already listed.
  const preview = items => items.map(it => { const cur = store.find(it); return { ...it, existingId: cur ? cur.id : null }; });

  r.get('/contests', (req, res) => res.json(store.list()));
  r.get('/contest-settings', (req, res) => res.json(store.prefs()));
  r.put('/contest-settings', (req, res) => { const p = parse(prefsSchema, req.body ?? {}); store.setPrefs(p); res.json(p); });

  r.post('/contests', (req, res) => {
    const v = parse(create, req.body ?? {});
    const it = normaliseContest({ title: v.title }).item;
    if (store.find({ ref: it.ref, url: v.url })) throw httpError(409, 'A contest with this name or link is already on the list.');
    const cols = { ...Object.fromEntries(Object.keys(fields).map(k => [k, v[k] ?? null])), status: v.status || 'watching', free: store.freeOf(v.fee), ref: it.ref };
    const cid = db.prepare(`INSERT INTO contests (${Object.keys(cols).join(', ')}) VALUES (${Object.keys(cols).map(k => '@' + k).join(', ')})`).run(cols).lastInsertRowid;
    res.status(201).json(out(store.q.byId.get(cid)));
  });

  r.patch('/contests/:cid', (req, res) => {
    const cid = parse(id, req.params.cid); must(cid);
    const v = parse(patch, req.body ?? {});
    const set = Object.keys(v);
    if ('fee' in v) { set.push('free'); v.free = store.freeOf(v.fee); }
    if (set.length) db.prepare(`UPDATE contests SET ${set.map(k => `${k} = @${k}`).join(', ')}, updated_at = datetime('now') WHERE id = @id`).run({ ...v, id: cid });
    res.json(out(store.q.byId.get(cid)));
  });

  r.delete('/contests/:cid', (req, res) => {
    const cid = parse(id, req.params.cid); must(cid);
    db.prepare('DELETE FROM contests WHERE id = ?').run(cid);
    res.status(204).end();
  });

  // Markdown -> preview (nothing saved).
  r.post('/contests/parse-markdown', (req, res) => {
    const { markdown } = parse(z.object({ markdown: z.string().max(500000) }).strict(), req.body ?? {});
    const { items, problems } = parseContestsMarkdown(markdown);
    res.json({ items: preview(items), problems });
  });

  // Saves previewed items (from Markdown or the AI search).
  r.post('/contests/import', (req, res) => {
    const { items, source } = parse(importBody, req.body ?? {});
    const clean = items.map(x => normaliseContest(x)).filter(x => x.item).map(x => x.item);
    if (!clean.length) throw httpError(400, 'None of these contests could be read.');
    res.json(store.upsert(clean, source));
  });

  // AI search: candidates for the owner to tick (nothing saved).
  r.post('/contests/find', async (req, res, next) => {
    try { const r = await findContests(config, { prefs: store.prefs(), known: known() }); res.json({ items: preview(r.items), provider: r.provider }); }
    catch (e) { next(e); }
  });

  // The research prompt as a Markdown file, for Claude, ChatGPT or any AI with web search.
  r.get('/contests/prompt.md', (req, res) => {
    const md = researchPrompt({ prefs: store.prefs(), known: known(), today: todayIso() });
    res.set({ 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': 'attachment; filename="find-photo-contests.md"' }).send(md);
  });

  return r;
}
