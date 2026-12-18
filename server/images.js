// Upload pipeline: magic-byte check, original kept privately, derivatives without crop,
// upscale or private metadata. File naming comes from media.js.
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import exifr from 'exifr';
import { derivativeWidths, jpegWidth, stemOf } from './media.js';
import { httpError } from './validate.js';

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_FILES = 40;
export const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/heic'];
const STORED_FILE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|avif|heic)$/;

// Identifies the real type from the first bytes. Returns { mime, ext } or null.
export function detectImageType(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  if (buf.toString('ascii', 4, 8) === 'ftyp') {
    const size = Math.min(buf.readUInt32BE(0), buf.length, 64);
    const brands = [buf.toString('ascii', 8, 12)];
    for (let i = 16; i + 4 <= size; i += 4) brands.push(buf.toString('ascii', i, i + 4));
    if (brands.some(b => b === 'avif' || b === 'avis')) return { mime: 'image/avif', ext: 'avif' };
    if (brands.some(b => ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(b))) return { mime: 'image/heic', ext: 'heic' };
  }
  return null;
}

const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
function shutter(t) {
  if (!(t > 0)) return undefined;
  return t >= 1 ? String(round(t, 1)) : '1/' + Math.round(1 / t);
}

// Picks the fields the gallery shows. GPS is never read.
export async function readExif(buf) {
  let x;
  try {
    x = await exifr.parse(buf, { gps: false, ifd1: false, interop: false, xmp: false, icc: false, iptc: false,
      pick: ['Make', 'Model', 'LensModel', 'FocalLength', 'FNumber', 'ExposureTime', 'ISO', 'DateTimeOriginal'] });
  } catch { x = null; }
  if (!x) return { exif: {}, year: null };
  const make = (x.Make || '').trim(), model = (x.Model || '').trim();
  const camera = model && make && !model.toLowerCase().startsWith(make.toLowerCase().split(' ')[0]) ? `${make} ${model}` : model || make;
  const exif = {
    camera: camera || undefined,
    lens: x.LensModel ? String(x.LensModel).trim() : undefined,
    focal: x.FocalLength ? round(x.FocalLength) : undefined,
    aperture: x.FNumber ? round(x.FNumber) : undefined,
    shutter: shutter(x.ExposureTime),
    iso: Number.isFinite(x.ISO) ? x.ISO : undefined
  };
  for (const k of Object.keys(exif)) if (exif[k] === undefined || exif[k] === '') delete exif[k];
  const d = x.DateTimeOriginal instanceof Date && !isNaN(x.DateTimeOriginal) ? x.DateTimeOriginal.getUTCFullYear() : null;
  return { exif, year: d && d > 1900 && d < 2200 ? d : null };
}

// Processes one upload. Returns the row fields; on failure removes anything it wrote.
export async function processImage(buf, { uploadsDir, mediaDir }) {
  const type = detectImageType(buf);
  if (!type) throw httpError(415, 'Only JPEG, PNG, WebP, AVIF and HEIC photos can be uploaded.');
  await mkdir(uploadsDir, { recursive: true });
  await mkdir(mediaDir, { recursive: true });
  const stem = randomUUID(), file = `${stem}.${type.ext}`, written = [];
  try {
    let meta;
    try { meta = await sharp(buf, { failOn: 'error' }).metadata(); }
    catch { throw httpError(415, type.ext === 'heic' ? 'This HEIC photo cannot be read on the server. Export it as JPEG (on iPhone: Settings, Camera, Formats, Most Compatible) and try again.' : 'This file looks like an image but could not be read. It may be damaged.'); }
    // Size as displayed, after the camera's orientation flag is applied.
    const turned = (meta.orientation || 1) >= 5;
    const width = turned ? meta.height : meta.width, height = turned ? meta.width : meta.height;
    if (!width || !height) throw httpError(415, 'Could not read the size of this image.');

    const orig = path.join(uploadsDir, file);
    await writeFile(orig, buf, { mode: 0o640, flag: 'wx' }); written.push(orig);

    const base = () => sharp(buf, { failOn: 'error' }).rotate(); // apply orientation; output carries no EXIF/GPS
    for (const w of derivativeWidths(width)) {
      const out = path.join(mediaDir, `${stem}-${w}.webp`);
      await base().resize({ width: w, withoutEnlargement: true }).webp({ quality: 82 }).toFile(out); written.push(out);
    }
    const jw = jpegWidth(width), jout = path.join(mediaDir, `${stem}-${jw}.jpg`);
    await base().resize({ width: jw, withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 84, mozjpeg: true }).toFile(jout); written.push(jout);

    const { exif, year } = await readExif(buf);
    return { file, width, height, aspectRatio: +(width / height).toFixed(4), exif, year, mime: type.mime };
  } catch (e) {
    await Promise.all(written.map(f => unlink(f).catch(() => {})));
    if (e.status) throw e;
    throw httpError(415, 'This image could not be processed.');
  }
}

// The one place that deletes a photo's files: the private original and every derivative.
export async function removePhotoFiles(photo, { uploadsDir, mediaDir }) {
  if (!photo || !photo.file || !STORED_FILE_RE.test(photo.file)) return 0;
  const stem = stemOf(photo.file);
  const targets = [path.join(uploadsDir, photo.file)];
  try { for (const f of await readdir(mediaDir)) if (f.startsWith(stem + '-')) targets.push(path.join(mediaDir, f)); } catch { /* no media dir yet */ }
  let n = 0;
  for (const t of targets) { try { await unlink(t); n++; } catch { /* already gone */ } }
  return n;
}
