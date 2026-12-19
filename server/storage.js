// Storage use (admin only): how much the site's data takes on disk, compared with the hosting plan's
// storage that the owner enters in the admin (the server cannot know the plan), plus the disk's own
// free space as the operating system reports it.
import { readdir, stat, statfs } from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { parse } from './validate.js';

// Total size in bytes of every file under dir (0 when it does not exist).
export async function dirSize(dir) {
  let total = 0;
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return 0; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) total += await dirSize(p);
    else if (e.isFile()) total += await stat(p).then(s => s.size, () => 0);
  }
  return total;
}

export async function measureStorage(config) {
  const [all, originals, copies, db, disk] = await Promise.all([
    dirSize(config.dataDir), dirSize(config.uploadsDir), dirSize(config.mediaDir),
    Promise.all(['', '-wal', '-shm'].map(x => stat(config.dbPath + x).then(s => s.size, () => 0))).then(a => a.reduce((n, x) => n + x, 0)),
    statfs(config.dataDir).then(s => ({ size: s.blocks * s.bsize, free: s.bavail * s.bsize }), () => null)
  ]);
  return { originals, copies, database: db, other: Math.max(0, all - originals - copies - db), total: all, disk };
}

const GB = 1024 ** 3;
const planBody = z.object({ planGb: z.number().positive().max(100000).nullable() }).strict();

export function storageRoutes(db, config) {
  const r = Router();
  const get = db.prepare("SELECT value FROM settings WHERE key = 'storage_plan'").pluck();
  const set = db.prepare("INSERT INTO settings (key, value) VALUES ('storage_plan', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
  const del = db.prepare("DELETE FROM settings WHERE key = 'storage_plan'");
  const planGb = () => { try { return JSON.parse(get.get() ?? 'null')?.planGb ?? null; } catch { return null; } };
  const photoCount = db.prepare("SELECT COUNT(*) FROM photos WHERE file <> ''").pluck();

  r.get('/storage', async (req, res, next) => {
    try {
      const m = await measureStorage(config);
      const plan = planGb();
      res.json({ ...m, photos: photoCount.get(), planGb: plan, planBytes: plan ? Math.round(plan * GB) : null, production: config.isProd });
    } catch (e) { next(e); }
  });
  r.put('/storage', (req, res) => {
    const { planGb: v } = parse(planBody, req.body ?? {});
    if (v == null) del.run(); else set.run(JSON.stringify({ planGb: v }));
    res.json({ planGb: v });
  });
  return r;
}
