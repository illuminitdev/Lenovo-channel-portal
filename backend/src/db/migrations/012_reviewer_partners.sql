CREATE TABLE IF NOT EXISTS reviewer_partners (
  reviewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  partner_id  INTEGER NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
  PRIMARY KEY (reviewer_id, partner_id)
);

CREATE INDEX IF NOT EXISTS idx_reviewer_partners_partner ON reviewer_partners(partner_id);
