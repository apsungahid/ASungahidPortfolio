// Server-side page heads. The public pages share index.html and are drawn by the browser script, but
// link previews (Facebook, Messenger, Viber...) and search engines read only the HTML. So each page
// address gets its own <title>, description, canonical link and Open Graph / Twitter card tags here,
// plus the right status (404 for an album, story or page that does not exist). Also sitemap.xml and robots.txt.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { photoQueries } from './photos.js';
import { contentQueries } from './content.js';
import { SLUG_RE } from './slug.js';
import { DEFAULT_SITE_NAME as DEFAULT_NAME } from './brand.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clip = (s, n = 200) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t; };

export function pageMeta(db, config) {
  const photos = photoQueries(db);
  const { q: content, storyOut } = contentQueries(db);
  const q = {
    site: db.prepare('SELECT name, tagline FROM site WHERE id = 1'),
    page: db.prepare('SELECT * FROM pages WHERE slug = ?'),
    anyAwards: db.prepare('SELECT EXISTS (SELECT 1 FROM awards)').pluck(),
    anyLocated: db.prepare('SELECT EXISTS (SELECT 1 FROM photos WHERE lat IS NOT NULL)').pluck(),
    pages: db.prepare('SELECT slug, updated_at FROM pages'),
    stories: db.prepare('SELECT slug, updated_at FROM stories WHERE published = 1')
  };
  const firstPhoto = () => photos.find({ featured: true })[0] ?? photos.find({})[0] ?? null;
  let template = null;
  const readTemplate = () => (config.isProd && template) || (template = readFileSync(path.join(config.publicDir, 'index.html'), 'utf8'));

  // /gallery/categories and /gallery/categories/<category>
  function describeCategories(slug, { base, notFound, name }) {
    const list = photos.categories();
    if (!slug) return list.length ? { ...base, title: `Gallery by category · ${name}`, description: `${list.map(c => c.name).join(', ')}. Photographs by ${name}.`, image: list[0].cover } : notFound;
    const c = list.find(x => x.slug === slug);
    return c ? { ...base, title: `${c.name} photographs · ${name}`, description: `${c.count} ${c.name} photograph${c.count === 1 ? '' : 's'} by ${name}.`, image: c.cover } : notFound;
  }

  // { status, title, description, image } for a public page address.
  function describe(pathname) {
    const site = q.site.get() || {};
    const name = site.name || DEFAULT_NAME;
    const base = { status: 200, name, description: site.tagline || `Photography by ${name}.`, image: null };
    const notFound = { ...base, status: 404, title: `Page not found · ${name}`, description: 'That page does not exist, or it has moved.' };
    const parts = pathname.replace(/\/+$/, '').split('/').filter(Boolean);
    if (parts[0] === 'gallery' && parts[1] === 'categories' && parts.length <= 3) return describeCategories(parts[2], { base, notFound, name });
    const [a, b, extra] = parts;
    if (extra || (b && !SLUG_RE.test(b))) return notFound;
    if (!a) return { ...base, title: name, image: firstPhoto() };
    if (a === 'gallery' && !b) {
      const albums = photos.albums();
      return { ...base, title: `Gallery · ${name}`, description: albums.length ? `${albums.map(x => x.title).join(', ')}. Photo albums by ${name}.` : base.description, image: albums[0]?.cover ?? firstPhoto() };
    }
    if (a === 'gallery') {
      const al = photos.albums({ slug: b })[0];
      return al ? { ...base, title: `${al.title} · ${name}`, description: al.blurb || `${al.count} photographs by ${name}.`, image: al.cover } : notFound;
    }
    if (a === 'stories' && !b) {
      const list = content.stories.all({ all: 0 }).map(s => storyOut(s, { full: false }));
      return { ...base, title: `Stories · ${name}`, description: `Stories behind the photographs, by ${name}.`, image: list[0]?.cover ?? firstPhoto() };
    }
    if (a === 'stories') {
      const row = content.storyBySlug.get(b);
      if (!row || !row.published) return notFound;
      const s = storyOut(row, { full: false });
      return { ...base, title: `${s.title} · ${name}`, description: s.intro || `A story by ${name}.`, image: s.cover, type: 'article' };
    }
    if (a === 'awards' && !b) return { ...base, title: `Awards & features · ${name}`, description: `Awards, exhibitions, publications and features of ${name}.`, image: firstPhoto() };
    if (a === 'map' && !b) {
      if (!config.maptiler || !q.anyLocated.get()) return notFound;
      return { ...base, title: `Map · ${name}`, description: `Where the photographs of ${name} were taken.`, image: firstPhoto() };
    }
    if ((a === 'about' || a === 'contact') && !b) {
      const row = q.page.get(a);
      if (!row) return notFound;
      return { ...base, title: `${row.title} · ${name}`, description: row.intro || base.description, image: (row.photo_id && photos.one(row.photo_id)) || firstPhoto() };
    }
    return notFound;
  }

  function render(pathname) {
    const m = describe(pathname);
    const url = config.publicUrl + (pathname.replace(/\/+$/, '') || '/');
    const desc = clip(m.description);
    const img = m.image?.media ? config.publicUrl + m.image.media.src : null; // the 1600px JPEG: every preview service reads it
    const tags = [
      `<title>${esc(m.title)}</title>`,
      `<meta name="description" content="${esc(desc)}">`,
      m.status === 200 ? `<link rel="canonical" href="${esc(url)}">` : '<meta name="robots" content="noindex">',
      `<meta property="og:site_name" content="${esc(m.name)}">`,
      `<meta property="og:type" content="${m.type || 'website'}">`,
      `<meta property="og:title" content="${esc(m.title)}">`,
      `<meta property="og:description" content="${esc(desc)}">`,
      `<meta property="og:url" content="${esc(url)}">`,
      img ? `<meta property="og:image" content="${esc(img)}">` : null,
      img ? `<meta property="og:image:alt" content="${esc(m.image.alt || m.image.title)}">` : null,
      `<meta name="twitter:card" content="${img ? 'summary_large_image' : 'summary'}">`
    ].filter(Boolean).join('\n');
    const html = readTemplate().replace(/<title>[\s\S]*?<\/title>\s*<meta name="description"[^>]*>/, tags);
    return { status: m.status, html };
  }

  function sitemap() {
    const urls = [['/'], ['/gallery'], ...photos.albums().map(al => ['/gallery/' + al.slug])];
    const cats = photos.categories();
    if (cats.length) urls.push(['/gallery/categories'], ...cats.map(c => ['/gallery/categories/' + c.slug]));
    const stories = q.stories.all();
    if (stories.length) urls.push(['/stories'], ...stories.map(s => ['/stories/' + s.slug, s.updated_at]));
    if (q.anyAwards.get()) urls.push(['/awards']);
    if (config.maptiler && q.anyLocated.get()) urls.push(['/map']);
    for (const p of q.pages.all()) urls.push(['/' + p.slug, p.updated_at]);
    const day = t => (t ? `<lastmod>${String(t).slice(0, 10)}</lastmod>` : '');
    return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      urls.map(([u, t]) => `  <url><loc>${esc(config.publicUrl + u)}</loc>${day(t)}</url>`).join('\n') + '\n</urlset>\n';
  }

  const robots = () => `User-agent: *\nDisallow: /admin\nDisallow: /api/\n\nSitemap: ${config.publicUrl}/sitemap.xml\n`;
  return { describe, render, sitemap, robots };
}
