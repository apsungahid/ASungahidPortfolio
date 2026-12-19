-- Where a photo was taken. lat/lng: the location the owner chose (shown on the public Map page,
-- rounded to about 1 km). gps_lat/gps_lng: the GPS position stored in the photo file itself
-- (phones), kept privately as a suggestion. Neither is ever written into the served copies.
ALTER TABLE photos ADD COLUMN lat REAL;
ALTER TABLE photos ADD COLUMN lng REAL;
ALTER TABLE photos ADD COLUMN gps_lat REAL;
ALTER TABLE photos ADD COLUMN gps_lng REAL;
CREATE INDEX idx_photos_located ON photos(lat) WHERE lat IS NOT NULL;
