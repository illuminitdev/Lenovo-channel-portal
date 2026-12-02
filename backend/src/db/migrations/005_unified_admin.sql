-- Unified Lenovo Admin (ADMIN) managing multiple workspaces, partners, reviewers, and access requests.

DROP INDEX IF EXISTS users_one_admin_per_tenant_idx;

UPDATE users SET role = 'ADMIN', tenant_id = NULL WHERE role IN ('PLATFORM_ADMIN', 'ADMIN');

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('PARTNER', 'REVIEWER', 'ADMIN'));

ALTER TABLE tenant_access_requests
  ADD COLUMN IF NOT EXISTS requested_role TEXT NOT NULL DEFAULT 'PARTNER' CHECK (requested_role IN ('PARTNER', 'REVIEWER'));

ALTER TABLE tenant_access_requests
  ALTER COLUMN company_name DROP NOT NULL;

UPDATE tenant_access_requests
SET tenant_id = (SELECT id FROM tenants WHERE slug = 'lenovo')
WHERE tenant_id IS NULL;
