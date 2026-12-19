// CLI: npm run rebuild-media. Makes every photo's served copies again from its private original:
// web-sized, with the current watermark ("© <site name>"). Run it after changing the site name
// or the size limits. Old copies of each photo are removed once its new ones are written.
// Also records the GPS position stored in each original (as a private location suggestion) where none is recorded.
import { readFile, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeDerivatives, readGps } from './images.js';
import { stemOf, mediaBase } from './media.js';
import { watermarkText } from './brand.js';

export async function rebuildMedia(db, { uploadsDir, mediaDir }, { log = () => {} } = {}) {
  const rows = db.prepare("SELECT id, file, width, height, media_rev, gps_lat FROM photos WHERE file <> '' ORDER BY id").all();
  const watermark = watermarkText(db);
  let done = 0; const failed = [];
  const existing = await readdir(mediaDir).catch(() => []);
  for (const [i, p] of rows.entries()) {
    log(`(${i + 1}/${rows.length}) ${p.file}`);
    try {
      const stem = stemOf(p.file), rev = (p.media_rev || 0) + 1, buf = await readFile(path.join(uploadsDir, p.file));
      const fresh = (await writeDerivatives(buf, mediaBase(p.file, rev), { mediaDir, width: p.width, height: p.height, watermark })).map(f => path.basename(f));
      db.prepare('UPDATE photos SET media_rev = ? WHERE id = ?').run(rev, p.id);
      const gps = p.gps_lat == null ? await readGps(buf) : null;
      if (gps) db.prepare('UPDATE photos SET gps_lat = ?, gps_lng = ? WHERE id = ?').run(gps.lat, gps.lng, p.id);
      for (const f of existing) if (f.startsWith(stem + '-') && !fresh.includes(f)) await unlink(path.join(mediaDir, f)).catch(() => {});
      done++;
    } catch (e) { failed.push(`${p.file}: ${e.message}`); }
  }
  return { done, failed, watermark };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const { loadConfig, loadEnvFile } = await import('./config.js');
  const { openDb, migrate } = await import('./db.js');
  loadEnvFile();
  const config = loadConfig();
  const db = openDb(config.dbPath);
  migrate(db);
  try {
    const r = await rebuildMedia(db, { uploadsDir: config.uploadsDir, mediaDir: config.mediaDir }, { log: m => console.log(m) });
    console.log(`Rebuilt ${r.done} photo(s) with the watermark "${r.watermark}".`);
    if (r.failed.length) { console.error(`Could not rebuild ${r.failed.length}:\n` + r.failed.join('\n')); process.exitCode = 1; }
  } finally { db.close(); }
}
