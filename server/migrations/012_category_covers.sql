-- A chosen cover photo per category (the Categories view of the gallery).
-- NULL: a photo of the category is picked automatically.
ALTER TABLE categories ADD COLUMN cover_photo_id INTEGER REFERENCES photos(id) ON DELETE SET NULL;
