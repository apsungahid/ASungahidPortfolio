# Handoff: A. Sungahid Photography portfolio (updated 19 Dec 2026)

A photography portfolio: a home slideshow, a gallery of albums, stories, awards, About and Contact,
all edited from a private admin page. For every design decision read `CLAUDE.md` (section 0 first:
it overrides the older sections where they differ).

## Where everything is

- **Repository:** https://github.com/apsungahid/ASungahidPortfolio
- **`main`:** the current site (the "simple site"). New work branches off `main`.
- **`phase-5-assistant`:** the first, larger build (Assistant, Gear & Rates, booking form, Studio). Kept for reference only; its database tables are still there, unused.
- **`galleries-showcase`:** an in-between attempt, replaced by the simple site.
- On this PC the project lives in `C:\Users\andre\Documents\ASungahid Portfolio`.

## Run it locally

You need Node.js 22 LTS (24 also works) and Git.

```
git clone https://github.com/apsungahid/ASungahidPortfolio.git "ASungahid Portfolio"
cd "ASungahid Portfolio"
npm install --ignore-scripts  # Windows without Visual Studio build tools: the prebuilt SQLite library is used
copy .env.example .env        # then set SESSION_SECRET (the file says how to generate one)
npm run create-admin          # your email + a password of 12+ characters
npm start                     # http://localhost:3000 ; admin at http://localhost:3000/admin
npm test                      # expect 85 passing
```

- `npm start` rather than `npm run dev`: watch mode restarts the server whenever a file changes.
- Only one copy can use port 3000. If a second copy starts, it says the port is in use and stops.
- `.env` and `data/` (database and photos) are git-ignored and never go to GitHub.
- Admin accounts: `npm run create-admin` lists the accounts that can sign in. Enter an existing email to set a new password (that account is signed out everywhere), or a new email to add another person who can manage the site. To remove an account: `DELETE FROM users WHERE email = '…'` in the database (there is no admin screen for accounts yet). The owner's account is andre.sungahid@gmail.com.
- While not in production (`NODE_ENV` is not `production`), the header shows an amber "Admin" link; online it is hidden and only the quiet footer link remains.

## The site

| Address | What it shows |
|---|---|
| `/` | Full-screen slideshow of the featured photos: a new photo every 10 s, slow zoom and crossfade |
| `/gallery` | Album panels, laid out like icc.dualcrest.com/gallery |
| `/gallery/<album>` | Banner, a row of all albums, photos at their own shape, full-screen viewer |
| `/gallery/categories`, `/gallery/categories/<category>` | The same, by category (the Albums \| Categories switch on the gallery) |
| `/stories`, `/stories/<story>` | Photo essays (text and photos in order) |
| `/awards` | Awards, exhibitions, publications and features by year |
| `/about`, `/contact` | Edited in the admin; shown in the menu once saved |
| `/admin` | Sign in, then: Home slideshow, Albums, Photos, Categories, Stories, Awards & features, About & Contact, Site details |

Each page address has its own title, description and link preview (photo) when shared; `/sitemap.xml` and `/robots.txt` are generated. Fonts are self-hosted.

The menu only shows Stories, Awards, About and Contact once they have content. The footer has a
small "Admin" link.

**Motion:** `public/js/motion.js` and `public/css/motion.css` hold the shared effects (pulse, staged popups, rubber band, loading bar). Things used often, such as tabs and menus, stay instant. With "reduce motion" on, effects fade instead of moving.

## Photos

- Upload in the admin (JPEG, PNG, WebP, AVIF; 25 MB per file). Originals stay private in `data/uploads/` and are never served. Visitors only get web-sized copies (longest side at most 2048px; the JPEG used for link previews at most 1600px), made without cropping and without GPS or other camera metadata.
- **Watermark:** every served copy carries "© <site name>" small at the bottom left, so screenshots keep it. It is drawn into the copies when they are made, so after renaming the site run `npm run rebuild-media` (makes every copy again from the originals, under new file names so browsers don't keep old ones). Right-click "Save image" and dragging are switched off on photos (a deterrent only).
- **On the server (Phase 7):** the watermark uses the system's sans-serif font, so the Droplet needs `apt install fontconfig fonts-dejavu-core`; then run `npm run rebuild-media` once and check a photo.
- Camera details (camera, lens, aperture, shutter, ISO) are read from the photo; the album page and viewer show the exposure.
- "Always show the whole photo" stops a photo from ever being cropped or zoomed.
- **iPhone HEIC photos can't be processed** (the image library's standard build can't decode them). Set the iPhone to Settings › Camera › Formats › Most Compatible, or export as JPEG.
- RAW files (.CR3, .DNG) can't be uploaded; export them to JPEG first.
- **Loading a whole folder:** `npm run import-photos -- <folder> [--album "Title"] [--category "Name"] [--match text] [--manifest file.json] [--append]`. A manifest file sets titles, albums and covers, categories and the slideshow (see the top of `server/import-photos.js`).

## Development data

There is one development database, in `data/` (on this PC only): 49 of the owner's sample photos in 6 albums, loaded from
`C:\Users\andre\Documents\ASungahid Portfolio Docs` with the manifest in `data/sample/manifest.json`. `npm run dev` or
`npm start` serves it at http://localhost:3000. The earlier development database (1 test photo) is kept in
`data/old-dev-2026-12-19/` and can be deleted once it is not needed.

## Map and suggested words (optional keys in .env)

- **Map:** create a free MapTiler account at https://cloud.maptiler.com, copy a key from Account › API keys, and put it in `.env` as `MAPTILER_KEY=…`, then restart. The key stays on the server (visitors get the map through `/api/tiles`). In MapTiler you can also limit the key to your own server. The Map page appears once at least one photo has a location.
- **Locations:** when you upload, a phone photo's GPS is filled in as its position ("please check"); you can also search or click on a map ("Pick on map"). Visitors only see positions rounded to about 1 km. "Remove from map" takes a photo off the map.
- **Suggest title & text:** get a free key at https://aistudio.google.com/apikey (sign in with a Google account, "Create API key") and put it in `.env` as `GEMINI_API_KEY=…`, then restart. Each photo then has a "Suggest title & text" button (with an optional hint such as the bird's name). It fills in the fields for you to check; nothing is saved until you save. The free tier has daily limits, and Google may use what is sent (a small copy of the photo and the hint) to improve its products. If Google retires the default model, set `GEMINI_MODEL` to a current one.

## Photo contests (admin › Contests)

A private list of contests you can enter, with deadlines, fees and your own status and notes. To add contests:

1. **Research prompt (.md):** downloads a ready-made prompt (your rules, the contests already on your list, the exact format). Paste it into Claude or ChatGPT with web search on, then save its answer as a .md file (or copy it).
2. **Import Markdown:** choose that file or paste the text; tick the contests to add.
3. **content/contests.md** in the project: contests written there are added or updated each time the site starts (for example after a deploy). The file explains the format.
4. **Find contests:** asks Google's AI to search the web. Google's free plan does not include web search, so this needs billing turned on for your Gemini key in Google AI Studio (then 5,000 searches a month are free; a weekly search costs nothing).

Imports never change your status, result or notes, and never delete anything.

## ChatGPT as a fallback AI

Suggested words and Find contests ask Gemini first; if Gemini fails (no credit, limit reached, busy), they ask OpenAI (ChatGPT's API). To turn it on:

1. Sign in at platform.openai.com (the ChatGPT Plus subscription does not pay for this; it is separate).
2. Settings › Billing: add prepaid credit (about $5 lasts a long time here) and, if you like, turn off auto-recharge.
3. API keys › Create new secret key, then put it in `.env` as `OPENAI_API_KEY=...` and restart the site.
4. Optional: `AI_ORDER=openai,gemini` asks ChatGPT first; `OPENAI_MODEL` / `OPENAI_SEARCH_MODEL` change the model (default gpt-6-luna).

## Other commands

- `npm run seed`: generated placeholder pictures in 5 albums (demo only). `-- --reset` deletes the site, albums, categories and photos, including real uploads. Never run it on the real database.
- `npm run migrate`: apply database changes (also done on every start).
- `npm run rebuild-media`: remake every photo's served copies (size limits, watermark).
- Admin › backup download: the whole database as JSON (never includes the password).

## To do

1. **Real content:** sign in at `/admin` and add the real photos, albums, slideshow, About, Contact (the contact details are still demo ones) and site name (now "A. Sungahid Photography").
2. **Go online (Phase 7):** a domain name, a DigitalOcean Droplet with Caddy (HTTPS) and systemd, its own `SESSION_SECRET`, nightly backups and a restore test. See `CLAUDE.md` section 11.

### Questions for the owner
1. Domain name.
2. Analytics (Plausible preferred) and whether a cookie notice is needed.
3. Client proofing galleries or print sales later? (Out of scope for now.)
