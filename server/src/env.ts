import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(SERVER_ROOT, '..');

dotenv.config({ path: path.resolve(SERVER_ROOT, '.env'), quiet: true });
dotenv.config({ path: path.resolve(REPO_ROOT, '.env'), quiet: true });
