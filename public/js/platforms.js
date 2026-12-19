// The platforms offered for the site's links (Contact page and footer). Pure: shared by the admin, the
// public pages and the server's validation. "other" stays last.
export const PLATFORMS = [
  ['instagram', 'Instagram'], ['facebook', 'Facebook'], ['tiktok', 'TikTok'], ['youtube', 'YouTube'], ['x', 'X (Twitter)'],
  ['threads', 'Threads'], ['linkedin', 'LinkedIn'], ['pinterest', 'Pinterest'], ['flickr', 'Flickr'], ['500px', '500px'],
  ['behance', 'Behance'], ['vimeo', 'Vimeo'], ['whatsapp', 'WhatsApp'], ['viber', 'Viber'], ['telegram', 'Telegram'],
  ['messenger', 'Messenger'], ['website', 'Website'], ['other', 'Other']
];
export const PLATFORM_KEYS = PLATFORMS.map(([k]) => k);
// Example addresses, shown in the admin's empty link field.
export const EXAMPLE_URL = {
  instagram: 'https://www.instagram.com/…', facebook: 'https://www.facebook.com/…', tiktok: 'https://www.tiktok.com/@…', youtube: 'https://www.youtube.com/@…',
  x: 'https://x.com/…', threads: 'https://www.threads.net/@…', linkedin: 'https://www.linkedin.com/in/…', pinterest: 'https://www.pinterest.com/…',
  flickr: 'https://www.flickr.com/photos/…', '500px': 'https://500px.com/p/…', behance: 'https://www.behance.net/…', vimeo: 'https://vimeo.com/…',
  whatsapp: 'https://wa.me/63…', viber: 'https://invite.viber.com/…', telegram: 'https://t.me/…', messenger: 'https://m.me/…', website: 'https://…', other: 'https://…'
};
export const platformName = key => (PLATFORMS.find(([k]) => k === key) || [, 'Link'])[1];

// What a link shows when no display text was given: "@name" for profile links, else the platform's name.
export function linkText(link) {
  if (link.label) return link.label;
  try {
    const u = new URL(link.url), first = u.pathname.split('/').filter(Boolean)[0];
    if (first && ['instagram', 'tiktok', 'x', 'threads', 'pinterest', '500px'].includes(link.platform) && first !== 'share') return '@' + first.replace(/^@/, '');
  } catch { /* not a URL: fall through */ }
  if (link.platform === 'other') { try { return new URL(link.url).hostname.replace(/^www\./, ''); } catch { return 'Link'; } }
  return platformName(link.platform);
}
