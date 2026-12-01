/**
 * Creates (or resets) the platform admin account without touching other data.
 * Usage: npm run admin:create   (optional env: ADMIN_EMAIL, ADMIN_PASSWORD)
 */
import bcrypt from 'bcryptjs';
import { db } from './index';
import { migrate } from './migrate';

const email = (process.env.ADMIN_EMAIL || 'admin@lenovo.com').toLowerCase();
const password = process.env.ADMIN_PASSWORD || 'lenovo@2026';

async function main() {
  await migrate(false);
  const tenant = await db.one(
    `INSERT INTO tenants (name, slug, status) VALUES ('Lenovo', 'lenovo', 'Active')
     ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
  );
  await db.run(
    `INSERT INTO users (email, password_hash, name, role, tenant_id) VALUES ($1, $2, 'Tenant admin', 'ADMIN', $3)
     ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = 'ADMIN', active = true, partner_id = NULL, tenant_id = EXCLUDED.tenant_id`,
    [email, await bcrypt.hash(password, 10), tenant.id],
  );
  console.log(`Platform admin ready: ${email}`);
}

main()
  .then(() => db.close())
  .catch(async (e) => {
    console.error(e);
    await db.close();
    process.exit(1);
  });
