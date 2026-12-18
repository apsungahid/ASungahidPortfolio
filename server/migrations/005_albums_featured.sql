-- Simple site: series become albums (each with a cover photo), and the Work-page "hero" flag
-- becomes "featured" with its own order for the home-page slideshow.
ALTER TABLE series RENAME TO albums;
ALTER TABLE albums ADD COLUMN cover_photo_id INTEGER REFERENCES photos(id) ON DELETE SET NULL;
ALTER TABLE photos RENAME COLUMN series_id TO album_id;
ALTER TABLE photos RENAME COLUMN hero TO featured;
ALTER TABLE photos ADD COLUMN featured_order INTEGER NOT NULL DEFAULT 0;
DROP INDEX IF EXISTS idx_photos_series;
CREATE INDEX idx_photos_album ON photos(album_id);
CREATE INDEX idx_photos_featured ON photos(featured, featured_order);
