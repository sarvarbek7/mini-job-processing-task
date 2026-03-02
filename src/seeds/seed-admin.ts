import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import * as dotenv from 'dotenv';

dotenv.config();

/**
 * Seed script to create an initial ADMIN user.
 *
 * Usage:
 *   npx ts-node src/seeds/seed-admin.ts
 */
async function seed() {
  const dataSource = new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    username: process.env.DB_USERNAME || 'postgres',
    password: process.env.DB_PASSWORD || 'root',
    database: process.env.DB_NAME || 'job_platform',
    synchronize: false,
  });

  await dataSource.initialize();
  console.log('Database connected');

  const adminEmail = 'admin@example.com';
  const adminPassword = 'admin123';
  const passwordHash = await bcrypt.hash(adminPassword, 10);

  // Check if admin exists
  const existing = await dataSource.query(
    'SELECT id FROM users WHERE email = $1',
    [adminEmail],
  );

  if (existing.length > 0) {
    console.log(`Admin user already exists: ${adminEmail}`);
  } else {
    await dataSource.query(
      `INSERT INTO users (email, password_hash, role, is_active)
       VALUES ($1, $2, 'ADMIN', true)`,
      [adminEmail, passwordHash],
    );
    console.log(`Admin user created: ${adminEmail} / ${adminPassword}`);
  }

  await dataSource.destroy();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
