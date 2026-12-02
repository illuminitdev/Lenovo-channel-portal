-- Allow archiving campaign library kits without breaking historical funding requests.

ALTER TABLE campaign_kits ADD COLUMN IF NOT EXISTS archived BOOLEAN NOT NULL DEFAULT false;
