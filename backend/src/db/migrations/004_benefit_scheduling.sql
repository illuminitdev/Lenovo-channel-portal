-- Enforce quarterly benefit limits and add scheduling / completion tracking.

ALTER TABLE benefit_items ADD COLUMN IF NOT EXISTS quarterly_limit INTEGER;

UPDATE benefit_items
SET quarterly_limit = 1
WHERE quarterly_limit IS NULL AND (lower(limit_text) LIKE '%one %' OR lower(name) = 'campaign planning workshop');

UPDATE benefit_items
SET quarterly_limit = 2
WHERE quarterly_limit IS NULL AND (lower(limit_text) LIKE '%two %' OR lower(name) = 'co-marketing content review');

ALTER TABLE benefit_requests ADD COLUMN IF NOT EXISTS quarter TEXT;
ALTER TABLE benefit_requests ADD COLUMN IF NOT EXISTS scheduled_date TEXT;
ALTER TABLE benefit_requests ADD COLUMN IF NOT EXISTS meeting_link TEXT;
ALTER TABLE benefit_requests ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;

UPDATE benefit_requests
SET quarter = to_char(created_at, 'YYYY') || '-Q' || ceil(extract(month FROM created_at) / 3.0)::int
WHERE quarter IS NULL;

ALTER TABLE benefit_requests ALTER COLUMN quarter SET NOT NULL;
