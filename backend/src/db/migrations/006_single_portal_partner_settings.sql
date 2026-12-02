-- Consolidate into single portal (default tenant) and support per-organisation settings.

UPDATE users SET tenant_id = (SELECT id FROM tenants ORDER BY id LIMIT 1) WHERE role IN ('PARTNER', 'REVIEWER');
UPDATE partners SET tenant_id = (SELECT id FROM tenants ORDER BY id LIMIT 1);
UPDATE tenant_access_requests SET tenant_id = (SELECT id FROM tenants ORDER BY id LIMIT 1);
UPDATE audit_log SET tenant_id = (SELECT id FROM tenants ORDER BY id LIMIT 1) WHERE tenant_id IS NOT NULL;

ALTER TABLE settings ADD COLUMN IF NOT EXISTS partner_id INTEGER NOT NULL DEFAULT 0;
ALTER TABLE settings DROP CONSTRAINT IF EXISTS settings_pkey;
ALTER TABLE settings ADD PRIMARY KEY (tenant_id, partner_id, key);
