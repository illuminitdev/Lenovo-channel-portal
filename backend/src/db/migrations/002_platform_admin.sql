-- Multi-tenant support, Platform Admin role, and Tenant Admin access requests.

CREATE TABLE tenants (
  id         SERIAL PRIMARY KEY,
  name       TEXT NOT NULL,
  slug       TEXT NOT NULL UNIQUE,
  status     TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Suspended')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO tenants (name, slug, status)
VALUES ('Lenovo', 'lenovo', 'Active')
ON CONFLICT (slug) DO NOTHING;

-- Allow PLATFORM_ADMIN role and link tenant-scoped users to a tenant.
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('PARTNER', 'REVIEWER', 'ADMIN', 'PLATFORM_ADMIN'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS tenant_id INTEGER REFERENCES tenants(id);

UPDATE users
SET tenant_id = (SELECT id FROM tenants WHERE slug = 'lenovo')
WHERE tenant_id IS NULL AND role <> 'PLATFORM_ADMIN';

-- Scope partners by tenant and make partner code unique per tenant.
ALTER TABLE partners ADD COLUMN IF NOT EXISTS tenant_id INTEGER REFERENCES tenants(id);
UPDATE partners
SET tenant_id = (SELECT id FROM tenants WHERE slug = 'lenovo')
WHERE tenant_id IS NULL;
ALTER TABLE partners ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE partners DROP CONSTRAINT IF EXISTS partners_code_key;
ALTER TABLE partners ADD CONSTRAINT partners_tenant_code_key UNIQUE (tenant_id, code);
CREATE INDEX IF NOT EXISTS partners_tenant_idx ON partners (tenant_id);

-- Scope audit log entries by tenant (NULL for platform-level events).
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS tenant_id INTEGER REFERENCES tenants(id);
UPDATE audit_log a
SET tenant_id = COALESCE(
  (SELECT u.tenant_id FROM users u WHERE u.id = a.user_id),
  (SELECT id FROM tenants WHERE slug = 'lenovo')
)
WHERE a.tenant_id IS NULL;
CREATE INDEX IF NOT EXISTS audit_tenant_created_idx ON audit_log (tenant_id, created_at DESC);

-- Scope programme settings per tenant.
ALTER TABLE settings ADD COLUMN IF NOT EXISTS tenant_id INTEGER REFERENCES tenants(id);
UPDATE settings
SET tenant_id = (SELECT id FROM tenants WHERE slug = 'lenovo')
WHERE tenant_id IS NULL;
ALTER TABLE settings ALTER COLUMN tenant_id SET NOT NULL;
ALTER TABLE settings DROP CONSTRAINT IF EXISTS settings_pkey;
ALTER TABLE settings ADD PRIMARY KEY (tenant_id, key);

-- Public signup / access requests for new Tenant Admins, reviewed by Platform Admin.
CREATE TABLE tenant_access_requests (
  id            SERIAL PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT NOT NULL,
  company_name  TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  decision_note TEXT,
  decided_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  decided_at    TIMESTAMPTZ,
  tenant_id     INTEGER REFERENCES tenants(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX tenant_access_requests_pending_email_idx
  ON tenant_access_requests (lower(email))
  WHERE status = 'Pending';
CREATE INDEX tenant_access_requests_status_idx ON tenant_access_requests (status, created_at DESC);
