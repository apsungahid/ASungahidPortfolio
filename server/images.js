// Upload pipeline: magic-byte check, original kept privately, web-sized derivatives without crop,
// upscale or private metadata, each with a small copyright watermark at the bottom left.
// File naming and the size limits come from media.js.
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

// The watermark: the text in white at about 70% opacity over a soft dark shadow, so it reads on
// light and dark photos. Sized from the copy's longest side. Drawn with the system's sans-serif
// font (the server needs fontconfig and one font installed; see HANDOFF.md).
const escMarkup = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
async function watermarkLayers(text, w, h) {
  const px = Math.round(Math.min(34, Math.max(11, Math.max(w, h) * 0.016)));
  const draw = (colour, alpha) => sharp({ text: {
    text: `<span foreground="${colour}" fgalpha="${alpha}">${escMarkup(text)}</span>`,
    font: `sans-serif Medium ${px}`, dpi: 72, rgba: true } }).png().toBuffer({ resolveWithObject: true });
  const [fg, sh] = await Promise.all([draw('#ffffff', '72%'), draw('#000000', '55%')]);
  if (fg.info.width + 2 * px > w || fg.info.height + 2 * px > h) return []; // too small a copy to mark legibly
  const left = Math.round(px * 0.9), top = h - fg.info.height - Math.round(px * 0.8);
  const shadow = await sharp(sh.data).blur(Math.max(1, px / 12)).png().toBuffer();
  const d = Math.max(1, Math.round(px / 14));
  return [{ input: shadow, left: left + d, top: top + d }, { input: fg.data, left, top }];
}

// Writes every derivative of one original: WebP at each width plus the JPEG, all web-sized
// and watermarked when `watermark` is set. Returns the paths written.
export async function writeDerivatives(buf, stem, { mediaDir, width, height, watermark }) {
  const written = [];
  const make = async (w, out, fmt) => {
    let img = sharp(buf, { failOn: 'error' }).rotate().resize({ width: w, withoutEnlargement: true }); // orientation applied; output carries no EXIF/GPS
    if (watermark) {
      const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
      img = sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } }).composite(await watermarkLayers(watermark, info.width, info.height));
    }
    await fmt(img).toFile(out); written.push(out);
  };
  try {
    for (const w of derivativeWidths(width, height)) await make(w, path.join(mediaDir, `${stem}-${w}.webp`), i => i.webp({ quality: 82 }));
    const jw = jpegWidth(width, height);
    await make(jw, path.join(mediaDir, `${stem}-${jw}.jpg`), i => i.flatten({ background: '#ffffff' }).jpeg({ quality: 84, mozjpeg: true }));
    return written;
  } catch (e) { await Promise.all(written.map(f => unlink(f).catch(() => {}))); throw e; }
}

// The GPS position stored in a photo (phones add one). Read only to suggest where the photo was taken:
// it is kept privately in the database and never written into the served copies.
export async function readGps(buf) {
  try {
    const g = await exifr.gps(buf);
    const ok = g && Number.isFinite(g.latitude) && Number.isFinite(g.longitude) && Math.abs(g.latitude) <= 90 && Math.abs(g.longitude) <= 180 && !(g.latitude === 0 && g.longitude === 0);
    return ok ? { lat: +g.latitude.toFixed(6), lng: +g.longitude.toFixed(6) } : null;
  } catch { return null; }
}

// Processes one upload. Returns the row fields; on failure removes anything it wrote.
export async function processImage(buf, { uploadsDir, mediaDir }, { watermark = null } = {}) {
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

    written.push(...await writeDerivatives(buf, stem, { mediaDir, width, height, watermark }));

    const { exif, year } = await readExif(buf);
    return { file, width, height, aspectRatio: +(width / height).toFixed(4), exif, year, gps: await readGps(buf), mime: type.mime };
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
