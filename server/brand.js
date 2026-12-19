// The site's name when none is saved yet, and the watermark text burned into served photos.
export const DEFAULT_SITE_NAME = 'A. Sungahid Photography';

export function siteName(db) {
  return db.prepare('SELECT name FROM site WHERE id = 1').pluck().get() || DEFAULT_SITE_NAME;
}
export const watermarkText = db => `© ${siteName(db)}`;
