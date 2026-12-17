-- Scope campaign_kits per workspace (tenant_id) so each Customer Admin manages its own campaign library.

ALTER TABLE campaign_kits ADD COLUMN IF NOT EXISTS tenant_id INTEGER REFERENCES tenants(id);

UPDATE campaign_kits
   SET tenant_id = (SELECT id FROM tenants ORDER BY id LIMIT 1)
 WHERE tenant_id IS NULL;

ALTER TABLE campaign_kits DROP CONSTRAINT IF EXISTS campaign_kits_slug_key;
CREATE UNIQUE INDEX IF NOT EXISTS campaign_kits_tenant_slug_idx ON campaign_kits (tenant_id, slug);
