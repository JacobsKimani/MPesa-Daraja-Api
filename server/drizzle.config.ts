import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

// Neon migrations must run over the direct (unpooled) connection string, not PgBouncer (-pooler).
const migrationUrl = process.env['DIRECT_DATABASE_URL']?.trim() || process.env['DATABASE_URL']?.trim() || '';

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: migrationUrl,
  },
  verbose: true,
});
