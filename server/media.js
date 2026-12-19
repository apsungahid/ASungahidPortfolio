// Derivative naming, shared by the API (URLs) and the image pipeline (files). Pure, no I/O.
// A photo stored as "<stem>.<ext>" has derivatives "<base>-<width>.webp" and "<base>-<width>.jpg", where
// <base> is "<stem>", or "<stem>-r<n>" once its copies have been made again (npm run rebuild-media), so
// browsers never keep showing an older copy (media files are cached for a year).
// Visitors only ever get web-sized copies: the longest side of any served file is at most
// MAX_EDGE pixels (JPEG_EDGE for the JPEG used in link previews). The original is never served.
export const WEBP_WIDTHS = [480, 960, 1600];
export const MAX_EDGE = 2048;
export const JPEG_EDGE = 1600;

// Width of a copy whose longest side is at most `edge`, never wider than the original.
export function cappedWidth(width, height, edge) {
  const w = Math.max(1, Math.floor(width)), h = Math.max(1, Math.floor(height || width));
  return Math.max(1, Math.min(w, Math.floor(edge * w / Math.max(w, h))));
}

// Widths to generate for an original of `width` x `height`. Never upscales; the last one
// is the largest copy allowed (long side at most MAX_EDGE).
export function derivativeWidths(width, height) {
  const top = cappedWidth(width, height, MAX_EDGE);
  return [...WEBP_WIDTHS.filter(x => x < top), top];
}
export const jpegWidth = (width, height) => cappedWidth(width, height, JPEG_EDGE);

export const stemOf = file => String(file).replace(/\.[^.]+$/, '');
export const mediaBase = (file, rev = 0) => rev > 0 ? `${stemOf(file)}-r${rev}` : stemOf(file);

// URLs for the API. Returns null for photos without a file (demo placeholders).
export function mediaUrls(file, width, height, rev = 0, base = '/media') {
  if (!file) return null;
  const stem = mediaBase(file, rev);
  const webp = derivativeWidths(width, height).map(w => ({ w, url: `${base}/${stem}-${w}.webp` }));
  return {
    src: `${base}/${stem}-${jpegWidth(width, height)}.jpg`,
    srcset: webp.map(x => `${x.url} ${x.w}w`).join(', '),
    large: webp.at(-1).url,
    widths: webp
  };
}
