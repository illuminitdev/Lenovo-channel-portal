-- Campaign assets can be a file, a link (URL) or pasted text. Links and text have no stored file.

ALTER TABLE campaign_files ADD COLUMN IF NOT EXISTS format TEXT NOT NULL DEFAULT 'file';
ALTER TABLE campaign_files DROP CONSTRAINT IF EXISTS campaign_files_format_check;
ALTER TABLE campaign_files ADD CONSTRAINT campaign_files_format_check CHECK (format IN ('file', 'link', 'text'));
ALTER TABLE campaign_files ADD COLUMN IF NOT EXISTS url TEXT;
ALTER TABLE campaign_files ADD COLUMN IF NOT EXISTS body TEXT;
