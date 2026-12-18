-- Saved assistant plans: keep the structured output (for JSON export) and when it last changed.
ALTER TABLE shoot_plans ADD COLUMN output_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE shoot_plans ADD COLUMN updated_at TEXT;
UPDATE shoot_plans SET updated_at = created_at WHERE updated_at IS NULL;
CREATE INDEX idx_plans_created ON shoot_plans(created_at);
