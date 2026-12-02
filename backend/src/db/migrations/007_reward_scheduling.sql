-- Add scheduling and completion tracking to reward redemptions (points_entries).

ALTER TABLE points_entries ADD COLUMN IF NOT EXISTS scheduled_date TEXT;
ALTER TABLE points_entries ADD COLUMN IF NOT EXISTS meeting_link TEXT;
ALTER TABLE points_entries ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
