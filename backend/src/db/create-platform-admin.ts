/**
 * Creates (or resets) the platform admin account without touching other data.
 * Usage: tsx src/db/create-platform-admin.ts
 */
import bcrypt from 'bcryptjs';
import { db } from './index';
import { migrate } from './migrate';

const email = (process.env.PLATFORM_ADMIN_EMAIL || 'admin@ushodaya.com').toLowerCase();
const password = process.env.PLATFORM_ADMIN_PASSWORD || 'ushodaya2026!';

async function main() {
  await migrate(false);
  await db.run(
    `INSERT INTO users (email, password_hash, name, role, active, partner_id, tenant_id)
     VALUES ($1, $2, 'Platform admin', 'PLATFORM_ADMIN', true, NULL, NULL)
     ON CONFLICT (email) DO UPDATE
       SET password_hash = EXCLUDED.password_hash,
           role = 'PLATFORM_ADMIN',
           active = true,
           partner_id = NULL,
           tenant_id = NULL`,
    [email, await bcrypt.hash(password, 10)],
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
