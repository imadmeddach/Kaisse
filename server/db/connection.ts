import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getJwtSecret } from '../utils/crypto.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function resolveDbPath(): string {
  if (process.env.KAISS_DB_PATH) {
    return process.env.KAISS_DB_PATH;
  }
  if (process.env.NODE_ENV === 'production' && process.platform === 'win32') {
    return 'C:\\ProgramData\\Kaiss\\kaiss.db';
  }
  return path.resolve(process.cwd(), 'kaiss-dev.db');
}

export function openDatabase(customPath?: string): DatabaseSync {
  const dbPath = customPath ?? resolveDbPath();
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    getJwtSecret(dir);
  }

  const db = new DatabaseSync(dbPath);
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');
  db.exec(schemaSql);

  // Safe migration for existing databases
  const cols = db.prepare(`PRAGMA table_info(store_settings)`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === 'direct_checkout')) {
    db.exec(`ALTER TABLE store_settings ADD COLUMN direct_checkout INTEGER NOT NULL DEFAULT 0`);
  }
  if (!cols.some((c) => c.name === 'cashier_can_add_charges')) {
    db.exec(`ALTER TABLE store_settings ADD COLUMN cashier_can_add_charges INTEGER NOT NULL DEFAULT 0`);
  }

  const shiftCols = db.prepare(`PRAGMA table_info(shifts)`).all() as Array<{ name: string }>;
  if (!shiftCols.some((c) => c.name === 'close_type')) {
    db.exec(`ALTER TABLE shifts ADD COLUMN close_type TEXT NOT NULL DEFAULT 'cloture'`);
  }

  return db;
}
