/**
 * Creates (or resets) the platform admin account without touching other data.
 * Usage: npm run admin:create   (optional env: ADMIN_EMAIL, ADMIN_PASSWORD)
 */
import bcrypt from 'bcryptjs';
import { db } from './index';
import { migrate } from './migrate';

const email = (process.env.ADMIN_EMAIL || 'admin@lenovo.com').toLowerCase();
const password = process.env.ADMIN_PASSWORD || 'lenovo@2026';
const role = process.env.ADMIN_ROLE === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'ADMIN';
const name = role === 'SUPER_ADMIN' ? 'Super admin' : 'Lenovo admin';

async function main() {
  await migrate(false);
  await db.run(
    `INSERT INTO tenants (name, slug, status) VALUES ('Lenovo', 'lenovo', 'Active')
     ON CONFLICT (slug) DO NOTHING`,
  );
  await db.run(
    `INSERT INTO users (email, password_hash, name, role, tenant_id) VALUES ($1, $2, $3, $4, NULL)
     ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash, role = EXCLUDED.role, active = true, partner_id = NULL, tenant_id = NULL`,
    [email, await bcrypt.hash(password, 10), name, role],
  );
  console.log(`${name} ready: ${email}`);
}

main()
  .then(() => db.close())
  .catch(async (e) => {
    console.error(e);
    await db.close();
    process.exit(1);
  });
