import { DataSource } from 'typeorm';
import * as dotenv from 'dotenv';

dotenv.config();

/**
 * TypeORM CLI datasource for running migrations.
 * Usage: npx typeorm-ts-node-commonjs migration:run -d src/typeorm-cli.config.ts
 *
 * Note: entities are NOT loaded here (not needed for migration:run).
 */
export default new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432', 10),
  username: process.env.DB_USERNAME || 'postgres',
  password: process.env.DB_PASSWORD || 'root',
  database: process.env.DB_NAME || 'job_platform',
  migrations: ['src/migrations/*.ts'],
  synchronize: false,
});
