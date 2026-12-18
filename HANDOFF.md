# Handoff: Apsungahid Stories portfolio (updated 18 Dec 2026)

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
npm test                      # expect 67 passing
```

- `npm start` rather than `npm run dev`: watch mode restarts the server whenever a file changes.
- Only one copy can use port 3000. If a second copy starts, it says the port is in use and stops.
- `.env` and `data/` (database and photos) are git-ignored and never go to GitHub.
- Forgotten password: run `npm run create-admin` again (it replaces the account and signs out every device).

## The site

| Address | What it shows |
|---|---|
| `/` | Full-screen slideshow of the featured photos: a new photo every 10 s, slow zoom and crossfade |
| `/gallery` | Album panels, laid out like icc.dualcrest.com/gallery |
| `/gallery/<album>` | Banner, a row of all albums, photos at their own shape, full-screen viewer |
| `/stories`, `/stories/<story>` | Photo essays (text and photos in order) |
| `/awards` | Awards, exhibitions, publications and features by year |
| `/about`, `/contact` | Edited in the admin; shown in the menu once saved |
| `/admin` | Sign in, then: Home slideshow, Albums, Photos, Categories, Stories, Awards & features, About & Contact, Site details |

Each page address has its own title, description and link preview (photo) when shared; `/sitemap.xml` and `/robots.txt` are generated. Fonts are self-hosted.

The menu only shows Stories, Awards, About and Contact once they have content. The footer has a
small "Admin" link.

## Photos

- Upload in the admin (JPEG, PNG, WebP, AVIF; 25 MB per file). Originals stay private in `data/uploads/`; resized copies are made without cropping and without GPS or other camera metadata.
- Camera details (camera, lens, aperture, shutter, ISO) are read from the photo; the album page and viewer show the exposure.
- "Always show the whole photo" stops a photo from ever being cropped or zoomed.
- **iPhone HEIC photos can't be processed** (the image library's standard build can't decode them). Set the iPhone to Settings › Camera › Formats › Most Compatible, or export as JPEG.
- RAW files (.CR3, .DNG) can't be uploaded; export them to JPEG first.
- **Loading a whole folder:** `npm run import-photos -- <folder> [--album "Title"] [--category "Name"] [--match text] [--manifest file.json] [--append]`. A manifest file sets titles, albums and covers, categories and the slideshow (see the top of `server/import-photos.js`).

## Sample copy

`data/sample` holds a separate copy of the site with 49 of the owner's sample photos in 6 albums
(on this PC only). It uses the same admin login. Run it next to the real site with:

```
$env:DATA_DIR='data/sample'; $env:PORT='3011'; npm start     # PowerShell
DATA_DIR=data/sample PORT=3011 npm start                      # bash
```

## Other commands

- `npm run seed`: generated placeholder pictures in 5 albums (demo only). `-- --reset` deletes the site, albums, categories and photos, including real uploads. Never run it on the real database.
- `npm run migrate`: apply database changes (also done on every start).
- Admin › backup download: the whole database as JSON (never includes the password).

## To do

1. **Real content:** sign in at `/admin` and add the real photos, albums, slideshow, About, Contact (the contact details are still demo ones) and site name.
2. **Go online (Phase 7):** a domain name, a DigitalOcean Droplet with Caddy (HTTPS) and systemd, its own `SESSION_SECRET`, nightly backups and a restore test. See `CLAUDE.md` section 11.

### Questions for the owner
1. Domain name.
2. Analytics (Plausible preferred) and whether a cookie notice is needed.
3. Client proofing galleries or print sales later? (Out of scope for now.)
