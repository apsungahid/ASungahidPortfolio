-- Booking form details the Studio and the quote tool need as structured values.
ALTER TABLE inquiries ADD COLUMN reference TEXT;
ALTER TABLE inquiries ADD COLUMN alt_date TEXT;
ALTER TABLE inquiries ADD COLUMN hours INTEGER;
ALTER TABLE inquiries ADD COLUMN images INTEGER;
ALTER TABLE inquiries ADD COLUMN usage TEXT;
ALTER TABLE inquiries ADD COLUMN travel TEXT;
ALTER TABLE inquiries ADD COLUMN consent_at TEXT;
CREATE UNIQUE INDEX idx_inquiries_reference ON inquiries(reference);
