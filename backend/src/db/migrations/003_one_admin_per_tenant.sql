-- Enforce at most one Tenant Admin (role = 'ADMIN') per tenant workspace.
CREATE UNIQUE INDEX IF NOT EXISTS users_one_admin_per_tenant_idx
  ON users (tenant_id)
  WHERE role = 'ADMIN' AND tenant_id IS NOT NULL;
