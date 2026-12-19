// The Markdown format for photo contests: read (imports, content/contests.md) and write (the research
// prompt and its template). Pure: no I/O. One contest per heading ("## ", "### "... any level), then
// "- Field: value" lines. Headings with no field lines under them (a title, "## International") are skipped:
//
//   ## Contest title
//   - Organiser: Example Photo Society
//   - Link: https://example.org/contest
//   - Scope: International            (Local or International)
//   - Opens: 2027-01-05               (YYYY-MM-DD, optional)
//   - Deadline: 2027-02-28            (YYYY-MM-DD)
//   - Entry fee: Free                 (or e.g. "USD 15 per image")
//   - Categories: Wildlife, Landscape
//   - Prizes: USD 5,000 and a trip
//   - Eligibility: Open worldwide, amateurs and professionals
//   - Details: Anything else worth knowing
//
// Field names are matched loosely (case, bold, "Organizer"/"Organiser", "URL"/"Link"...).
import { slugify } from './slug.js';

export const FIELDS = [
  ['organiser', 'Organiser'], ['url', 'Link'], ['scope', 'Scope'], ['opens', 'Opens'], ['deadline', 'Deadline'],
  ['fee', 'Entry fee'], ['categories', 'Categories'], ['prizes', 'Prizes'], ['eligibility', 'Eligibility'], ['details', 'Details']
];
const ALIASES = {
  organiser: ['organiser', 'organizer', 'organisation', 'organization', 'host', 'by'],
  url: ['link', 'url', 'website', 'site', 'web'],
  scope: ['scope', 'type', 'level'],
  opens: ['opens', 'open', 'start', 'opening date', 'opens on'],
  deadline: ['deadline', 'closes', 'closing date', 'due', 'entry deadline', 'closing'],
  fee: ['entry fee', 'fee', 'fees', 'cost', 'price'],
  categories: ['categories', 'category', 'themes', 'theme', 'genres', 'genre'],
  prizes: ['prizes', 'prize', 'awards', 'reward'],
  eligibility: ['eligibility', 'eligible', 'who can enter', 'open to'],
  details: ['details', 'notes', 'note', 'description', 'about', 'info']
};
const FIELD_OF = new Map(Object.entries(ALIASES).flatMap(([k, names]) => names.map(n => [n, k])));
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const LIMITS = { title: 200, organiser: 200, url: 500, fee: 120, categories: 300, prizes: 400, eligibility: 400, details: 1000 };

const clean = s => String(s ?? '').replace(/\*\*|__|`/g, '').replace(/\s+/g, ' ').trim();
const pad = n => String(n).padStart(2, '0');
const validDate = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };

// "2027-02-28", "28 February 2027", "February 28, 2027", "2027/2/28" -> "2027-02-28" (or null).
export function toIsoDate(text) {
  const s = clean(text).toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1');
  let m = s.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m && validDate(+m[1], +m[2], +m[3])) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = s.match(/(\d{1,2})\s+([a-z]{3,})\.?,?\s+(\d{4})/);
  if (m && MONTHS.indexOf(m[2].slice(0, 3)) >= 0 && validDate(+m[3], MONTHS.indexOf(m[2].slice(0, 3)) + 1, +m[1])) return `${m[3]}-${pad(MONTHS.indexOf(m[2].slice(0, 3)) + 1)}-${pad(m[1])}`;
  m = s.match(/([a-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (m && MONTHS.indexOf(m[1].slice(0, 3)) >= 0 && validDate(+m[3], MONTHS.indexOf(m[1].slice(0, 3)) + 1, +m[2])) return `${m[3]}-${pad(MONTHS.indexOf(m[1].slice(0, 3)) + 1)}-${pad(m[2])}`;
  return null;
}

const isFree = fee => { const f = clean(fee).toLowerCase(); if (!f) return null; return /^(free|none|no fee|no entry fee|0|php 0|usd 0|\$0)\b/.test(f) ? 1 : (/\d/.test(f) ? 0 : null); };
const toScope = v => { const s = clean(v).toLowerCase(); return s.startsWith('int') || s.includes('global') || s.includes('worldwide') ? 'international' : s.startsWith('loc') || s.includes('national') || s.includes('philippine') ? 'local' : null; };
const toUrl = v => { const m = clean(v).match(/https?:\/\/[^\s)>\]]+/); return m ? m[0].replace(/[.,;]+$/, '').slice(0, LIMITS.url) : null; };

// Normalises one contest (from Markdown or the AI) to the stored shape. Returns { item } or { problem }.
export function normaliseContest(raw) {
  const title = clean(raw.title).replace(/^#+\s*/, '').replace(/^\d+[.)]\s+/, '').slice(0, LIMITS.title);
  if (!title) return { problem: 'a contest without a title' };
  const item = { ref: slugify(raw.ref || title), title };
  for (const [k] of FIELDS) {
    const v = raw[k];
    if (k === 'url') item.url = toUrl(v);
    else if (k === 'scope') item.scope = toScope(v);
    else if (k === 'opens' || k === 'deadline') item[k] = v ? toIsoDate(v) : null;
    else item[k] = clean(v).slice(0, LIMITS[k]) || null;
  }
  item.free = isFree(item.fee);
  if (raw.deadline && !item.deadline) return { problem: `"${title}": the deadline "${clean(raw.deadline)}" is not a date (use YYYY-MM-DD)` };
  return { item };
}

// Markdown -> { items, problems }. Text before the first heading is ignored, and so is any heading
// without field lines (a document title, a group heading such as "## International").
export function parseContestsMarkdown(md) {
  const items = [], problems = [], seen = new Set();
  const sections = String(md ?? '').replace(/\r\n?/g, '\n').split(/^#{1,6}[ \t]+/m).slice(1);
  for (const sec of sections) {
    const [head, ...lines] = sec.split('\n');
    const raw = { title: head };
    let fields = 0;
    for (const line of lines) {
      // Lines indented 4+ spaces (or a tab) are a code block in Markdown, such as an example: not read.
      const m = line.match(/^ {0,3}(?:[-*+]|\d+[.)])?\s*\**([^:*]+?)\**\s*:\**\s*(.*)$/);
      if (!m) continue;
      const k = FIELD_OF.get(clean(m[1]).toLowerCase());
      if (k) fields++;
      if (k && !raw[k]) raw[k] = m[2];
    }
    if (!fields) continue;
    const r = normaliseContest(raw);
    if (r.problem) { problems.push(r.problem); continue; }
    if (seen.has(r.item.ref)) { problems.push(`"${r.item.title}" appears twice; the first one is used`); continue; }
    seen.add(r.item.ref); items.push(r.item);
  }
  if (!items.length && !problems.length && String(md ?? '').trim()) problems.push('No contests found: each contest needs a heading (## or ###) followed by lines such as "- Deadline: 2027-02-28".');
  return { items, problems };
}

// One contest as Markdown, in the import format.
export function contestToMarkdown(c) {
  const val = { ...c, scope: c.scope ? c.scope[0].toUpperCase() + c.scope.slice(1) : '' };
  return [`## ${c.title}`, ...FIELDS.map(([k, label]) => `- ${label}: ${val[k] ?? ''}`)].join('\n');
}

export function contestsToMarkdown(list, heading = 'Photo contests') {
  return `# ${heading}\n\n` + list.map(contestToMarkdown).join('\n\n') + '\n';
}

// The research prompt: paste it into Claude, ChatGPT or another AI with web search, then upload its
// answer with "Import Markdown". prefs: { residence, freeOnly, genres[] }; known: contests already listed.
export function researchPrompt({ prefs, known = [], today }) {
  const rules = [
    `- The photographer lives in ${prefs.residence || 'the Philippines'}: include local contests there and international contests that accept entries from ${prefs.residence || 'the Philippines'}.`,
    prefs.freeOnly ? '- Only contests that are free to enter (no entry fee at all).' : '- Contests with or without an entry fee (write the fee).',
    `- The entry deadline must be after ${today}. Skip contests that have closed.`,
    prefs.genres?.length ? `- Prefer contests for: ${prefs.genres.join(', ')}. General (open-theme) contests are welcome too.` : '- Any photography genre.',
    '- Only real contests you found on the organiser\'s own website, with a working link. Do not guess dates or fees: if unsure, say so in Details.',
    '- Give each contest\'s official name as the heading.'
  ];
  const skip = known.length ? '\n\nAlready on my list (skip these unless something changed):\n' + known.map(c => `- ${c.title}${c.deadline ? ` (deadline ${c.deadline})` : ''}`).join('\n') : '';
  return `# Find photo contests I can enter

Search the web for photography contests that are open now or opening soon, and answer ONLY with Markdown in the exact format below, one "## " section per contest, so I can import it into my website.

Rules:
${rules.join('\n')}${skip}

Format (copy it exactly; dates as YYYY-MM-DD; Scope is Local or International):

${contestToMarkdown({ title: 'Official contest name', organiser: 'Who runs it', url: 'https://link-to-the-official-contest-page', scope: 'international', opens: 'YYYY-MM-DD (optional)', deadline: 'YYYY-MM-DD', fee: 'Free', categories: 'e.g. Wildlife, Landscape', prizes: 'Main prizes', eligibility: 'Who can enter', details: 'Anything else worth knowing' })}
`;
}
