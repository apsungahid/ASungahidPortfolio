-- site.location: the "based in" line shown above the name on the Work page.
-- photos.art_json: settings for a generated placeholder image (demo seed only).
-- Real uploads leave art_json NULL and always have a non-empty file.
ALTER TABLE site ADD COLUMN location TEXT;
ALTER TABLE photos ADD COLUMN art_json TEXT;
