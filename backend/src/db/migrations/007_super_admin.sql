-- Add SUPER_ADMIN role so a Super Admin can create and manage Lenovo Admin accounts.

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('PARTNER', 'REVIEWER', 'ADMIN', 'SUPER_ADMIN'));
