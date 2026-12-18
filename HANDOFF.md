# Handoff: Apsungahid Stories portfolio (session of 18 Dec 2026)

This note sums up what was built in the first cloud session and what comes next.
For the full brief and every design decision, read `CLAUDE.md` (sections 14 and 15).

## Where everything is

- **Repository:** https://github.com/apsungahid/ASungahidPortfolio
- **Latest work:** branch `phase-5-assistant`. It contains Phases 1 to 5.
- **`main`** still holds only Phase 1. Each phase branch builds on the previous one, so one pull request from `phase-5-assistant` into `main` brings everything in.

| Branch | Contents |
|---|---|
| `main` | Prototype import + Phase 1 |
| `phase-2-read-api` | + Phase 2 |
| `phase-3-admin` | + Phase 3 |
| `phase-4-inquiries` | + Phase 4 |
| `phase-5-assistant` | + Phase 5 (latest) |

The prototype front end was copied from the Claude artifact "Photographer portfolio and assistant".

## Run it locally

You need Node.js 22 LTS and Git.

```
git clone https://github.com/apsungahid/ASungahidPortfolio.git "ASungahid Portfolio"
cd "ASungahid Portfolio"
git checkout phase-5-assistant
npm install
cp .env.example .env          # Windows: copy .env.example .env
npm run seed                  # optional: demo photos, kit and rates
npm run create-admin          # your real email + a password of 12+ characters
npm run dev                   # http://localhost:3000  (Studio: /#studio)
npm test                      # expect 87 passing
```

`.env` and `data/` (database, photos) are gitignored and never go to GitHub.

## What was built

### Phase 1: Skeleton
- Express 5 server, settings checked on startup (`server/config.js`), SQLite with numbered migrations.
- Security headers with a strict Content Security Policy, `GET /api/health`.
- Prototype moved into `public/`.

### Phase 2: Pages read from the database
- Public API: `/api/site`, `/api/categories`, `/api/photos` (filter by category, series or tag), `/api/series`, `/api/gear`.
- `npm run seed` loads the demo content; it refuses to overwrite existing content without `--reset` and never runs in production.
- `public/js/store.js` rewritten to use the API. Pages show "Loading…" first, and fall back to labelled sample content when the database is empty.
- Photographer's notes on photos are never public.

### Phase 3: Studio sign-in and uploads
- Single admin: argon2id password, sessions stored in SQLite, CSRF token on every change, login limited to 5 failures per 15 minutes.
- `npm run create-admin` (hidden password; running it again replaces the account and signs out every device).
- Uploads: file type checked by content, 25 MB per file, 40 per batch. Originals kept privately in `data/uploads/`. Resized copies (480/960/1600/2400 WebP + 1600 JPEG) are never cropped or enlarged, and carry no GPS or other camera metadata.
- Camera details (camera, lens, focal length, aperture, shutter, ISO) are filled in from the photo automatically.
- Studio: upload with shared categories (create new ones on the spot), edit (alt text, caption, categories, crop lock, featured, tags, EXIF), delete (removes all files), categories, series, kit, site and rates, backup download (JSON, never includes the password).

### Phase 4: Inquiries
- Booking form saves to the database. The visitor gets a reference such as `Q-261218-587DE3`.
- The server re-checks every field with the same rules as the browser (`public/js/inquiry-rules.js`).
- Spam protection: a hidden trap field (bots get a fake success; nothing is stored or emailed), and 5 accepted inquiries per hour per connection.
- Studio: New / Replied / Booked status, private notes, "Reply by email".
- Email alerts are built and off by default. They turn on when SMTP settings are added to `.env` (a Gmail example is in `.env.example`).

### Phase 5: Assistant
- When signed in, saved plans go to the database and appear on every device. Visitors' plans stay in their browser; after signing in, the Assistant offers "Move to my account".
- Saved plans reopen with their reference photos. Inquiry cards list quotes saved for them.
- "Ask Claude" replaced by "Copy as prompt". The site never calls an AI service or holds an API key.
- Tests for the quote math, gear checks, shoot planner and captions.

### Bugs found and fixed along the way
- Editing a kit item's name wiped its specs.
- `npm run create-admin` lost answers that were piped in.
- Studio's list didn't refresh after an upload or other dialog closed.
- The booking form jumped when an error cleared, so the next click (consent box, Send) could miss. This came from the prototype.

### Tests
87 automated tests (`npm test`), plus a headless-browser run of every phase's acceptance test.

## Database changes beyond the brief's schema

| Migration | Adds |
|---|---|
| `002` | `site.location`; `photos.art_json` (generated demo pictures only) |
| `003` | inquiry `reference`, `alt_date`, `hours`, `images`, `usage`, `travel`, `consent_at` |
| `004` | plan `output_json`, `updated_at` |

New libraries: `better-sqlite3-session-store` and `sharp` (approved), `exifr` (named in the brief's image section), `nodemailer` (in the brief's stack).

## Known limitations
- **iPhone HEIC photos can't be processed.** The image library's standard build can't decode them. Uploads are refused with instructions: on the iPhone, Settings › Camera › Formats › Most Compatible, or export as JPEG. Supporting HEIC directly needs one more library.
- No way to delete an inquiry (the brief doesn't list one).
- Reference photos stay attached when switching Assistant tools (prototype behaviour; Clear removes them).
- On a phone the top menu runs off the screen and hides "Inquire". This is planned for Phase 6.
- The browser tab title still says "Photographer portfolio and assistant". This is planned for Phase 6.

## To do

### Now
- [ ] Clone locally and run `npm run create-admin` with your real email and a strong password.
- [ ] Optionally open a pull request from `phase-5-assistant` into `main` and merge it.

### Phase 6: Hardening and polish
- Host the fonts on the server, then remove Google Fonts from the security policy.
- `srcset` so phones load smaller images (the API already returns `media.srcset`).
- Fix the phone menu, fix the gallery banner gap, set the page title.
- 404 and error pages, `sitemap.xml`, `robots.txt`, share previews (Open Graph) per category.
- Lighthouse audit: aim for 90+ on performance and accessibility.

### Phase 7: Deploy to DigitalOcean
- Droplet + Caddy + systemd, nightly backups, restore test. See `CLAUDE.md` section 11.
- `deploy/` files (Caddyfile, service file, backup script) are not written yet.

### Questions for the owner (from `CLAUDE.md` section 15)
1. Currency and real rate card. The demo uses USD placeholders; set PHP and real prices in Studio › Site and rates.
2. Real starting categories. Placeholders are in use for now.
3. Real contact email, and whether inquiry emails should be sent (needs SMTP details).
4. Domain name.
5. Client proofing galleries or print sales later? (Phase 8+, out of scope.)
6. Custom domain email, analytics (Plausible preferred) and a cookie notice.
