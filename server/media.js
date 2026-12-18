// Derivative naming, shared by the API (URLs) and the image pipeline (files). Pure, no I/O.
// A photo stored as "<stem>.<ext>" has derivatives "<stem>-<width>.webp" and "<stem>-<width>.jpg".
export const WEBP_WIDTHS = [480, 960, 1600, 2400];
export const JPEG_WIDTH = 1600;

// Widths to generate for an original of `width` pixels. Never upscales: an original
// narrower than a step contributes its own width instead.
export function derivativeWidths(width) {
  const w = Math.max(1, Math.floor(width));
  const ws = WEBP_WIDTHS.filter(x => x < w);
  if (w <= WEBP_WIDTHS.at(-1)) ws.push(w);
  return ws;
}
export const jpegWidth = width => Math.min(JPEG_WIDTH, Math.max(1, Math.floor(width)));

export const stemOf = file => String(file).replace(/\.[^.]+$/, '');

// URLs for the API. Returns null for photos without a file (demo placeholders).
export function mediaUrls(file, width, base = '/media') {
  if (!file) return null;
  const stem = stemOf(file);
  const webp = derivativeWidths(width).map(w => ({ w, url: `${base}/${stem}-${w}.webp` }));
  return {
    src: `${base}/${stem}-${jpegWidth(width)}.jpg`,
    srcset: webp.map(x => `${x.url} ${x.w}w`).join(', '),
    large: webp.at(-1).url,
    widths: webp
  };
}
