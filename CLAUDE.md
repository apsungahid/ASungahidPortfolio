# Apsungahid Stories: Portfolio + Photography Assistant

A responsive photographer portfolio with a built-in Photography Assistant, a booking form and a private photographer studio.
This file is the project brief. Read it fully before changing anything, and keep it updated as decisions change.

## 0. Current direction: the simple site (owner's decision, 18 Dec 2026)

**This section overrides everything below where they differ.** The first build (Phases 1-5) was too complicated to start with. The owner chose to keep the engine (sign-in, CSRF, uploads, image pipeline, SQLite, migrations) and rebuild the pages and admin simply. The removed features (Assistant, Gear & Rates, booking form, saved plans, the old Studio and the old front end) are kept on the `phase-5-assistant` branch. Their tables stay in the database unused. `main` holds the simple site; new work goes on a branch from `main` and is fast-forwarded into it.

**Pages (public, real addresses, one `index.html`; `public/js/site.js` routes by path):**
- `/` Home (owner's decision, 19 Dec 2026, replacing the slideshow): a dimmed collage of photos filling the screen in columns, each at its own shape (no cropping), drifting slowly upward. Every 10 s one photo of the collage (any of them, random order, each once per round, only one whose tile is fully on screen; owner's decision) lifts out of the collage and grows at full brightness on top, keeping its ratio: on the right side on wide screens (the text is on the left), in the upper half on phones; the previous one flies back into its place. Hovering the enlarged photo pauses; clicking it opens the viewer; clicking a collage photo enlarges it. The grow and shrink play for every visitor (owner's decision); with reduce motion on they are slower and gentler (1.7 s, ease-in-out) and the collage does not drift. Shows the site name, tagline, "View gallery" and the enlarged photo's title. The photos chosen in Admin › Home slideshow come first and fill the top row(s), so they are always on screen (masonry columns: each tile goes to the shortest column); gallery photos (in an album) fill the rest, up to 40 photos, then repeats. The admin lists the chosen photos with a Remove button only (no reordering, since the home page picks at random) and explains this in one short paragraph.
- `/gallery` Gallery, laid out like the owner's icc.dualcrest.com/gallery: album panels that fill the screen above the footer, so the footer shows at once and there is no scroll bar (owner's decision, 29 Dec 2026; the header lies over them) in a sideways scroll-snap carousel (3 visible on wide screens, 2 under 960px, about 1 on phones), photos dimmed until hovered, "N photographs" in amber over the album name in the display font; on hover a light band slides in behind the text. Round arrow buttons at bottom right, no dots.
- `/gallery/<album-slug>` Album: a 62vh banner (dimmed cover, "N photographs · year", title, description, "All galleries"), a sticky row linking every album (the current one underlined), the photos at their own shape in up to 3 columns (masonry, no cropping), title and exposure (f/ · shutter · ISO) shown on hover, and the full-screen viewer (which also shows the exposure). There is no category filter on the album page any more.
- **Albums or categories (owner's decision, 29 Dec 2026; migration 012):** an "Albums | Categories" switch over the top of the gallery panels (albums by default; hidden while no category has photos). `/gallery/categories` shows one panel per category, `/gallery/categories/<slug>` its photos from every album, on the same page layout as an album ("All categories", a sticky row of categories). `categories.cover_photo_id` is the cover chosen in Admin › Categories › Edit; with none chosen ("Automatic"), or once that photo leaves the category, it is the category's first photo not already the cover of another category. No album can take the slug `categories`. Photos without a category do not appear in this view.
- `/stories`: published stories, newest first (by date, or creation date), as cards with cover, date, photo count, title and intro. `/stories/<slug>`: a full-width hero (cover, title, date, intro), then the story's blocks in order: text (narrow column) and photos (wide, never cropped, optional caption; click opens the viewer). Drafts are only visible in the admin. The cover is the chosen photo or the story's first photo.
- `/awards`: Awards & features grouped by year, newest first (undated last). Each entry: type (award, exhibition, publication, feature), title, organisation, note, an optional https link and an optional photo.
- `/about` and `/contact`: text (title, intro, body) and an optional photo, edited in the admin. Contact also lists the email, phone, location and the site's links from the site details. Each page appears in the menu only once it has been saved; "Hide page" deletes it again. Body text is plain: a blank line starts a paragraph.
- The footer has a quiet "Admin" link to `/admin` (not on the home page, which has no footer). Outside production the header menu also shows an amber "Admin" link (`GET /api/menu` returns `admin: true`).
- Header and site name: **A. Sungahid Photography** (owner's decision, 19 Dec 2026; the default in `server/brand.js`, saved in the site row). Social links (Instagram, Facebook, email) are icon links in the footer; the Contact page shows icons beside each detail (`icon()` in `util.js`, SVG built with createElementNS).
- Loading: a turning camera aperture ("shutter", `shutter()` in `util.js`, styles in `css/loader.css`) shows in the page before the script runs, when a page takes over 250 ms, in the admin while it loads, and in the viewer until the photo arrives. With reduce motion on, it pulses instead.
- Any other address: the site's "Page not found" page with a real 404 status.
- `/map` (`public/js/map.js`): a page of its own, separate from Stories (owner's decision, 29 Dec 2026). A Leaflet map whose pins are photo thumbnails (photo positions rounded to 0.01°, about 1 km, so photos from one spot are one place). Places closer than 58px at the current zoom share one pin with a count, and clicking it zooms in until they separate (own code, no plugin); a place with several photos lists them (up to 12 thumbnails); a single photo opens in the viewer. The map is 90% of the content width, centred, and takes the height left over, so the page fits the screen without a scroll bar (owner's decision). "Filter by category" is a collapsible box of checkboxes; nothing ticked shows every photo. Shown (menu and page) only when `MAPTILER_KEY` is set and at least one photo has a chosen location; otherwise 404.
- Menu order: Home, Gallery, Stories, Map, Awards, About, Contact. Stories shows once a story is published, Map as above, Awards once there is an entry, About and Contact once saved (`GET /api/menu`). Under 900px the menu collapses behind a "Menu" button.
- `/admin` (own page, `public/admin.html` + `js/admin.js`): sign in, then tabs for Home slideshow (choose and order featured photos), Albums (create, edit title/year/description/cover, reorder, delete), Photos (upload with album and categories; each chosen photo gets a card at once to fill in title, caption, description and location while it uploads, then "Save details"; edit, delete), Categories, Stories (list with Draft or Published; an editor with title, date, intro, cover, a "Published" tick and blocks added with "+ Text" and "+ Photos", moved with arrows; leaving with unsaved changes asks first), Awards & features (add, edit, delete in a dialog), About & Contact (with a photo picker that can also upload; such photos have no album, so they are not in the gallery), and Site details (name and tagline; the contact details are edited with the Contact page).

**Data (migration 005):** `series` became `albums` with a `cover_photo_id` (the cover must be a photo in that album; with none chosen, the album's first photo that is not crop-locked is used). `photos.series_id` became `album_id`, and `photos.hero` became `featured`, with a `featured_order`. A photo belongs to at most one album and has any number of categories, which are optional. Albums with no photos are hidden from visitors.

**Data (migration 006):** a `pages` table (slug `about` or `contact`, title, intro, body, photo_id) and `site.phone`.

**Data (migration 007):** `stories` (title, slug, intro, story_date, cover_photo_id, blocks_json, published) and `awards` (year, kind, title, organisation, note, url, photo_id). Story blocks are `{type:'text', text}` or `{type:'photo', photoId, caption}`; blocks whose photo was deleted are dropped when read. Routes live in `server/content.js`.

**API:** public `GET /api/site`, `/api/menu`, `/api/stories`, `/api/stories/:slug`, `/api/awards`, `/api/pages` (saved pages for the menu), `/api/pages/:slug`, `/api/featured`, `/api/albums`, `/api/albums/:slug` (the album, its photos and the categories they use), `/api/photos?album=&category=`, `/api/categories` (with covers), `/api/categories/:slug` (the category and its photos). Admin: photos (upload, PATCH, DELETE, reorder), `PUT /api/admin/featured` (the whole slideshow list in order), albums CRUD and reorder, categories CRUD and reorder, `PUT /api/admin/site` (all fields) and `PATCH /api/admin/site` (only the fields sent; social links merged), `GET /api/admin/pages` (both pages, with defaults and `saved`), `PUT` and `DELETE /api/admin/pages/:slug`, stories and awards CRUD (`/api/admin/stories`, `/api/admin/awards`), and export. Also `GET /api/tiles/:z/:x/:y.png` (public map tiles passed on from MapTiler, key kept on the server, in-memory cache, rate limited), `GET /api/admin/places?q=` and `/api/admin/places/reverse?lat=&lng=` (MapTiler place search), `POST /api/admin/photos/:id/suggest` (suggested words, nothing saved) and `GET /api/admin/features` (`{ map, suggest }`: which keys are set).

**Photo contests (owner's decisions, 19 Dec 2026; migration 010, admin only):** the admin's Contests tab tracks contests the owner may enter: name, organiser, link, scope (local/international), opens, deadline (with "N days left", amber within 14 days, red within 7), fee (a "Free" badge), categories, prizes, eligibility, details, and the owner's own status (Watching, Entered, Results in, Skipped), result and notes. Views: Open, Entered, Closed & skipped, All. Eligibility settings (`settings` table, key `contest_prefs`): where the owner lives (the Philippines), free to enter only, preferred genres. Four ways to add contests (`server/contests.js`, format in `server/contests-md.js`): "Research prompt (.md)" downloads a prompt with the rules, the contests already listed and the exact format, for Claude, ChatGPT or another AI with web search; "Import Markdown" (file or paste) shows a preview to tick first (any heading level counts, ## or ###, when "- Field:" lines follow it; headings without fields and 4-space indented examples are skipped); `content/contests.md` in the project is applied when the server starts, only when it changed; "Find contests" asks Gemini with Google Search (`GEMINI_SEARCH_MODEL`), checks each link and shows a preview. Imports add new contests and update the descriptive fields of known ones (matched by the slug of the name, else the link); they never change status, result or notes and never delete. Google's free plan has no web search on current models (Find contests answers with a clear message); with billing on the key, 5,000 searches a month are free.

**Links (owner's decision, 19 Dec 2026; migration 011):** the site's social and other links are a list (`site.links_json`, API `links: [{ platform, label, url }]`), edited on the admin's Contact page: one row per link with a platform dropdown (Instagram, Facebook, TikTok, YouTube, X, Threads, LinkedIn, Pinterest, Flickr, 500px, Behance, Vimeo, WhatsApp, Viber, Telegram, Messenger, Website, Other last; `public/js/platforms.js`, shared with the server), optional display text and an https link; any number per platform, in the order entered. Shown on the Contact page (icon, display text or "@name" from the address) and as footer icons. The old instagram/facebook/facebook_share columns were copied in and are unused. `PATCH /api/admin/site` with `links` replaces the list; without it the list is kept.

**Storage (owner's decision, 19 Dec 2026):** Site details shows the site's disk use (`GET /api/admin/storage`, `server/storage.js`): original photos, web copies, database and other files in the data folder, the disk's free space (statfs), and the hosting plan's storage, which the owner enters in GB (`PUT /api/admin/storage`, `settings` key `storage_plan`; the server cannot know the plan). With a plan: a bar (amber from 80%, red from 95%) and "room for about N more photos". The upload box shows, as soon as photos are chosen, how much they need (originals plus web copies, estimated from the copies' share so far) and warns in red when they would not fit the plan or the disk; it does not block the upload.

**Motion and feedback (owner's decision, 29 Dec 2026; same seven ideas as the Soju Framework):** `public/js/motion.js` and `public/css/motion.css`, loaded on the site and the admin. The rule: the more often something is used, the less it moves, so tabs, the Albums | Categories switch, menus and stepping through photos are instant. (1) Buttons pulse once when pressed, and the admin's "saved" message pulses. (2) A photo grows out of its tile into the viewer, and the viewer has a bigger view (button, or click the photo): the whole screen, no words, never cropped; the preview in Edit photo enlarges when clicked. (3) Icon pairs crossfade with a blur (`iconSwap()`, by the button's `aria-expanded`): bigger view, phone menu. (4) Past the top or end the page stretches and springs back (`rubberBand`, wheel and touchpad; not on Macs and phones, which do it themselves, nor the home page or the map); the gallery row gives a little at its ends (`nudge`). (5) Popups are staged: dim, box, then the focus ring (`openDialog`, `stageFocus`); the admin asks with its own box (`ask()`, starts on Cancel), never the browser's `confirm()`. (6) See the rule. (7) Doherty threshold: an admin request over 400 ms shows a bar at the top and a spinner on the pressed button (`busyWhile`, inside `call`); uploads show a progress bar; the viewer fetches the next and previous photos ahead. With reduce motion on, these fade instead of moving (the home page's grow and shrink still plays, as decided).

**Dates:** date fields use the browser's calendar (the admin sets `color-scheme: dark` so its icon shows, and a click anywhere in the field opens it); years are chosen from a list.

**Locations and the map (owner's decisions, 19 Dec 2026; migration 009):** photos have `lat`/`lng` (the location the owner chose; exact in the admin, rounded to about 1 km as `geo` for visitors) and `gps_lat`/`gps_lng` (the GPS position stored in the original file, read at upload by `readGps` and kept privately as a suggestion; the upload card fills it in as the photo's position, marked "please check", and turns it into a place name). GPS is never written into served copies. Maps use MapTiler through our server (`server/maps.js`, `MAPTILER_KEY`, map style `MAPTILER_MAP`, default `dataviz-dark`) and Leaflet 1.9 (npm `leaflet`, served from `/vendor/leaflet`; `public/js/map-util.js`). The admin's "Pick on map" dialog searches places and takes a click on the map.

**Suggested words (owner's decision, 19 Dec 2026: a free service):** the "Suggest title & text" button (upload cards and the photo editor, with an optional hint) asks Google Gemini (free tier, `GEMINI_API_KEY`, model `GEMINI_MODEL`, default `gemini-3.5-flash-lite`) for a title, caption and description (`server/ai.js`). It sends a 1024px copy made from the original without metadata, plus the album, place, year, categories, camera and hint; it fills the fields and saves nothing. On the free tier Google may use what is sent to improve its products. Error messages from our own services (`httpError`, also 502/503) reach the admin as written.

**AI fallback (owner's decision, 19 Dec 2026):** suggested words and Find contests try the AI services in order (`AI_ORDER`, default `gemini,openai`; `server/llm.js` `withFallback`): when one fails (no credit, limit, busy, refused) the next is asked, and the admin shows which one answered ("Suggested by ChatGPT"). OpenAI uses the Responses API (`OPENAI_API_KEY`, `OPENAI_MODEL` and `OPENAI_SEARCH_MODEL`, default `gpt-6-luna`; JSON schema output for words, the `web_search` tool for contests). OpenAI's API needs prepaid credit; a ChatGPT subscription does not include it. With every service failing, each one's reason is shown.

**Page heads, previews, search (`server/meta.js`):** the server writes each public page's `<title>`, description, canonical link and Open Graph/Twitter tags (image: the page's photo as the 1600px JPEG, absolute URL from `PUBLIC_URL`) into `index.html`, and answers 404 with `noindex` for unknown addresses and for albums, stories (drafts too) and pages that do not exist. `/sitemap.xml` lists the public pages; `/robots.txt` disallows `/admin` and `/api/`.

**Fonts:** Montserrat (headings; variable 300-700), Hanken Grotesk (body), DM Mono (labels), self-hosted in `public/fonts` (Latin and Latin Extended WOFF2, OFL licences alongside), declared in `public/css/fonts.css`; the CSP allows fonts and styles from self only.

**Accessibility checks done (Phase 6):** one h1 per page, every image has alt and size, every control has a name, admin fields labelled with autocomplete, text contrast at least 4.5:1 on solid backgrounds (the red button uses #d63a22, 4.7:1 with white), tap targets at least 24px (slideshow dots have a 28px area). Express does not compress; Caddy will in production.

**Photo protection (owner's decision, 19 Dec 2026):** visitors only ever get web-sized copies: longest side at most 2048px (`MAX_EDGE`), the preview JPEG at most 1600px; originals are never served. Every copy has a small "© <site name>" watermark at the bottom left (`server/images.js`, `server/brand.js`). `npm run rebuild-media` (`server/rebuild-media.js`) remakes all copies; each rebuild bumps `photos.media_rev` so copies get new names (`<stem>-r<n>-<w>.webp`) and year-long browser caches never show old ones. Right-click save and drag are blocked on photos.

**Accounts (migration 008):** a `users` table (email unique, argon2 hash, `last_login_at`) replaces the single-row `admin` table (kept, unused), ready for more than one person to manage the site. The session stores `userId`; `requireAdmin(db)` also checks the account still exists. `npm run create-admin` adds an account or sets a new password for an existing email (signing only that account out). Owner: andre.sungahid@gmail.com. All accounts have the same rights; there is no accounts screen in the admin yet.

**Rules that still hold:** never crop a photo marked "always show the whole photo" (`lock_crop`; class `.whole`, `object-fit: contain`); every request is validated on the server; no secrets in `public/`; no `innerHTML` with user data (the `h()` helper only inserts text).

**Demo content:** `npm run seed` now generates real placeholder images (sky, sun and hills) through the same image pipeline, in 5 albums with 18 photos. `--reset` deletes the site, albums, categories and photos, including the files of real uploads. Never run it on the real database.

**Next steps (agreed with the owner):**
1. ~~Home, Gallery, Album and the admin.~~ Done.
2. ~~About (story and portrait photo) and Contact (email, phone, location and social links, no form), both edited in the admin.~~ Done.
3. ~~Stories (photo essays: title, text and photos) and Awards & features (year, title, optional photo and link), both edited in the admin.~~ Done.

## 1. Goal and status

- **Goal:** turn the working prototype (a single-page Claude artifact using a hosted key-value db) into a self-hosted Node.js + SQLite app, deployed to DigitalOcean.
- **Prototype:** `js/`, `css/` and `index.html` in this repo are the prototype front end (vanilla ES modules, no build step). Reuse them. Do not rewrite the UI from scratch.
- **Owner:** one photographer (single admin user). Public visitors never log in.
- **Brand:** Apsungahid Stories.
  - Instagram: https://www.instagram.com/apsungahid
  - Facebook: https://www.facebook.com/apsungahidstories and https://www.facebook.com/share/1AF8MPJDG9/
- **Reference sites for the gallery:** https://hipa.ae/gallery and https://icc.dualcrest.com/gallery (the owner's own site). Entry view is tall category panels in a horizontal carousel with a "N photographs" label and a serif category name. Clicking a panel opens that category (hero banner, "All galleries" button, underlined tab row, photo grid).

## 2. Stack (decided)

| Layer | Choice |
|---|---|
| Runtime | Node.js 22 LTS, ES modules (`"type": "module"`) |
| Server | Express 5 |
| Database | SQLite via `better-sqlite3` (WAL mode, foreign keys on) |
| Validation | `zod` on every request body and query |
| Auth | Single admin; `argon2` password hash; `express-session` with `better-sqlite3-session-store` (creates its own `sessions` table); httpOnly + secure + sameSite=lax cookie; CSRF token on state-changing routes |
| Uploads | `multer` (temp dir under `DATA_DIR/tmp`) then `sharp` for resizing and format conversion; `exifr` reads camera EXIF, and GPS only as a private location suggestion (section 0) |
| Security | `helmet`, `express-rate-limit`, strict CSP, upload size and MIME limits |
| Email (optional) | `nodemailer` over SMTP, to notify the photographer of new inquiries |
| Front end | Existing vanilla ES modules, served statically. No framework and no bundler unless a real need appears |
| Tests | `node:test` + `supertest`; Playwright for smoke tests |
| Process | `systemd` on a DigitalOcean Droplet behind Caddy (automatic HTTPS) |

Keep dependencies few. Ask before adding any that is not listed above.

## 3. Design rules (must hold)

- Dark, warm-black "darkroom contact sheet" look. Accent is grease-pencil red `#e8452c`; amber for photo-count labels.
- Type: Montserrat (display: headings, album names, the brand in spaced capitals; replaced Instrument Serif on 19 Dec 2026 because the owner found it too tall and narrow), Hanken Grotesk (body), DM Mono (labels). Self-hosted.
- **Never crop protected frames.** A photo with `lock_crop = 1` is shown with `object-fit: contain` everywhere: panels, grid, lightbox. Preserve every photo's aspect ratio.
- Top nav is exactly: Work, Galleries, Assistant (opens the side drawer), Gear & Rates, Inquire. A "Studio" link for the admin sits apart from these.
- Accessible: visible focus, keyboard-operable carousel and lightbox, `prefers-reduced-motion` respected, real alt text on every photo.

## 4. Data model (SQLite)

Photos and categories are many-to-many. **A photo can belong to several categories.** The upload flow only asks "which categories?".

```sql
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE site (            -- single row, id = 1
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL, tagline TEXT, email TEXT,
  instagram TEXT, facebook TEXT, facebook_share TEXT,
  currency TEXT NOT NULL DEFAULT 'PHP',
  deposit_pct INTEGER NOT NULL DEFAULT 30,
  rush_pct INTEGER NOT NULL DEFAULT 25,
  turnaround_days INTEGER NOT NULL DEFAULT 10,
  rates_json TEXT NOT NULL DEFAULT '{}',       -- per shoot type
  usage_json TEXT NOT NULL DEFAULT '{}',       -- licence multipliers
  travel_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE categories (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  slug TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE series (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  blurb TEXT, year INTEGER, sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE photos (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  series_id INTEGER REFERENCES series(id) ON DELETE SET NULL,
  file TEXT NOT NULL,                           -- stored basename, e.g. 8f3a....jpg
  width INTEGER NOT NULL, height INTEGER NOT NULL,
  aspect_ratio REAL NOT NULL,                   -- width / height
  lock_crop INTEGER NOT NULL DEFAULT 0,
  hero INTEGER NOT NULL DEFAULT 0,              -- shown on Work page
  alt TEXT, caption TEXT, notes TEXT,
  location TEXT, year INTEGER,
  exif_json TEXT NOT NULL DEFAULT '{}',         -- body, lens, focal, aperture, shutter, iso, wb
  tags_json TEXT NOT NULL DEFAULT '[]',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE photo_categories (
  photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (photo_id, category_id)
);
CREATE INDEX idx_pc_category ON photo_categories(category_id);

CREATE TABLE gear_items (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('body','lens','teleconverter','light','other')),
  name TEXT NOT NULL, brand TEXT,
  data_json TEXT NOT NULL DEFAULT '{}'          -- ibis, sensor, focal range, max aperture, af_limit_f, tc compat...
);

CREATE TABLE shoot_plans (
  id INTEGER PRIMARY KEY,
  mode TEXT NOT NULL, title TEXT NOT NULL,
  input_json TEXT NOT NULL, output_md TEXT NOT NULL,
  photo_ids_json TEXT NOT NULL DEFAULT '[]',    -- attached reference photos
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE inquiries (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT,
  shoot_type TEXT NOT NULL, event_date TEXT, location TEXT,
  deliverables TEXT, budget TEXT, message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','replied','booked')),
  admin_notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE admin (            -- single row
  id INTEGER PRIMARY KEY CHECK (id = 1),
  email TEXT NOT NULL, password_hash TEXT NOT NULL
);
```

Migrations are plain numbered `.sql` files in `server/migrations/`, applied in order at boot and recorded in a `schema_migrations` table. No ORM.

Mapping from the prototype: the old single `category` string becomes rows in `photo_categories`, and old `categories[]` arrays map straight across. Seed data in `js/seed.js` becomes `server/seed.js` (see section 8).

## 5. Folder layout (target)

```
/
  CLAUDE.md                 this file
  package.json
  .env.example
  server/
    index.js                entry point: config, open + migrate DB, listen, graceful shutdown
    app.js                  createApp({ config, db }): middleware, routes, static (no listen; used by tests)
    config.js               env parsing (zod); fails fast on bad config; loads .env via process.loadEnvFile
    db.js                   better-sqlite3 handle, migrations runner
    migrate.js              CLI for npm run migrate
    validate.js             zod helpers: parse(), query() middleware, httpError()
    serialize.js            row -> API JSON (public photo omits notes)
    media.js                derivative naming and URLs (shared by API and image pipeline)
    slug.js                 slugify / uniqueSlug
    photos.js               photo listing shared by public and admin routes
    create-admin.js         CLI for npm run create-admin (hidden password input; piped input works too)
    migrations/001_init.sql
    seed.js                 optional demo content (npm run seed)
    auth.js                 login, logout, requireAdmin, csrf
    images.js               sharp pipeline
    routes/
      public.js             site, categories, photos, series, gear, inquiries (POST)
      admin.js              CRUD, uploads, inquiry status, plans
    mail.js                 optional notifications
  public/                   existing front end (moved from js/, css/, index.html)
    index.html
    css/styles.css
    js/ (main, gallery, studio, assistant-*, engine, ...)
    fonts/
  data/                     RUNTIME ONLY, gitignored
    portfolio.db
    uploads/                originals (never served directly)
    media/                  derivatives served at /media/...
  test/
  deploy/
    Caddyfile
    portfolio.service
    backup.sh
```

## 6. API

JSON everywhere. All `/api/admin/*` routes require an authenticated admin session and a CSRF header. Validate everything with zod; return `{ error: "message" }` with a proper status code on failure.

**Public (no auth)**
- `GET  /api/site`: name, tagline, social links, rates, currency (never the admin email or hash)
- `GET  /api/categories`: only categories that contain at least one photo, in `sort_order`, with `count` and a `lead_photo_id`
- `GET  /api/photos?category=<slug>&series=<slug>&tag=<t>`: photos with a `categories: []` array, derivative URLs and EXIF
- `GET  /api/series`, `GET /api/gear`
- `POST /api/inquiries`: validated booking form; rate-limited (5/hour/IP); honeypot field; stores with status `new`

**Admin**
- `POST /api/admin/login`, `POST /api/admin/logout`, `GET /api/admin/me`
- `POST /api/admin/photos`: multipart; body is `files[]`, `categoryIds[]` and optional `newCategories[]`, `seriesId` and `titles[]`. Every file in the batch gets the same categories. Creates missing categories.
- `PATCH /api/admin/photos/:id`: title, alt, caption, `categoryIds[]`, `lockCrop`, `hero`, `exif`, tags...
- `DELETE /api/admin/photos/:id`: removes the DB row and its files
- `POST /api/admin/photos/reorder`
- CRUD for `/api/admin/categories`, `/series`, `/gear`
- `PUT /api/admin/site`
- `GET /api/admin/inquiries`, `PATCH /api/admin/inquiries/:id` (status `new|replied|booked`, `admin_notes`)
- `GET/POST/DELETE /api/admin/plans`
- `GET /api/admin/export`: the whole DB as JSON (backup convenience)

## 7. Image pipeline

On upload (`server/images.js`):
1. Accept only `image/jpeg`, `image/png`, `image/webp`, `image/avif`, `image/heic` (check magic bytes, not just the extension). Max 25 MB per file and 40 files per batch.
2. Save the original to `data/uploads/<uuid>.<ext>`. This is never served.
3. Read width, height and EXIF with `sharp` or `exifr`. Pre-fill `exif_json` (body, lens, focal length, aperture, shutter, ISO) and `aspect_ratio`.
4. Generate derivatives into `data/media/`: widths 480, 960, 1600, 2400, as WebP, plus a JPEG fallback at 1600. Do not upscale. **Do not crop or pad: output keeps the original aspect ratio.**
5. Strip GPS and other private EXIF from every derivative. Never expose raw GPS.
6. Use `Cache-Control: public, max-age=31536000, immutable` on `/media` (filenames are content-unique).
7. Front end uses `srcset` and `sizes`; panels use ~900px, the lightbox uses 2400px.

## 8. Porting plan from the prototype

The prototype talks to a hosted store through `store.js` and a `claude.*` runtime. Replace only that layer.

| Prototype file | What to do |
|---|---|
| `js/store.js` | Rewrite against `fetch('/api/...')`. Keep the same exported shape (`state`, `categories()`, `photoCats()`, `getPhoto()`, ...) so the views barely change. |
| `js/engine.js` | **Keep as-is.** It is pure, with no DOM and no network: shoot planner, gear check, captions, quote. Move the unit tests to `test/engine.test.js`. |
| `js/assistant-*.js` | Keep. Replace the "Ask Claude" button (a prototype-only capability) with a plain "Copy as prompt" button, or remove it. No API keys in the browser. |
| `js/util.js` `saveFile` | Keep the browser download path (Blob + anchor). Drop the capability branch. |
| `js/studio.js` | Keep UI. Swap storage calls for admin API calls. Studio is gated by `GET /api/admin/me`, not a role flag. Add a login screen. |
| `js/gallery.js` | Keep. Panels view, category view, lightbox, EXIF toggle. Filtering already uses `photoCats(p).includes(cat)`. |
| `js/inquire.js` | Keep validation (shared rules); submit via `POST /api/inquiries`; server re-validates. |
| `js/art.js`, `js/seed.js` | Demo placeholders only. Use them for `npm run seed` and for an empty-state preview. Real photos replace them. |

Because the server validates everything again, never trust client validation.

## 9. Security checklist

- Hash admin password with argon2id. First-run admin is created by `npm run create-admin` (prompts for email and password), never from a default.
- `SESSION_SECRET`, SMTP creds and similar live in `.env` (gitignored). `.env.example` is committed with placeholders.
- Cookies: `httpOnly`, `secure` in production, `sameSite=lax`. Set `trust proxy` correctly behind Caddy.
- Login rate limit (e.g. 5 per 15 min per IP) and a small constant-time delay on failure.
- CSRF token required on every admin POST/PATCH/PUT/DELETE.
- `helmet` with a CSP that allows only self for scripts, styles, images and fonts (plus any explicitly chosen analytics).
- Escape output on the client. The prototype's `h()` helper builds DOM with text nodes; keep using it and never use `innerHTML` with user data. Social URLs must be `https:` only.
- Parameterised SQL only (better-sqlite3 prepared statements). No string-built queries.
- Upload handling per section 7; never serve `data/uploads`, and never trust the client filename.
- Inquiry form: honeypot, rate limit, length caps, and email format validation.

## 10. Build phases (do in order; each ends with a working app and passing tests)

**Phase 1: Skeleton**
`package.json`, `.env.example`, `server/config.js`, `server/db.js` with migration runner, `001_init.sql`, Express app serving `public/`, `GET /api/health`. Move the prototype front end into `public/`.
*Done when:* `npm start` serves the prototype pages and `/api/health` returns ok.

**Phase 2: Read API and front-end swap**
Public GET routes, `server/seed.js`, and a rewritten `public/js/store.js`.
*Done when:* Work, Galleries (panels, category view, lightbox, EXIF toggle) and Gear & Rates render from SQLite.

**Phase 3: Admin and uploads**
Auth, CSRF, login screen, admin photo upload with multi-category tagging, image pipeline, edit/delete, categories CRUD, site and rates editing.
*Done when:* uploading 3 photos with 2 categories each makes each photo appear under both category tabs, original aspect ratios are intact, and GPS is absent from served files.

**Phase 4: Inquiries**
Booking form to DB, status workflow in Studio (new, replied, booked), optional email notification, admin notes.
*Done when:* a submitted inquiry appears in Studio and its status can be changed and persists.

**Phase 5: Assistant persistence**
Saved shoot plans in DB, Markdown/JSON export, attach reference photos, "Quote from inquiry" button.
*Done when:* a plan saved on one device is listed on another admin session.

**Phase 6: Hardening and polish**
Self-hosted fonts, `srcset`, full-bleed gallery banner gap fix, 404/error pages, sitemap.xml, robots.txt, Open Graph tags per category, Lighthouse pass (aim for 90+ on performance and accessibility).

**Phase 7: Deploy**
See section 11.

Work one phase at a time. After each phase: run tests, run the app, commit with a clear message.

## 11. Deployment: DigitalOcean

**Target:** one Droplet (Ubuntu 24.04 LTS, 1 vCPU / 1-2 GB RAM is enough to start), plus an optional Block Storage Volume mounted at `/var/lib/portfolio` for the DB and photos if the library will grow.

SQLite needs a single writer, so **run exactly one app instance** (no horizontal scaling and no App Platform with ephemeral disk).

1. Create the Droplet; add your SSH key; enable the DO firewall to allow only 22, 80 and 443.
2. Create a non-root user; install Node 22 (NodeSource or `nvm`) and Caddy.
3. Point a domain's A record at the Droplet IP.
4. Deploy the code to `/opt/portfolio` (git clone or rsync); `npm ci --omit=dev`.
5. Create `/opt/portfolio/.env` (`NODE_ENV=production`, `PORT=3000`, `SESSION_SECRET`, `DATA_DIR=/var/lib/portfolio`, `PUBLIC_URL=https://yourdomain`, SMTP vars if used).
6. Run `npm run migrate && npm run create-admin`.
7. `deploy/portfolio.service` runs `node server/index.js` as a dedicated user with `Restart=always`; enable with `systemctl enable --now portfolio`.
8. `deploy/Caddyfile`: reverse-proxy the domain to `127.0.0.1:3000`, with gzip/zstd. Caddy handles Let's Encrypt automatically.
9. **Backups:** nightly `deploy/backup.sh` running `sqlite3 portfolio.db ".backup '/backups/portfolio-YYYYMMDD.db'"` plus an rsync/rclone of `uploads/` to DO Spaces or another off-box location. Keep 14 days. Enable DO Droplet backups too. Test a restore once before launch.
10. Deploy updates: `git pull && npm ci --omit=dev && npm run migrate && systemctl restart portfolio`.

Launch checklist:
- [ ] Real studio name, email, rates and gear entered in Studio
- [ ] Real photos uploaded and categorised; alt text on all
- [ ] Admin password strong, unique; `.env` permissions `600`
- [ ] HTTPS working; HTTP redirects to HTTPS
- [ ] Inquiry form tested end to end (and email arrives, if enabled)
- [ ] Backup and restore tested
- [ ] Lighthouse and keyboard-only pass on Work, Galleries and Inquire

## 12. Commands (to create in package.json)

```
npm run dev            # node --watch server/index.js
npm start              # production start
npm run migrate        # apply SQL migrations
npm run seed           # load demo content (dev only); -- --reset replaces existing demo-able content
npm run create-admin   # prompt for admin email and password
npm test               # node --test
```

## 13. Conventions

- ES modules, `async/await`, no semicolon-free debates: follow the existing code style (single quotes, 2-space indent, semicolons).
- Small files with one job. Pure logic (engine, validation, quote math) stays free of DOM and DB so it can be unit tested.
- Never hard-delete uploaded originals on photo delete without also deleting derivatives; use a single `removePhotoFiles(photo)` helper.
- Every route has at least one test (happy path and one rejection).
- Commit small and often. One phase per branch if using Git.
- Do not invent photographer content (bio, prices, testimonials). Leave clearly marked placeholders for the owner to fill.

## 14. Progress log

- **Phase 1 (done):** Express 5 app with helmet CSP, `/api/health`, JSON 404/error handling, migration runner and `001_init.sql` (schema above plus indexes on `photos.series_id` and `inquiries(status, created_at)`). Prototype moved into `public/`; it runs on its built-in sample data because `window.claude` is absent. CSP still allows Google Fonts until Phase 6. Tests: `npm test` runs `test/**/*.test.js` (`test/helpers.js` builds an in-memory app).
- **Phase 2 (done):** public GET routes (`/api/site`, `/categories`, `/photos`, `/series`, `/gear`), `npm run seed [-- --reset]`, and a rewritten `public/js/store.js` that loads from the API. Decisions:
  - Migration `002` adds `site.location` (Work hero line) and `photos.art_json` (generated placeholder settings; demo seed only, `file = ''`). Real uploads always have a file and `art_json` NULL.
  - `GET /api/site` returns `null` until the site row exists. Social URLs that are not `https:` come back as `null`.
  - Public photos omit `notes` (the photographer's working notes); admin endpoints will include them.
  - Derivative naming lives in `server/media.js`: `<stem>-<w>.webp` for widths 480/960/1600/2400 (an original narrower than a step adds its own width; never upscaled) and `<stem>-<min(1600,w)>.jpg`. The API returns `media: { src, srcset, large, widths }`. The Phase 3 pipeline must import these helpers.
  - EXIF keys the views read: `camera, lens, focal, aperture, shutter, iso, wb, flash`. The Phase 3 EXIF extraction must write these keys (the brief's "body" is `camera`).
  - Currency is stored as an ISO code; `store.js` turns it into a symbol with `Intl` (USD -> $, PHP -> ₱). The seed uses USD because the placeholder figures are USD.
  - Series have no category column; `store.js` shows the category most of the series' photos share.
  - The front end shows "Loading…" until the API answers, then real data. It falls back to the labelled sample content per collection when the DB is empty, or entirely if the server is unreachable. Write functions in `store.js` are stubs until Phases 3-5.
  - `server/seed.js` imports `public/js/seed.js` so there is one source of demo content. It refuses to run in production and refuses to overwrite content without `--reset` (which never touches admin, inquiries or plans).
- **Phase 3 (done):** Studio sign-in, CSRF, uploads, editing. Decisions:
  - Session cookie `pf.sid` (httpOnly, sameSite=lax, secure in production, 7 days). Without `SESSION_SECRET` in development a random secret is used, so sign-ins end on restart. The CSRF token is per session, returned by `POST /login` and `GET /me`, and must be sent as `X-CSRF-Token` on every admin POST/PATCH/PUT/DELETE (logout included). Login: 5 failures per 15 min per IP, then 429; failures take at least 400 ms; unknown email and wrong password give the same message.
  - `npm run create-admin` replaces the single admin row and deletes all sessions (signs out every device).
  - Uploads: magic bytes decide the type (the name and the browser's MIME type are ignored). The original goes to `uploads/<uuid>.<ext>`; derivatives are generated with orientation applied and no metadata, so GPS is stripped. Width and height are stored as displayed (after the EXIF orientation). If any file in a request fails, the request writes no rows and removes every file it wrote.
  - **HEIC limitation:** the prebuilt `sharp` decodes AVIF but not iPhone HEIC (HEVC). HEIC uploads are accepted by type, then refused with a 415 that tells the owner to export JPEG or set the iPhone camera to "Most Compatible". Adding HEIC support would need another dependency (ask first).
  - The Studio uploads one file per request (with the same categories) so it can show progress and keep earlier photos if a later one fails. The API still accepts up to 40 files per request. Category names that are not in the DB yet are sent as `newCategories`.
  - A category that still has photos cannot be deleted (409). Deleting a series keeps its photos (series_id becomes NULL). Slugs are regenerated when a category or series is renamed.
  - The Studio photo form has Alt text and Caption fields and no longer edits aspect ratio (it comes from the file). New uploads are flagged "needs alt text" in the list. The site form edits a currency code (PHP, USD...). Series no longer have their own category field.
  - "Load sample content" is gone from the Studio: demo content is `npm run seed` only. The Data tab has "Download backup" (`GET /api/admin/export`, which excludes the admin table and sessions).
  - `util.saveFile` now downloads with a Blob and a temporary link (the prototype's capability branch is removed).
  - Studio repaints when its last dialog closes, because repaints are skipped while a dialog is open.
- **Phase 4 (done):** booking form to DB, Studio status workflow and notes, optional email. Decisions:
  - Migration `003` adds `reference` (unique, e.g. `Q-261218-587DE3`, shown to the visitor), `alt_date`, `hours`, `images`, `usage`, `travel`, `consent_at` to `inquiries`. The IP address is not stored.
  - Shared rules: `validateInquiry` and `BUDGETS` moved to `public/js/inquiry-rules.js` (pure). The server runs the same function after a zod shape check with length caps, using the saved rate card (or the sample one until the site is set up) and "today" minus one day so visitors in time zones ahead of UTC are not refused. A 400 includes `field` and `fields` so the form can point at the field.
  - One-line fields (name, email, phone, location) refuse line breaks and control characters.
  - Rate limit: 5 accepted enquiries per hour per IP (`skipFailedRequests`), so a visitor correcting a rejected field is not locked out. Honeypot field `website` (off-screen, `aria-hidden`, `tabindex=-1`): if filled, the server answers 201 with a fake reference and stores and emails nothing.
  - Email: `server/mail.js` (nodemailer) is a no-op unless `SMTP_HOST` is set. It sends to `NOTIFY_EMAIL`, or the site email, with Reply-To set to the client. Sending happens after the response; a mail failure is logged and never loses the enquiry. New env vars: `SMTP_SECURE` (defaults from port 465), `SMTP_FROM`.
  - Admin: `GET /api/admin/inquiries?status=` and `PATCH /api/admin/inquiries/:id` (`status`, `adminNotes`). No delete endpoint (the brief does not list one).
  - Studio cards show the reference, a private Notes box with "Save notes", and a "Reply by email" mailto link.
  - Fixed a prototype bug: when a field error cleared on blur, the form jumped up during the click, so the next click (consent box, Send) could miss. Error lines now reserve their height in `.inq`.
- **Phase 5 (done):** saved plans in the DB, reference photos, quote from enquiry, no prototype runtime. Decisions:
  - Migration `004` adds `output_json` (the engine's structured output, for JSON export) and `updated_at` to `shoot_plans`.
  - `GET/POST/DELETE /api/admin/plans`. POST always creates a plan (the brief lists no update). Up to 12 `photoIds`; ids of photos that no longer exist are dropped on save and on read. `/api/admin` accepts JSON bodies up to 1 MB (the rest of `/api` stays at 100 KB).
  - Signed in: plans go to the DB and show on every device. Visitors: plans stay in their browser (`localStorage`), as in the prototype. After signing in, the Assistant offers "Move to my account" for plans saved in that browser.
  - Saved Markdown includes the reference-photo list. Each saved plan has Open (restores inputs and reference photos), .md and Delete.
  - Studio enquiry cards list "Saved quotes" (quote plans whose inputs carry that enquiry's id), each opening in the Assistant.
  - "Ask Claude" is replaced by "Copy as prompt" (instruction + output as plain text). No AI calls or keys in the browser. `util.cap` and the `window.claude` hot-reload code in `main.js` are removed.
  - `test/engine.test.js` written from scratch (quote math, gear checks, planner, captions); the prototype had no engine tests.
- Notes found while porting: `assistant-ui.js` sets `innerHTML` for the engine's SVG diagram (engine output, not user data; review when touching it). On a 390px phone the top nav overflows and "Inquire" is off-screen; fix in Phase 6. `index.html` `<title>` still says "Photographer portfolio and assistant", and the brand link reads "Ines Calloway" until the script runs.
- **Showcase only, then gallery layout (after Phase 5, branch `galleries-showcase`):** a first attempt to simplify by switching features off with flags, then a category cover grid with justified rows. Both were replaced by the simple site (section 0).
- **Simple site, step 1 (branch `simple-site`):** migration 005 (albums, featured order). New public front end: `index.html`, `css/site.css`, `js/util.js` (h, api, photoImg), `js/site.js` (router, header, footer), `js/home.js`, `js/gallery.js`, `js/lightbox.js`. New admin: `admin.html`, `css/admin.css`, `js/admin.js`. The server serves `/gallery` and `/gallery/:slug` with `index.html`, `/admin` with `admin.html`, and other page addresses with `index.html` and status 404. Removed: the old front end, the gear, enquiry and plan routes, `server/mail.js`, `nodemailer`, and their tests. The SMTP variables in `config.js` are still accepted but unused. Tests use a small fixture (`seedRows` in `test/helpers.js`) instead of the demo seed; the 2 Windows-only test failures are fixed. 56 tests pass.

- **Simple site, step 2:** migration 006 (`pages`, `site.phone`), `public/js/pages.js` (About, Contact, plain-text paragraphs), phone menu, the admin's About & Contact tab and photo picker, `PATCH /api/admin/site`. 59 tests pass.
- **Simple site, step 3:** migration 007, `server/content.js` (stories, awards, public and admin routes), `GET /api/menu`, `public/js/stories.js` (Stories list, one story, Awards), the admin's Stories editor (`pickPhotos` picks several photos in order) and Awards & features tab. Menu breakpoint moved to 900px. 63 tests pass.
- **Photo loader and sample copy:** `npm run import-photos -- <folder> [--album "Title"] [--category "Name"] [--match text] [--manifest file.json] [--append]` (`server/import-photos.js`) adds a folder of photos through the upload pipeline; a manifest sets titles, albums (in order, with covers), categories and the slideshow. It refuses a database that already has photos unless `--append`. The owner's 49 sample photos were loaded with the manifest in `data/sample/manifest.json`; since 19 Dec 2026 that copy is the one development database in `data/` (owner's decision: one database in development, port 3000; the earlier one is in `data/old-dev-2026-12-19/`). RAW files (.CR3, .DNG) are skipped. 65 tests pass.
- **Gallery like icc.dualcrest.com:** `public/js/gallery.js` and its styles rebuilt to match the owner's site; `exposure()` in `util.js`; `body.is-over` lays the header over the photos on home, gallery and album pages.
- **Housekeeping and Phase 6 polish (branch `polish`, then `main`):** HANDOFF.md rewritten; `simple-site` fast-forwarded into `main`. Page heads and link previews, sitemap.xml and robots.txt (`server/meta.js`); self-hosted fonts; contrast and tap-target fixes. No Lighthouse run (not installed); checks were done in the browser by script. 67 tests pass.
- **Name, icons, loader, photo protection, accounts:** header renamed to A. Sungahid Photography; icon social links; shutter loader; served copies capped at 2048px and watermarked, `npm run rebuild-media`; migration 008 (`users`, `photos.media_rev`); Admin link in the header outside production. 70 tests pass.
- **Upload details, map, suggestions:** detail cards while uploading, migration 009 (photo locations), `server/maps.js` (tile pass-through, place search), `/map` with category filter, `server/ai.js` (Gemini suggestions), Leaflet added. Checked in the browser on a temporary copy with a placeholder map key (pins, grouping, filter, upload with GPS, picker); with the real keys (19 Dec): tiles, place search, short place names and Gemini suggestions work. 78 tests pass.
- **Contests, dates, map layer:** migration 010 (`contests`, `settings`), `server/contests.js`, `server/contests-md.js`, `content/contests.md`, the admin's Contests tab; date pickers visible on the dark admin, year lists; the map kept in its own layer so the menu and viewer stay on top. Find contests tested live: Google's free plan refuses search (429). OpenAI fallback for suggestions and contest search (`server/llm.js`), tested with simulated answers only (no OpenAI key yet). 85 tests pass.
- **Gallery by category:** migration 012, the Albums | Categories switch, category pages, covers, page heads and sitemap entries. Checked in the browser on a temporary copy (desktop, phone, admin cover choice). 90 tests pass.
- **Motion and feedback:** `motion.js`, `motion.css`, the viewer's bigger view, the admin's own question box. Checked in the browser on a temporary copy, with motion forced on for the animations. 90 tests pass.
- **Map pins:** thumbnail pins that group and separate with the zoom, like the owner's camera club site. The development database has made-up locations on all photos to preview the page (`node data/dummy-locations.mjs undo` removes them; do it before launch).

## 15. Open questions for the owner

Ask before building the affected parts:
1. Currency and real rate card (the prototype uses placeholder USD figures).
2. Which niches to feature first, and the starting category list (Wildlife, Portraits, Editorial, Commercial, Landscape are placeholders).
3. Real contact email and whether inquiries should also be emailed (needs SMTP, e.g. a Gmail app password or a transactional provider).
4. Domain name.
5. Client proofing galleries or print sales later? If so, they are a Phase 8+ feature and not part of this scope.
6. Custom domain email, analytics (privacy-friendly such as Plausible is preferred), and a cookie notice.
