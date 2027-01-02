-- Track when a design row was last saved, so saves are upserts over time.
ALTER TABLE designs ADD COLUMN updated_at INTEGER;
