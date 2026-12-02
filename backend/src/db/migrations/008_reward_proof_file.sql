-- Allow attaching an optional proof file to Earn points submissions.

ALTER TABLE points_entries ADD COLUMN IF NOT EXISTS proof_file_name TEXT;
ALTER TABLE points_entries ADD COLUMN IF NOT EXISTS proof_stored_as TEXT;
ALTER TABLE points_entries ADD COLUMN IF NOT EXISTS proof_mime TEXT;
