import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Pool as NeonPool, neonConfig } from '@neondatabase/serverless';
import { and, desc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/neon-serverless';
import ws from 'ws';
import * as schema from './schema.ts';

neonConfig.webSocketConstructor = ws;

export type DarajaEnvironment = 'sandbox' | 'production';
export type UserRole = 'admin' | 'operator';
export type TxCategory = 'STK_PUSH' | 'C2B' | 'B2C';
export type TxStatus = 'PENDING' | 'COMPLETED' | 'FAILED' | 'TIMEOUT' | 'REVERSED';
export type AutoQueryStatus =
  | 'IDLE'
  | 'SCHEDULED'
  | 'QUERYING'
  | 'COMPLETED_TERMINAL'
  | 'COMPLETED_BY_CALLBACK'
  | 'EXHAUSTED'
  | 'CANCELLED'
  | 'STOPPED_ERROR';
export type HakikishaType = 'C2B_ACCOUNT' | 'B2C_RECIPIENT';
export type ApiDomain =
  | 'OAUTH'
  | 'STK'
  | 'STK_QUERY'
  | 'C2B'
  | 'B2C'
  | 'PULL'
  | 'BALANCE'
  | 'REVERSAL'
  | 'BILL_MANAGER'
  | 'WEBHOOK';

export interface UserRecord {
  id: number;
  email: string;
  displayName: string;
  passwordHash: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SafeUserRecord {
  id: number;
  email: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface UserSessionRecord {
  id: number;
  userId: number;
  tokenId: string;
  ipAddress: string | null;
  userAgent: string | null;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface MpesaTransactionRecord {
  id: number;
  userId: number | null;
  txCategory: TxCategory;
  environment: DarajaEnvironment;
  merchantRequestId: string | null;
  checkoutRequestId: string | null;
  conversationId: string | null;
  originatorConversationId: string | null;
  mpesaReceiptNumber: string | null;
  phoneNumber: string;
  shortcode: string;
  accountReference: string | null;
  commandId: string | null;
  amount: string;
  status: TxStatus;
  hakikishaVerified: boolean;
  hakikishaAccountName: string | null;
  resultCode: string | null;
  resultDesc: string | null;
  rawRequest: unknown;
  rawCallback: unknown;
  transTime: string | null;
  autoQueryEnabled: boolean;
  autoQueryIntervalSec: number;
  autoQueryRetries: number;
  autoQueryMaxRetries: number;
  autoQueryStatus: AutoQueryStatus;
  autoQueryNextRunAt: string | null;
  autoQueryLastAttemptAt: string | null;
  autoQueryLastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface HakikishaRecord {
  id: number;
  lookupType: HakikishaType;
  identifier: string;
  registeredName: string;
  isActive: boolean;
  lastVerifiedAt: string | null;
  createdAt: string;
}

export interface PullReconciliationRecord {
  id: number;
  userId: number | null;
  environment: DarajaEnvironment;
  shortcode: string;
  startDate: string;
  endDate: string;
  totalPulled: number;
  matchedCount: number;
  recoveredCount: number;
  discrepancyCount: number;
  pulledPayload: unknown;
  status: 'RUNNING' | 'COMPLETED' | 'FAILED' | 'NO_RECORDS';
  createdAt: string;
}

export interface AccountBalanceRecord {
  id: number;
  userId: number | null;
  environment: DarajaEnvironment;
  shortcode: string;
  conversationId: string | null;
  originatorConversationId: string | null;
  workingBalance: string | null;
  utilityBalance: string | null;
  chargesPaidBalance: string | null;
  merchantAccountBalance: string | null;
  rawResult: unknown;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  queriedAt: string;
}

export interface ReversalRecord {
  id: number;
  userId: number | null;
  environment: DarajaEnvironment;
  transactionId: string;
  amount: string;
  receiverParty: string;
  remarks: string;
  conversationId: string | null;
  originatorConversationId: string | null;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  resultCode: string | null;
  resultDesc: string | null;
  rawCallback: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface BillManagerInvoiceRecord {
  id: number;
  userId: number | null;
  environment: DarajaEnvironment;
  externalReference: string;
  invoiceName: string;
  billedFullName: string;
  billedPhoneNumber: string;
  billedPeriod: string;
  accountReference: string;
  dueDate: string;
  amount: string;
  items: unknown;
  status: 'ISSUED' | 'PAID' | 'CANCELLED' | 'FAILED';
  mpesaReceiptNumber: string | null;
  paidAt: string | null;
  rawResponse: unknown;
  createdAt: string;
}

export interface DarajaErrorLogRecord {
  id: number;
  environment: DarajaEnvironment;
  apiDomain: ApiDomain;
  errorCode: string | null;
  errorMessage: string;
  httpStatus: number | null;
  correlationId: string | null;
  requestPayload: unknown;
  responsePayload: unknown;
  resolved: boolean;
  createdAt: string;
}

export interface DarajaSettingsRecord {
  id: number;
  environment: DarajaEnvironment;
  shortcode: string | null;
  consumerKeyEnc: string | null;
  consumerSecretEnc: string | null;
  passkeyEnc: string | null;
  initiatorName: string | null;
  securityCredentialEnc: string | null;
  initiatorPasswordEnc: string | null;
  certPem: string | null;
  billManagerKeyEnc: string | null;
  callbackBaseUrl: string | null;
  updatedBy: number | null;
  updatedAt: string;
}

const isPostgresConfigured = (): boolean => Boolean(process.env['DATABASE_URL']?.trim());

let pgPool: NeonPool | null = null;
let pgDb: ReturnType<typeof drizzle<typeof schema>> | null = null;
let pgInitPromise: Promise<void> | null = null;

let sqliteDb: DatabaseSync | null = null;

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  return val;
}

function safeJsonParse(val: unknown): unknown {
  if (typeof val !== 'string') return val ?? null;
  try {
    return JSON.parse(val);
  } catch {
    return val;
  }
}

async function getPg() {
  if (!pgPool || !pgDb) {
    const conn = process.env['DATABASE_URL']!.trim();
    pgPool = new NeonPool({
      connectionString: conn,
      max: 10,
      connectionTimeoutMillis: 15000,
    });
    pgPool.on('error', (err: unknown) => {
      console.error('Idle Neon PostgreSQL pool error:', err);
    });
    pgDb = drizzle(pgPool, { schema });
  }
  if (!pgInitPromise) {
    pgInitPromise = (async () => {
      const directConn = process.env['DIRECT_DATABASE_URL']?.trim();
      const ddlPool = directConn
        ? new NeonPool({ connectionString: directConn, max: 1, connectionTimeoutMillis: 15000 })
        : pgPool!;
      try {
        await ddlPool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'operator',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        last_login_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS user_sessions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_id TEXT NOT NULL UNIQUE,
        ip_address TEXT,
        user_agent TEXT,
        expires_at TIMESTAMP NOT NULL,
        revoked_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS mpesa_transactions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        tx_category TEXT NOT NULL,
        environment TEXT NOT NULL DEFAULT 'sandbox',
        merchant_request_id TEXT,
        checkout_request_id TEXT UNIQUE,
        conversation_id TEXT,
        originator_conversation_id TEXT UNIQUE,
        mpesa_receipt_number TEXT UNIQUE,
        phone_number TEXT NOT NULL,
        shortcode TEXT NOT NULL,
        account_reference TEXT,
        command_id TEXT,
        amount NUMERIC(14,2) NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        hakikisha_verified BOOLEAN NOT NULL DEFAULT FALSE,
        hakikisha_account_name TEXT,
        result_code TEXT,
        result_desc TEXT,
        raw_request JSONB,
        raw_callback JSONB,
        trans_time TEXT,
        auto_query_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        auto_query_interval_sec INTEGER NOT NULL DEFAULT 10,
        auto_query_retries INTEGER NOT NULL DEFAULT 0,
        auto_query_max_retries INTEGER NOT NULL DEFAULT 3,
        auto_query_status TEXT NOT NULL DEFAULT 'IDLE',
        auto_query_next_run_at TIMESTAMP,
        auto_query_last_attempt_at TIMESTAMP,
        auto_query_last_error TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      ALTER TABLE mpesa_transactions ADD COLUMN IF NOT EXISTS auto_query_enabled BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE mpesa_transactions ADD COLUMN IF NOT EXISTS auto_query_interval_sec INTEGER NOT NULL DEFAULT 10;
      ALTER TABLE mpesa_transactions ADD COLUMN IF NOT EXISTS auto_query_retries INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE mpesa_transactions ADD COLUMN IF NOT EXISTS auto_query_max_retries INTEGER NOT NULL DEFAULT 3;
      ALTER TABLE mpesa_transactions ADD COLUMN IF NOT EXISTS auto_query_status TEXT NOT NULL DEFAULT 'IDLE';
      ALTER TABLE mpesa_transactions ADD COLUMN IF NOT EXISTS auto_query_next_run_at TIMESTAMP;
      ALTER TABLE mpesa_transactions ADD COLUMN IF NOT EXISTS auto_query_last_attempt_at TIMESTAMP;
      ALTER TABLE mpesa_transactions ADD COLUMN IF NOT EXISTS auto_query_last_error TEXT;
      CREATE TABLE IF NOT EXISTS hakikisha_registry (
        id SERIAL PRIMARY KEY,
        lookup_type TEXT NOT NULL,
        identifier TEXT NOT NULL,
        registered_name TEXT NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        last_verified_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS hakikisha_type_identifier_idx ON hakikisha_registry(lookup_type, identifier);
      CREATE TABLE IF NOT EXISTS pull_reconciliations (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        environment TEXT NOT NULL DEFAULT 'sandbox',
        shortcode TEXT NOT NULL,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        total_pulled INTEGER NOT NULL DEFAULT 0,
        matched_count INTEGER NOT NULL DEFAULT 0,
        recovered_count INTEGER NOT NULL DEFAULT 0,
        discrepancy_count INTEGER NOT NULL DEFAULT 0,
        pulled_payload JSONB,
        status TEXT NOT NULL DEFAULT 'RUNNING',
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS account_balances (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        environment TEXT NOT NULL DEFAULT 'sandbox',
        shortcode TEXT NOT NULL,
        conversation_id TEXT,
        originator_conversation_id TEXT UNIQUE,
        working_balance NUMERIC(14,2),
        utility_balance NUMERIC(14,2),
        charges_paid_balance NUMERIC(14,2),
        merchant_account_balance NUMERIC(14,2),
        raw_result JSONB,
        status TEXT NOT NULL DEFAULT 'PENDING',
        queried_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS reversals (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        environment TEXT NOT NULL DEFAULT 'sandbox',
        transaction_id TEXT NOT NULL,
        amount NUMERIC(14,2) NOT NULL,
        receiver_party TEXT NOT NULL,
        remarks TEXT NOT NULL,
        conversation_id TEXT,
        originator_conversation_id TEXT UNIQUE,
        status TEXT NOT NULL DEFAULT 'PENDING',
        result_code TEXT,
        result_desc TEXT,
        raw_callback JSONB,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS bill_manager_invoices (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        environment TEXT NOT NULL DEFAULT 'sandbox',
        external_reference TEXT NOT NULL UNIQUE,
        invoice_name TEXT NOT NULL,
        billed_full_name TEXT NOT NULL,
        billed_phone_number TEXT NOT NULL,
        billed_period TEXT NOT NULL,
        account_reference TEXT NOT NULL,
        due_date TEXT NOT NULL,
        amount NUMERIC(14,2) NOT NULL,
        items JSONB NOT NULL,
        status TEXT NOT NULL DEFAULT 'ISSUED',
        mpesa_receipt_number TEXT,
        paid_at TIMESTAMP,
        raw_response JSONB,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS daraja_error_logs (
        id SERIAL PRIMARY KEY,
        environment TEXT NOT NULL DEFAULT 'sandbox',
        api_domain TEXT NOT NULL,
        error_code TEXT,
        error_message TEXT NOT NULL,
        http_status INTEGER,
        correlation_id TEXT,
        request_payload JSONB,
        response_payload JSONB,
        resolved BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE TABLE IF NOT EXISTS daraja_settings (
        id SERIAL PRIMARY KEY,
        environment TEXT NOT NULL UNIQUE,
        shortcode TEXT,
        consumer_key_enc TEXT,
        consumer_secret_enc TEXT,
        passkey_enc TEXT,
        initiator_name TEXT,
        security_credential_enc TEXT,
        initiator_password_enc TEXT,
        cert_pem TEXT,
        bill_manager_key_enc TEXT,
        callback_base_url TEXT,
        updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      ALTER TABLE daraja_settings ADD COLUMN IF NOT EXISTS callback_base_url TEXT;
    `);
      } finally {
        if (directConn) {
          await ddlPool.end();
        }
      }
    })().catch((err) => {
      pgInitPromise = null;
      throw err;
    });
  }
  await pgInitPromise;
  return pgDb;
}

function getSqlite(): DatabaseSync {
  if (!sqliteDb) {
    const dataDir = path.resolve(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const dbPath = path.join(dataDir, 'mpesa_ops.db');
    sqliteDb = new DatabaseSync(dbPath);
    sqliteDb.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'operator',
        is_active INTEGER NOT NULL DEFAULT 1,
        last_login_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS user_sessions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_id TEXT NOT NULL UNIQUE,
        ip_address TEXT,
        user_agent TEXT,
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS mpesa_transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        tx_category TEXT NOT NULL,
        environment TEXT NOT NULL DEFAULT 'sandbox',
        merchant_request_id TEXT,
        checkout_request_id TEXT UNIQUE,
        conversation_id TEXT,
        originator_conversation_id TEXT UNIQUE,
        mpesa_receipt_number TEXT UNIQUE,
        phone_number TEXT NOT NULL,
        shortcode TEXT NOT NULL,
        account_reference TEXT,
        command_id TEXT,
        amount TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        hakikisha_verified INTEGER NOT NULL DEFAULT 0,
        hakikisha_account_name TEXT,
        result_code TEXT,
        result_desc TEXT,
        raw_request TEXT,
        raw_callback TEXT,
        trans_time TEXT,
        auto_query_enabled INTEGER NOT NULL DEFAULT 0,
        auto_query_interval_sec INTEGER NOT NULL DEFAULT 10,
        auto_query_retries INTEGER NOT NULL DEFAULT 0,
        auto_query_max_retries INTEGER NOT NULL DEFAULT 3,
        auto_query_status TEXT NOT NULL DEFAULT 'IDLE',
        auto_query_next_run_at TEXT,
        auto_query_last_attempt_at TEXT,
        auto_query_last_error TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS hakikisha_registry (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        lookup_type TEXT NOT NULL,
        identifier TEXT NOT NULL,
        registered_name TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        last_verified_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(lookup_type, identifier)
      );
      CREATE TABLE IF NOT EXISTS pull_reconciliations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        environment TEXT NOT NULL DEFAULT 'sandbox',
        shortcode TEXT NOT NULL,
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        total_pulled INTEGER NOT NULL DEFAULT 0,
        matched_count INTEGER NOT NULL DEFAULT 0,
        recovered_count INTEGER NOT NULL DEFAULT 0,
        discrepancy_count INTEGER NOT NULL DEFAULT 0,
        pulled_payload TEXT,
        status TEXT NOT NULL DEFAULT 'RUNNING',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS account_balances (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        environment TEXT NOT NULL DEFAULT 'sandbox',
        shortcode TEXT NOT NULL,
        conversation_id TEXT,
        originator_conversation_id TEXT UNIQUE,
        working_balance TEXT,
        utility_balance TEXT,
        charges_paid_balance TEXT,
        merchant_account_balance TEXT,
        raw_result TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING',
        queried_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS reversals (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        environment TEXT NOT NULL DEFAULT 'sandbox',
        transaction_id TEXT NOT NULL,
        amount TEXT NOT NULL,
        receiver_party TEXT NOT NULL,
        remarks TEXT NOT NULL,
        conversation_id TEXT,
        originator_conversation_id TEXT UNIQUE,
        status TEXT NOT NULL DEFAULT 'PENDING',
        result_code TEXT,
        result_desc TEXT,
        raw_callback TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS bill_manager_invoices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        environment TEXT NOT NULL DEFAULT 'sandbox',
        external_reference TEXT NOT NULL UNIQUE,
        invoice_name TEXT NOT NULL,
        billed_full_name TEXT NOT NULL,
        billed_phone_number TEXT NOT NULL,
        billed_period TEXT NOT NULL,
        account_reference TEXT NOT NULL,
        due_date TEXT NOT NULL,
        amount TEXT NOT NULL,
        items TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'ISSUED',
        mpesa_receipt_number TEXT,
        paid_at TEXT,
        raw_response TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS daraja_error_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        environment TEXT NOT NULL DEFAULT 'sandbox',
        api_domain TEXT NOT NULL,
        error_code TEXT,
        error_message TEXT NOT NULL,
        http_status INTEGER,
        correlation_id TEXT,
        request_payload TEXT,
        response_payload TEXT,
        resolved INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS daraja_settings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        environment TEXT NOT NULL UNIQUE,
        shortcode TEXT,
        consumer_key_enc TEXT,
        consumer_secret_enc TEXT,
        passkey_enc TEXT,
        initiator_name TEXT,
        security_credential_enc TEXT,
        initiator_password_enc TEXT,
        cert_pem TEXT,
        bill_manager_key_enc TEXT,
        callback_base_url TEXT,
        updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    const existingCols = new Set(
      (sqliteDb.prepare(`PRAGMA table_info(mpesa_transactions)`).all() as Array<{ name: string }>).map((c) => c.name),
    );
    const migrations: Array<[string, string]> = [
      ['auto_query_enabled', 'INTEGER NOT NULL DEFAULT 0'],
      ['auto_query_interval_sec', 'INTEGER NOT NULL DEFAULT 10'],
      ['auto_query_retries', 'INTEGER NOT NULL DEFAULT 0'],
      ['auto_query_max_retries', 'INTEGER NOT NULL DEFAULT 3'],
      ['auto_query_status', "TEXT NOT NULL DEFAULT 'IDLE'"],
      ['auto_query_next_run_at', 'TEXT'],
      ['auto_query_last_attempt_at', 'TEXT'],
      ['auto_query_last_error', 'TEXT'],
    ];
    for (const [col, def] of migrations) {
      if (!existingCols.has(col)) {
        sqliteDb.exec(`ALTER TABLE mpesa_transactions ADD COLUMN ${col} ${def}`);
      }
    }

    const existingSettingsCols = new Set(
      (sqliteDb.prepare(`PRAGMA table_info(daraja_settings)`).all() as Array<{ name: string }>).map((c) => c.name),
    );
    if (!existingSettingsCols.has('callback_base_url')) {
      sqliteDb.exec(`ALTER TABLE daraja_settings ADD COLUMN callback_base_url TEXT`);
    }
  }
  return sqliteDb;
}

export function toSafeUser(user: UserRecord): SafeUserRecord {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

function mapSqliteUser(row: Record<string, unknown>): UserRecord {
  return {
    id: Number(row['id']),
    email: String(row['email']),
    displayName: String(row['display_name']),
    passwordHash: String(row['password_hash']),
    role: (row['role'] as UserRole) ?? 'operator',
    isActive: Boolean(row['is_active']),
    lastLoginAt: (row['last_login_at'] as string | null) ?? null,
    createdAt: String(row['created_at']),
    updatedAt: String(row['updated_at']),
  };
}

function mapPgTx(row: typeof schema.mpesaTransactions.$inferSelect): MpesaTransactionRecord {
  return {
    ...row,
    txCategory: row.txCategory as TxCategory,
    environment: row.environment as DarajaEnvironment,
    status: row.status as TxStatus,
    autoQueryStatus: (row.autoQueryStatus as AutoQueryStatus) ?? 'IDLE',
    autoQueryNextRunAt: toIso(row.autoQueryNextRunAt),
    autoQueryLastAttemptAt: toIso(row.autoQueryLastAttemptAt),
    createdAt: toIso(row.createdAt)!,
    updatedAt: toIso(row.updatedAt)!,
  };
}

function mapSqliteTx(row: Record<string, unknown>): MpesaTransactionRecord {
  return {
    id: Number(row['id']),
    userId: row['user_id'] != null ? Number(row['user_id']) : null,
    txCategory: row['tx_category'] as TxCategory,
    environment: (row['environment'] as DarajaEnvironment) ?? 'sandbox',
    merchantRequestId: (row['merchant_request_id'] as string | null) ?? null,
    checkoutRequestId: (row['checkout_request_id'] as string | null) ?? null,
    conversationId: (row['conversation_id'] as string | null) ?? null,
    originatorConversationId: (row['originator_conversation_id'] as string | null) ?? null,
    mpesaReceiptNumber: (row['mpesa_receipt_number'] as string | null) ?? null,
    phoneNumber: String(row['phone_number']),
    shortcode: String(row['shortcode']),
    accountReference: (row['account_reference'] as string | null) ?? null,
    commandId: (row['command_id'] as string | null) ?? null,
    amount: String(row['amount']),
    status: row['status'] as TxStatus,
    hakikishaVerified: Boolean(row['hakikisha_verified']),
    hakikishaAccountName: (row['hakikisha_account_name'] as string | null) ?? null,
    resultCode: (row['result_code'] as string | null) ?? null,
    resultDesc: (row['result_desc'] as string | null) ?? null,
    rawRequest: safeJsonParse(row['raw_request']),
    rawCallback: safeJsonParse(row['raw_callback']),
    transTime: (row['trans_time'] as string | null) ?? null,
    autoQueryEnabled: Boolean(row['auto_query_enabled']),
    autoQueryIntervalSec: row['auto_query_interval_sec'] != null ? Number(row['auto_query_interval_sec']) : 10,
    autoQueryRetries: row['auto_query_retries'] != null ? Number(row['auto_query_retries']) : 0,
    autoQueryMaxRetries: row['auto_query_max_retries'] != null ? Number(row['auto_query_max_retries']) : 3,
    autoQueryStatus: ((row['auto_query_status'] as AutoQueryStatus) ?? 'IDLE'),
    autoQueryNextRunAt: (row['auto_query_next_run_at'] as string | null) ?? null,
    autoQueryLastAttemptAt: (row['auto_query_last_attempt_at'] as string | null) ?? null,
    autoQueryLastError: (row['auto_query_last_error'] as string | null) ?? null,
    createdAt: String(row['created_at']),
    updatedAt: String(row['updated_at']),
  };
}

export const dbRepo = {
  getEngineName(): 'postgresql' | 'sqlite' {
    return isPostgresConfigured() ? 'postgresql' : 'sqlite';
  },

  async countUsers(): Promise<number> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const rows = await db.select({ count: sql<number>`count(*)::int` }).from(schema.users);
      return rows[0]?.count ?? 0;
    }
    const db = getSqlite();
    const row = db.prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
    return Number(row.count ?? 0);
  },

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.trim().toLowerCase();
    if (isPostgresConfigured()) {
      const db = await getPg();
      const [row] = await db.select().from(schema.users).where(eq(schema.users.email, normalized)).limit(1);
      if (!row) return null;
      return {
        ...row,
        role: row.role as UserRole,
        lastLoginAt: toIso(row.lastLoginAt),
        createdAt: toIso(row.createdAt)!,
        updatedAt: toIso(row.updatedAt)!,
      };
    }
    const db = getSqlite();
    const row = db.prepare('SELECT * FROM users WHERE email = ? LIMIT 1').get(normalized) as Record<string, unknown> | undefined;
    return row ? mapSqliteUser(row) : null;
  },

  async getUserById(id: number): Promise<UserRecord | null> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const [row] = await db.select().from(schema.users).where(eq(schema.users.id, id)).limit(1);
      if (!row) return null;
      return {
        ...row,
        role: row.role as UserRole,
        lastLoginAt: toIso(row.lastLoginAt),
        createdAt: toIso(row.createdAt)!,
        updatedAt: toIso(row.updatedAt)!,
      };
    }
    const db = getSqlite();
    const row = db.prepare('SELECT * FROM users WHERE id = ? LIMIT 1').get(id) as Record<string, unknown> | undefined;
    return row ? mapSqliteUser(row) : null;
  },

  async createUser(input: {
    email: string;
    displayName: string;
    passwordHash: string;
    role: UserRole;
  }): Promise<SafeUserRecord> {
    const email = input.email.trim().toLowerCase();
    if (isPostgresConfigured()) {
      const db = await getPg();
      const [row] = await db
        .insert(schema.users)
        .values({
          email,
          displayName: input.displayName.trim(),
          passwordHash: input.passwordHash,
          role: input.role,
          isActive: true,
        })
        .returning();
      return toSafeUser({
        ...row,
        role: row.role as UserRole,
        lastLoginAt: toIso(row.lastLoginAt),
        createdAt: toIso(row.createdAt)!,
        updatedAt: toIso(row.updatedAt)!,
      });
    }
    const db = getSqlite();
    const now = new Date().toISOString();
    const res = db
      .prepare(
        'INSERT INTO users (email, display_name, password_hash, role, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)',
      )
      .run(email, input.displayName.trim(), input.passwordHash, input.role, now, now);
    const created = await this.getUserById(Number(res.lastInsertRowid));
    return toSafeUser(created!);
  },

  async listUsers(): Promise<SafeUserRecord[]> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const rows = await db.select().from(schema.users).orderBy(desc(schema.users.createdAt));
      return rows.map((row) =>
        toSafeUser({
          ...row,
          role: row.role as UserRole,
          lastLoginAt: toIso(row.lastLoginAt),
          createdAt: toIso(row.createdAt)!,
          updatedAt: toIso(row.updatedAt)!,
        }),
      );
    }
    const db = getSqlite();
    const rows = db.prepare('SELECT * FROM users ORDER BY created_at DESC').all() as Record<string, unknown>[];
    return rows.map((r) => toSafeUser(mapSqliteUser(r)));
  },

  async updateUser(
    id: number,
    patch: Partial<{ role: UserRole; isActive: boolean; passwordHash: string; lastLoginAt: Date; displayName: string }>,
  ): Promise<SafeUserRecord | null> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const [row] = await db
        .update(schema.users)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(schema.users.id, id))
        .returning();
      if (!row) return null;
      return toSafeUser({
        ...row,
        role: row.role as UserRole,
        lastLoginAt: toIso(row.lastLoginAt),
        createdAt: toIso(row.createdAt)!,
        updatedAt: toIso(row.updatedAt)!,
      });
    }
    const db = getSqlite();
    const sets: string[] = [];
    const params: (string | number | null)[] = [];
    if (patch.role !== undefined) {
      sets.push('role = ?');
      params.push(patch.role);
    }
    if (patch.isActive !== undefined) {
      sets.push('is_active = ?');
      params.push(patch.isActive ? 1 : 0);
    }
    if (patch.passwordHash !== undefined) {
      sets.push('password_hash = ?');
      params.push(patch.passwordHash);
    }
    if (patch.displayName !== undefined) {
      sets.push('display_name = ?');
      params.push(patch.displayName);
    }
    if (patch.lastLoginAt !== undefined) {
      sets.push('last_login_at = ?');
      params.push(patch.lastLoginAt.toISOString());
    }
    sets.push('updated_at = ?');
    params.push(new Date().toISOString());
    params.push(id);
    db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    const updated = await this.getUserById(id);
    return updated ? toSafeUser(updated) : null;
  },

  async createSession(input: {
    userId: number;
    tokenId: string;
    ipAddress: string | null;
    userAgent: string | null;
    expiresAt: Date;
  }): Promise<void> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      await db.insert(schema.userSessions).values(input);
      return;
    }
    const db = getSqlite();
    db.prepare(
      'INSERT INTO user_sessions (user_id, token_id, ip_address, user_agent, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(
      input.userId,
      input.tokenId,
      input.ipAddress,
      input.userAgent,
      input.expiresAt.toISOString(),
      new Date().toISOString(),
    );
  },

  async getActiveSession(tokenId: string): Promise<{ session: UserSessionRecord; user: UserRecord } | null> {
    const now = new Date();
    if (isPostgresConfigured()) {
      const db = await getPg();
      const rows = await db
        .select({ session: schema.userSessions, user: schema.users })
        .from(schema.userSessions)
        .innerJoin(schema.users, eq(schema.userSessions.userId, schema.users.id))
        .where(
          and(
            eq(schema.userSessions.tokenId, tokenId),
            isNull(schema.userSessions.revokedAt),
            gt(schema.userSessions.expiresAt, now),
          ),
        )
        .limit(1);
      const row = rows[0];
      if (!row || !row.user.isActive) return null;
      return {
        session: {
          ...row.session,
          expiresAt: toIso(row.session.expiresAt)!,
          revokedAt: toIso(row.session.revokedAt),
          createdAt: toIso(row.session.createdAt)!,
        },
        user: {
          ...row.user,
          role: row.user.role as UserRole,
          lastLoginAt: toIso(row.user.lastLoginAt),
          createdAt: toIso(row.user.createdAt)!,
          updatedAt: toIso(row.user.updatedAt)!,
        },
      };
    }
    const db = getSqlite();
    const row = db
      .prepare(
        `SELECT s.id as s_id, s.user_id as s_user_id, s.token_id as s_token_id, s.ip_address as s_ip,
                s.user_agent as s_ua, s.expires_at as s_exp, s.revoked_at as s_rev, s.created_at as s_created,
                u.*
         FROM user_sessions s
         INNER JOIN users u ON s.user_id = u.id
         WHERE s.token_id = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND u.is_active = 1
         LIMIT 1`,
      )
      .get(tokenId, now.toISOString()) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      session: {
        id: Number(row['s_id']),
        userId: Number(row['s_user_id']),
        tokenId: String(row['s_token_id']),
        ipAddress: (row['s_ip'] as string | null) ?? null,
        userAgent: (row['s_ua'] as string | null) ?? null,
        expiresAt: String(row['s_exp']),
        revokedAt: (row['s_rev'] as string | null) ?? null,
        createdAt: String(row['s_created']),
      },
      user: mapSqliteUser(row),
    };
  },

  async listSessions(userId?: number): Promise<(UserSessionRecord & { userEmail: string; userName: string })[]> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const baseQuery = db
        .select({
          session: schema.userSessions,
          userEmail: schema.users.email,
          userName: schema.users.displayName,
        })
        .from(schema.userSessions)
        .innerJoin(schema.users, eq(schema.userSessions.userId, schema.users.id));
      const rows = userId
        ? await baseQuery.where(eq(schema.userSessions.userId, userId)).orderBy(desc(schema.userSessions.createdAt)).limit(50)
        : await baseQuery.orderBy(desc(schema.userSessions.createdAt)).limit(50);
      return rows.map((r) => ({
        ...r.session,
        expiresAt: toIso(r.session.expiresAt)!,
        revokedAt: toIso(r.session.revokedAt),
        createdAt: toIso(r.session.createdAt)!,
        userEmail: r.userEmail,
        userName: r.userName,
      }));
    }
    const db = getSqlite();
    const sqlQuery = userId
      ? `SELECT s.*, u.email as user_email, u.display_name as user_name FROM user_sessions s INNER JOIN users u ON s.user_id = u.id WHERE s.user_id = ? ORDER BY s.created_at DESC LIMIT 50`
      : `SELECT s.*, u.email as user_email, u.display_name as user_name FROM user_sessions s INNER JOIN users u ON s.user_id = u.id ORDER BY s.created_at DESC LIMIT 50`;
    const rows = (userId ? db.prepare(sqlQuery).all(userId) : db.prepare(sqlQuery).all()) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: Number(row['id']),
      userId: Number(row['user_id']),
      tokenId: String(row['token_id']),
      ipAddress: (row['ip_address'] as string | null) ?? null,
      userAgent: (row['user_agent'] as string | null) ?? null,
      expiresAt: String(row['expires_at']),
      revokedAt: (row['revoked_at'] as string | null) ?? null,
      createdAt: String(row['created_at']),
      userEmail: String(row['user_email']),
      userName: String(row['user_name']),
    }));
  },

  async revokeSessionByTokenId(tokenId: string): Promise<void> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      await db.update(schema.userSessions).set({ revokedAt: new Date() }).where(eq(schema.userSessions.tokenId, tokenId));
      return;
    }
    const db = getSqlite();
    db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE token_id = ?').run(new Date().toISOString(), tokenId);
  },

  async revokeSessionById(sessionId: number, userId?: number): Promise<void> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const cond = userId
        ? and(eq(schema.userSessions.id, sessionId), eq(schema.userSessions.userId, userId))
        : eq(schema.userSessions.id, sessionId);
      await db.update(schema.userSessions).set({ revokedAt: new Date() }).where(cond);
      return;
    }
    const db = getSqlite();
    if (userId) {
      db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE id = ? AND user_id = ?').run(
        new Date().toISOString(),
        sessionId,
        userId,
      );
    } else {
      db.prepare('UPDATE user_sessions SET revoked_at = ? WHERE id = ?').run(new Date().toISOString(), sessionId);
    }
  },

  async createTransaction(input: {
    userId: number | null;
    txCategory: TxCategory;
    environment: DarajaEnvironment;
    merchantRequestId?: string | null;
    checkoutRequestId?: string | null;
    conversationId?: string | null;
    originatorConversationId?: string | null;
    mpesaReceiptNumber?: string | null;
    phoneNumber: string;
    shortcode: string;
    accountReference?: string | null;
    commandId?: string | null;
    amount: string;
    status: TxStatus;
    hakikishaVerified?: boolean;
    hakikishaAccountName?: string | null;
    resultCode?: string | null;
    resultDesc?: string | null;
    rawRequest?: unknown;
    rawCallback?: unknown;
    transTime?: string | null;
  }): Promise<MpesaTransactionRecord> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const [row] = await db
        .insert(schema.mpesaTransactions)
        .values({
          userId: input.userId,
          txCategory: input.txCategory,
          environment: input.environment,
          merchantRequestId: input.merchantRequestId ?? null,
          checkoutRequestId: input.checkoutRequestId ?? null,
          conversationId: input.conversationId ?? null,
          originatorConversationId: input.originatorConversationId ?? null,
          mpesaReceiptNumber: input.mpesaReceiptNumber ?? null,
          phoneNumber: input.phoneNumber,
          shortcode: input.shortcode,
          accountReference: input.accountReference ?? null,
          commandId: input.commandId ?? null,
          amount: input.amount,
          status: input.status,
          hakikishaVerified: input.hakikishaVerified ?? false,
          hakikishaAccountName: input.hakikishaAccountName ?? null,
          resultCode: input.resultCode ?? null,
          resultDesc: input.resultDesc ?? null,
          rawRequest: input.rawRequest ?? null,
          rawCallback: input.rawCallback ?? null,
          transTime: input.transTime ?? null,
        })
        .returning();
      return mapPgTx(row);
    }
    const db = getSqlite();
    const now = new Date().toISOString();
    const res = db
      .prepare(
        `INSERT INTO mpesa_transactions (
          user_id, tx_category, environment, merchant_request_id, checkout_request_id,
          conversation_id, originator_conversation_id, mpesa_receipt_number, phone_number,
          shortcode, account_reference, command_id, amount, status, hakikisha_verified,
          hakikisha_account_name, result_code, result_desc, raw_request, raw_callback, trans_time,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.userId,
        input.txCategory,
        input.environment,
        input.merchantRequestId ?? null,
        input.checkoutRequestId ?? null,
        input.conversationId ?? null,
        input.originatorConversationId ?? null,
        input.mpesaReceiptNumber ?? null,
        input.phoneNumber,
        input.shortcode,
        input.accountReference ?? null,
        input.commandId ?? null,
        input.amount,
        input.status,
        input.hakikishaVerified ? 1 : 0,
        input.hakikishaAccountName ?? null,
        input.resultCode ?? null,
        input.resultDesc ?? null,
        input.rawRequest ? JSON.stringify(input.rawRequest) : null,
        input.rawCallback ? JSON.stringify(input.rawCallback) : null,
        input.transTime ?? null,
        now,
        now,
      );
    const created = db
      .prepare('SELECT * FROM mpesa_transactions WHERE id = ? LIMIT 1')
      .get(Number(res.lastInsertRowid)) as Record<string, unknown>;
    return mapSqliteTx(created);
  },

  async getTransactionByCheckoutId(checkoutRequestId: string): Promise<MpesaTransactionRecord | null> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const [row] = await db
        .select()
        .from(schema.mpesaTransactions)
        .where(eq(schema.mpesaTransactions.checkoutRequestId, checkoutRequestId))
        .limit(1);
      return row ? mapPgTx(row) : null;
    }
    const db = getSqlite();
    const row = db
      .prepare('SELECT * FROM mpesa_transactions WHERE checkout_request_id = ? LIMIT 1')
      .get(checkoutRequestId) as Record<string, unknown> | undefined;
    return row ? mapSqliteTx(row) : null;
  },

  async listActiveAutoQueryTransactions(): Promise<MpesaTransactionRecord[]> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const rows = await db
        .select()
        .from(schema.mpesaTransactions)
        .where(
          and(
            eq(schema.mpesaTransactions.txCategory, 'STK_PUSH'),
            eq(schema.mpesaTransactions.status, 'PENDING'),
            eq(schema.mpesaTransactions.autoQueryEnabled, true),
          ),
        );
      return rows.map(mapPgTx);
    }
    const db = getSqlite();
    const rows = db
      .prepare(
        `SELECT * FROM mpesa_transactions WHERE tx_category = 'STK_PUSH' AND status = 'PENDING' AND auto_query_enabled = 1`,
      )
      .all() as Record<string, unknown>[];
    return rows.map(mapSqliteTx);
  },

  async updateTransactionByCheckoutId(
    checkoutRequestId: string,
    patch: Partial<{
      status: TxStatus;
      mpesaReceiptNumber: string | null;
      resultCode: string | null;
      resultDesc: string | null;
      rawCallback: unknown;
      transTime: string | null;
      autoQueryEnabled: boolean;
      autoQueryIntervalSec: number;
      autoQueryRetries: number;
      autoQueryMaxRetries: number;
      autoQueryStatus: AutoQueryStatus;
      autoQueryNextRunAt: Date | null;
      autoQueryLastAttemptAt: Date | null;
      autoQueryLastError: string | null;
    }>,
  ): Promise<MpesaTransactionRecord | null> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const [row] = await db
        .update(schema.mpesaTransactions)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(schema.mpesaTransactions.checkoutRequestId, checkoutRequestId))
        .returning();
      return row ? mapPgTx(row) : null;
    }
    const db = getSqlite();
    const sets: string[] = [];
    const params: (string | number | null)[] = [];
    if (patch.status !== undefined) {
      sets.push('status = ?');
      params.push(patch.status);
    }
    if (patch.mpesaReceiptNumber !== undefined) {
      sets.push('mpesa_receipt_number = ?');
      params.push(patch.mpesaReceiptNumber);
    }
    if (patch.resultCode !== undefined) {
      sets.push('result_code = ?');
      params.push(patch.resultCode);
    }
    if (patch.resultDesc !== undefined) {
      sets.push('result_desc = ?');
      params.push(patch.resultDesc);
    }
    if (patch.rawCallback !== undefined) {
      sets.push('raw_callback = ?');
      params.push(patch.rawCallback ? JSON.stringify(patch.rawCallback) : null);
    }
    if (patch.transTime !== undefined) {
      sets.push('trans_time = ?');
      params.push(patch.transTime);
    }
    if (patch.autoQueryEnabled !== undefined) {
      sets.push('auto_query_enabled = ?');
      params.push(patch.autoQueryEnabled ? 1 : 0);
    }
    if (patch.autoQueryIntervalSec !== undefined) {
      sets.push('auto_query_interval_sec = ?');
      params.push(patch.autoQueryIntervalSec);
    }
    if (patch.autoQueryRetries !== undefined) {
      sets.push('auto_query_retries = ?');
      params.push(patch.autoQueryRetries);
    }
    if (patch.autoQueryMaxRetries !== undefined) {
      sets.push('auto_query_max_retries = ?');
      params.push(patch.autoQueryMaxRetries);
    }
    if (patch.autoQueryStatus !== undefined) {
      sets.push('auto_query_status = ?');
      params.push(patch.autoQueryStatus);
    }
    if (patch.autoQueryNextRunAt !== undefined) {
      sets.push('auto_query_next_run_at = ?');
      params.push(patch.autoQueryNextRunAt ? patch.autoQueryNextRunAt.toISOString() : null);
    }
    if (patch.autoQueryLastAttemptAt !== undefined) {
      sets.push('auto_query_last_attempt_at = ?');
      params.push(patch.autoQueryLastAttemptAt ? patch.autoQueryLastAttemptAt.toISOString() : null);
    }
    if (patch.autoQueryLastError !== undefined) {
      sets.push('auto_query_last_error = ?');
      params.push(patch.autoQueryLastError);
    }
    sets.push('updated_at = ?');
    params.push(new Date().toISOString());
    params.push(checkoutRequestId);
    db.prepare(`UPDATE mpesa_transactions SET ${sets.join(', ')} WHERE checkout_request_id = ?`).run(...params);
    const updated = db
      .prepare('SELECT * FROM mpesa_transactions WHERE checkout_request_id = ? LIMIT 1')
      .get(checkoutRequestId) as Record<string, unknown> | undefined;
    return updated ? mapSqliteTx(updated) : null;
  },

  async updateTransactionByOriginatorId(
    originatorConversationId: string,
    patch: Partial<{
      status: TxStatus;
      mpesaReceiptNumber: string | null;
      resultCode: string | null;
      resultDesc: string | null;
      rawCallback: unknown;
      hakikishaAccountName: string | null;
      hakikishaVerified: boolean;
      transTime: string | null;
    }>,
    conversationId?: string,
  ): Promise<MpesaTransactionRecord | null> {
    const cleanOrig = originatorConversationId.trim();
    const cleanConv = conversationId?.trim() || '';
    if (!cleanOrig && !cleanConv) return null;

    if (isPostgresConfigured()) {
      const db = await getPg();
      const whereClause =
        cleanOrig && cleanConv
          ? or(
              eq(schema.mpesaTransactions.originatorConversationId, cleanOrig),
              eq(schema.mpesaTransactions.conversationId, cleanConv),
            )
          : cleanOrig
            ? eq(schema.mpesaTransactions.originatorConversationId, cleanOrig)
            : eq(schema.mpesaTransactions.conversationId, cleanConv);
      const [row] = await db
        .update(schema.mpesaTransactions)
        .set({ ...patch, updatedAt: new Date() })
        .where(whereClause)
        .returning();
      return row ? mapPgTx(row) : null;
    }
    const db = getSqlite();
    const sets: string[] = [];
    const params: (string | number | null)[] = [];
    if (patch.status !== undefined) {
      sets.push('status = ?');
      params.push(patch.status);
    }
    if (patch.mpesaReceiptNumber !== undefined) {
      sets.push('mpesa_receipt_number = ?');
      params.push(patch.mpesaReceiptNumber);
    }
    if (patch.resultCode !== undefined) {
      sets.push('result_code = ?');
      params.push(patch.resultCode);
    }
    if (patch.resultDesc !== undefined) {
      sets.push('result_desc = ?');
      params.push(patch.resultDesc);
    }
    if (patch.rawCallback !== undefined) {
      sets.push('raw_callback = ?');
      params.push(patch.rawCallback ? JSON.stringify(patch.rawCallback) : null);
    }
    if (patch.hakikishaAccountName !== undefined) {
      sets.push('hakikisha_account_name = ?');
      params.push(patch.hakikishaAccountName);
    }
    if (patch.hakikishaVerified !== undefined) {
      sets.push('hakikisha_verified = ?');
      params.push(patch.hakikishaVerified ? 1 : 0);
    }
    if (patch.transTime !== undefined) {
      sets.push('trans_time = ?');
      params.push(patch.transTime);
    }
    sets.push('updated_at = ?');
    params.push(new Date().toISOString());
    if (cleanOrig && cleanConv) {
      db.prepare(
        `UPDATE mpesa_transactions SET ${sets.join(', ')} WHERE originator_conversation_id = ? OR conversation_id = ?`,
      ).run(...params, cleanOrig, cleanConv);
    } else if (cleanOrig) {
      db.prepare(`UPDATE mpesa_transactions SET ${sets.join(', ')} WHERE originator_conversation_id = ?`).run(
        ...params,
        cleanOrig,
      );
    } else {
      db.prepare(`UPDATE mpesa_transactions SET ${sets.join(', ')} WHERE conversation_id = ?`).run(...params, cleanConv);
    }
    const updated = (
      cleanOrig && cleanConv
        ? db
            .prepare(
              'SELECT * FROM mpesa_transactions WHERE originator_conversation_id = ? OR conversation_id = ? LIMIT 1',
            )
            .get(cleanOrig, cleanConv)
        : cleanOrig
          ? db.prepare('SELECT * FROM mpesa_transactions WHERE originator_conversation_id = ? LIMIT 1').get(cleanOrig)
          : db.prepare('SELECT * FROM mpesa_transactions WHERE conversation_id = ? LIMIT 1').get(cleanConv)
    ) as Record<string, unknown> | undefined;
    return updated ? mapSqliteTx(updated) : null;
  },

  async getTransactionByReceipt(receipt: string): Promise<MpesaTransactionRecord | null> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const [row] = await db
        .select()
        .from(schema.mpesaTransactions)
        .where(eq(schema.mpesaTransactions.mpesaReceiptNumber, receipt))
        .limit(1);
      return row ? mapPgTx(row) : null;
    }
    const db = getSqlite();
    const row = db
      .prepare('SELECT * FROM mpesa_transactions WHERE mpesa_receipt_number = ? LIMIT 1')
      .get(receipt) as Record<string, unknown> | undefined;
    return row ? mapSqliteTx(row) : null;
  },

  async listTransactions(filters?: {
    environment?: DarajaEnvironment;
    category?: TxCategory;
    limit?: number;
  }): Promise<MpesaTransactionRecord[]> {
    const lim = Math.min(filters?.limit ?? 100, 250);
    if (isPostgresConfigured()) {
      const db = await getPg();
      const conditions = [];
      if (filters?.environment) conditions.push(eq(schema.mpesaTransactions.environment, filters.environment));
      if (filters?.category) conditions.push(eq(schema.mpesaTransactions.txCategory, filters.category));
      const rows = conditions.length
        ? await db
            .select()
            .from(schema.mpesaTransactions)
            .where(and(...conditions))
            .orderBy(desc(schema.mpesaTransactions.createdAt))
            .limit(lim)
        : await db
            .select()
            .from(schema.mpesaTransactions)
            .orderBy(desc(schema.mpesaTransactions.createdAt))
            .limit(lim);
      return rows.map(mapPgTx);
    }
    const db = getSqlite();
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (filters?.environment) {
      where.push('environment = ?');
      params.push(filters.environment);
    }
    if (filters?.category) {
      where.push('tx_category = ?');
      params.push(filters.category);
    }
    params.push(lim);
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db
      .prepare(`SELECT * FROM mpesa_transactions ${clause} ORDER BY created_at DESC LIMIT ?`)
      .all(...params) as Record<string, unknown>[];
    return rows.map(mapSqliteTx);
  },

  async upsertHakikisha(input: {
    lookupType: HakikishaType;
    identifier: string;
    registeredName: string;
    isActive?: boolean;
  }): Promise<HakikishaRecord> {
    const cleanId = input.identifier.trim();
    if (isPostgresConfigured()) {
      const db = await getPg();
      const [row] = await db
        .insert(schema.hakikishaRegistry)
        .values({
          lookupType: input.lookupType,
          identifier: cleanId,
          registeredName: input.registeredName.trim(),
          isActive: input.isActive ?? true,
          lastVerifiedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [schema.hakikishaRegistry.lookupType, schema.hakikishaRegistry.identifier],
          set: {
            registeredName: input.registeredName.trim(),
            isActive: input.isActive ?? true,
            lastVerifiedAt: new Date(),
          },
        })
        .returning();
      return {
        ...row,
        lookupType: row.lookupType as HakikishaType,
        lastVerifiedAt: toIso(row.lastVerifiedAt),
        createdAt: toIso(row.createdAt)!,
      };
    }
    const db = getSqlite();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO hakikisha_registry (lookup_type, identifier, registered_name, is_active, last_verified_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(lookup_type, identifier) DO UPDATE SET
         registered_name = excluded.registered_name,
         is_active = excluded.is_active,
         last_verified_at = excluded.last_verified_at`,
    ).run(input.lookupType, cleanId, input.registeredName.trim(), input.isActive === false ? 0 : 1, now, now);
    const row = db
      .prepare('SELECT * FROM hakikisha_registry WHERE lookup_type = ? AND identifier = ? LIMIT 1')
      .get(input.lookupType, cleanId) as Record<string, unknown>;
    return {
      id: Number(row['id']),
      lookupType: row['lookup_type'] as HakikishaType,
      identifier: String(row['identifier']),
      registeredName: String(row['registered_name']),
      isActive: Boolean(row['is_active']),
      lastVerifiedAt: (row['last_verified_at'] as string | null) ?? null,
      createdAt: String(row['created_at']),
    };
  },

  async findHakikisha(lookupType: HakikishaType, identifier: string): Promise<HakikishaRecord | null> {
    const cleanId = identifier.trim();
    if (isPostgresConfigured()) {
      const db = await getPg();
      const [row] = await db
        .select()
        .from(schema.hakikishaRegistry)
        .where(
          and(
            eq(schema.hakikishaRegistry.lookupType, lookupType),
            eq(schema.hakikishaRegistry.identifier, cleanId),
            eq(schema.hakikishaRegistry.isActive, true),
          ),
        )
        .limit(1);
      if (!row) return null;
      return {
        ...row,
        lookupType: row.lookupType as HakikishaType,
        lastVerifiedAt: toIso(row.lastVerifiedAt),
        createdAt: toIso(row.createdAt)!,
      };
    }
    const db = getSqlite();
    const row = db
      .prepare(
        'SELECT * FROM hakikisha_registry WHERE lookup_type = ? AND identifier = ? AND is_active = 1 LIMIT 1',
      )
      .get(lookupType, cleanId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: Number(row['id']),
      lookupType: row['lookup_type'] as HakikishaType,
      identifier: String(row['identifier']),
      registeredName: String(row['registered_name']),
      isActive: Boolean(row['is_active']),
      lastVerifiedAt: (row['last_verified_at'] as string | null) ?? null,
      createdAt: String(row['created_at']),
    };
  },

  async listHakikisha(lookupType?: HakikishaType): Promise<HakikishaRecord[]> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const rows = lookupType
        ? await db
            .select()
            .from(schema.hakikishaRegistry)
            .where(eq(schema.hakikishaRegistry.lookupType, lookupType))
            .orderBy(desc(schema.hakikishaRegistry.createdAt))
        : await db.select().from(schema.hakikishaRegistry).orderBy(desc(schema.hakikishaRegistry.createdAt));
      return rows.map((row) => ({
        ...row,
        lookupType: row.lookupType as HakikishaType,
        lastVerifiedAt: toIso(row.lastVerifiedAt),
        createdAt: toIso(row.createdAt)!,
      }));
    }
    const db = getSqlite();
    const rows = (lookupType
      ? db.prepare('SELECT * FROM hakikisha_registry WHERE lookup_type = ? ORDER BY created_at DESC').all(lookupType)
      : db.prepare('SELECT * FROM hakikisha_registry ORDER BY created_at DESC').all()) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: Number(row['id']),
      lookupType: row['lookup_type'] as HakikishaType,
      identifier: String(row['identifier']),
      registeredName: String(row['registered_name']),
      isActive: Boolean(row['is_active']),
      lastVerifiedAt: (row['last_verified_at'] as string | null) ?? null,
      createdAt: String(row['created_at']),
    }));
  },

  async deleteHakikisha(id: number): Promise<void> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      await db.delete(schema.hakikishaRegistry).where(eq(schema.hakikishaRegistry.id, id));
      return;
    }
    const db = getSqlite();
    db.prepare('DELETE FROM hakikisha_registry WHERE id = ?').run(id);
  },

  async createPullReconciliation(input: {
    userId: number | null;
    environment: DarajaEnvironment;
    shortcode: string;
    startDate: string;
    endDate: string;
    totalPulled: number;
    matchedCount: number;
    recoveredCount: number;
    discrepancyCount: number;
    pulledPayload: unknown;
    status: 'RUNNING' | 'COMPLETED' | 'FAILED' | 'NO_RECORDS';
  }): Promise<PullReconciliationRecord> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const [row] = await db.insert(schema.pullReconciliations).values(input).returning();
      return {
        ...row,
        environment: row.environment as DarajaEnvironment,
        status: row.status as PullReconciliationRecord['status'],
        createdAt: toIso(row.createdAt)!,
      };
    }
    const db = getSqlite();
    const now = new Date().toISOString();
    const res = db
      .prepare(
        `INSERT INTO pull_reconciliations (
          user_id, environment, shortcode, start_date, end_date,
          total_pulled, matched_count, recovered_count, discrepancy_count, pulled_payload, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.userId,
        input.environment,
        input.shortcode,
        input.startDate,
        input.endDate,
        input.totalPulled,
        input.matchedCount,
        input.recoveredCount,
        input.discrepancyCount,
        input.pulledPayload ? JSON.stringify(input.pulledPayload) : null,
        input.status,
        now,
      );
    const row = db
      .prepare('SELECT * FROM pull_reconciliations WHERE id = ? LIMIT 1')
      .get(Number(res.lastInsertRowid)) as Record<string, unknown>;
    return {
      id: Number(row['id']),
      userId: row['user_id'] != null ? Number(row['user_id']) : null,
      environment: row['environment'] as DarajaEnvironment,
      shortcode: String(row['shortcode']),
      startDate: String(row['start_date']),
      endDate: String(row['end_date']),
      totalPulled: Number(row['total_pulled']),
      matchedCount: Number(row['matched_count']),
      recoveredCount: Number(row['recovered_count']),
      discrepancyCount: Number(row['discrepancy_count']),
      pulledPayload: safeJsonParse(row['pulled_payload']),
      status: row['status'] as PullReconciliationRecord['status'],
      createdAt: String(row['created_at']),
    };
  },

  async listPullReconciliations(environment?: DarajaEnvironment): Promise<PullReconciliationRecord[]> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const rows = environment
        ? await db
            .select()
            .from(schema.pullReconciliations)
            .where(eq(schema.pullReconciliations.environment, environment))
            .orderBy(desc(schema.pullReconciliations.createdAt))
            .limit(40)
        : await db
            .select()
            .from(schema.pullReconciliations)
            .orderBy(desc(schema.pullReconciliations.createdAt))
            .limit(40);
      return rows.map((r) => ({
        ...r,
        environment: r.environment as DarajaEnvironment,
        status: r.status as PullReconciliationRecord['status'],
        createdAt: toIso(r.createdAt)!,
      }));
    }
    const db = getSqlite();
    const rows = (environment
      ? db
          .prepare('SELECT * FROM pull_reconciliations WHERE environment = ? ORDER BY created_at DESC LIMIT 40')
          .all(environment)
      : db.prepare('SELECT * FROM pull_reconciliations ORDER BY created_at DESC LIMIT 40').all()) as Record<
      string,
      unknown
    >[];
    return rows.map((row) => ({
      id: Number(row['id']),
      userId: row['user_id'] != null ? Number(row['user_id']) : null,
      environment: row['environment'] as DarajaEnvironment,
      shortcode: String(row['shortcode']),
      startDate: String(row['start_date']),
      endDate: String(row['end_date']),
      totalPulled: Number(row['total_pulled']),
      matchedCount: Number(row['matched_count']),
      recoveredCount: Number(row['recovered_count']),
      discrepancyCount: Number(row['discrepancy_count']),
      pulledPayload: safeJsonParse(row['pulled_payload']),
      status: row['status'] as PullReconciliationRecord['status'],
      createdAt: String(row['created_at']),
    }));
  },

  async createBalanceQuery(input: {
    userId: number | null;
    environment: DarajaEnvironment;
    shortcode: string;
    conversationId?: string | null;
    originatorConversationId?: string | null;
    status?: 'PENDING' | 'COMPLETED' | 'FAILED';
    rawResult?: unknown;
  }): Promise<AccountBalanceRecord> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const [row] = await db
        .insert(schema.accountBalances)
        .values({
          userId: input.userId,
          environment: input.environment,
          shortcode: input.shortcode,
          conversationId: input.conversationId ?? null,
          originatorConversationId: input.originatorConversationId ?? null,
          status: input.status ?? 'PENDING',
          rawResult: input.rawResult ?? null,
        })
        .returning();
      return {
        ...row,
        environment: row.environment as DarajaEnvironment,
        status: row.status as 'PENDING' | 'COMPLETED' | 'FAILED',
        queriedAt: toIso(row.queriedAt)!,
      };
    }
    const db = getSqlite();
    const now = new Date().toISOString();
    const res = db
      .prepare(
        `INSERT INTO account_balances (
          user_id, environment, shortcode, conversation_id, originator_conversation_id, raw_result, status, queried_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.userId,
        input.environment,
        input.shortcode,
        input.conversationId ?? null,
        input.originatorConversationId ?? null,
        input.rawResult ? JSON.stringify(input.rawResult) : null,
        input.status ?? 'PENDING',
        now,
      );
    const row = db
      .prepare('SELECT * FROM account_balances WHERE id = ? LIMIT 1')
      .get(Number(res.lastInsertRowid)) as Record<string, unknown>;
    return {
      id: Number(row['id']),
      userId: row['user_id'] != null ? Number(row['user_id']) : null,
      environment: row['environment'] as DarajaEnvironment,
      shortcode: String(row['shortcode']),
      conversationId: (row['conversation_id'] as string | null) ?? null,
      originatorConversationId: (row['originator_conversation_id'] as string | null) ?? null,
      workingBalance: (row['working_balance'] as string | null) ?? null,
      utilityBalance: (row['utility_balance'] as string | null) ?? null,
      chargesPaidBalance: (row['charges_paid_balance'] as string | null) ?? null,
      merchantAccountBalance: (row['merchant_account_balance'] as string | null) ?? null,
      rawResult: safeJsonParse(row['raw_result']),
      status: row['status'] as 'PENDING' | 'COMPLETED' | 'FAILED',
      queriedAt: String(row['queried_at']),
    };
  },

  async updateBalanceByOriginatorId(
    originatorConversationId: string,
    patch: Partial<{
      workingBalance: string | null;
      utilityBalance: string | null;
      chargesPaidBalance: string | null;
      merchantAccountBalance: string | null;
      rawResult: unknown;
      status: 'PENDING' | 'COMPLETED' | 'FAILED';
    }>,
    conversationId?: string,
  ): Promise<void> {
    const cleanOrig = originatorConversationId.trim();
    const cleanConv = conversationId?.trim() || '';
    if (!cleanOrig && !cleanConv) return;

    if (isPostgresConfigured()) {
      const db = await getPg();
      const whereClause =
        cleanOrig && cleanConv
          ? or(
              eq(schema.accountBalances.originatorConversationId, cleanOrig),
              eq(schema.accountBalances.conversationId, cleanConv),
            )
          : cleanOrig
            ? eq(schema.accountBalances.originatorConversationId, cleanOrig)
            : eq(schema.accountBalances.conversationId, cleanConv);
      await db.update(schema.accountBalances).set(patch).where(whereClause);
      return;
    }
    const db = getSqlite();
    const sets: string[] = [];
    const params: (string | null)[] = [];
    if (patch.workingBalance !== undefined) {
      sets.push('working_balance = ?');
      params.push(patch.workingBalance);
    }
    if (patch.utilityBalance !== undefined) {
      sets.push('utility_balance = ?');
      params.push(patch.utilityBalance);
    }
    if (patch.chargesPaidBalance !== undefined) {
      sets.push('charges_paid_balance = ?');
      params.push(patch.chargesPaidBalance);
    }
    if (patch.merchantAccountBalance !== undefined) {
      sets.push('merchant_account_balance = ?');
      params.push(patch.merchantAccountBalance);
    }
    if (patch.rawResult !== undefined) {
      sets.push('raw_result = ?');
      params.push(patch.rawResult ? JSON.stringify(patch.rawResult) : null);
    }
    if (patch.status !== undefined) {
      sets.push('status = ?');
      params.push(patch.status);
    }
    if (!sets.length) return;
    if (cleanOrig && cleanConv) {
      db.prepare(
        `UPDATE account_balances SET ${sets.join(', ')} WHERE originator_conversation_id = ? OR conversation_id = ?`,
      ).run(...params, cleanOrig, cleanConv);
    } else if (cleanOrig) {
      db.prepare(`UPDATE account_balances SET ${sets.join(', ')} WHERE originator_conversation_id = ?`).run(
        ...params,
        cleanOrig,
      );
    } else {
      db.prepare(`UPDATE account_balances SET ${sets.join(', ')} WHERE conversation_id = ?`).run(...params, cleanConv);
    }
  },

  async listBalances(environment?: DarajaEnvironment): Promise<AccountBalanceRecord[]> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const rows = environment
        ? await db
            .select()
            .from(schema.accountBalances)
            .where(eq(schema.accountBalances.environment, environment))
            .orderBy(desc(schema.accountBalances.queriedAt))
            .limit(25)
        : await db.select().from(schema.accountBalances).orderBy(desc(schema.accountBalances.queriedAt)).limit(25);
      return rows.map((r) => ({
        ...r,
        environment: r.environment as DarajaEnvironment,
        status: r.status as 'PENDING' | 'COMPLETED' | 'FAILED',
        queriedAt: toIso(r.queriedAt)!,
      }));
    }
    const db = getSqlite();
    const rows = (environment
      ? db.prepare('SELECT * FROM account_balances WHERE environment = ? ORDER BY queried_at DESC LIMIT 25').all(environment)
      : db.prepare('SELECT * FROM account_balances ORDER BY queried_at DESC LIMIT 25').all()) as Record<
      string,
      unknown
    >[];
    return rows.map((row) => ({
      id: Number(row['id']),
      userId: row['user_id'] != null ? Number(row['user_id']) : null,
      environment: row['environment'] as DarajaEnvironment,
      shortcode: String(row['shortcode']),
      conversationId: (row['conversation_id'] as string | null) ?? null,
      originatorConversationId: (row['originator_conversation_id'] as string | null) ?? null,
      workingBalance: (row['working_balance'] as string | null) ?? null,
      utilityBalance: (row['utility_balance'] as string | null) ?? null,
      chargesPaidBalance: (row['charges_paid_balance'] as string | null) ?? null,
      merchantAccountBalance: (row['merchant_account_balance'] as string | null) ?? null,
      rawResult: safeJsonParse(row['raw_result']),
      status: row['status'] as 'PENDING' | 'COMPLETED' | 'FAILED',
      queriedAt: String(row['queried_at']),
    }));
  },

  async createReversal(input: {
    userId: number | null;
    environment: DarajaEnvironment;
    transactionId: string;
    amount: string;
    receiverParty: string;
    remarks: string;
    conversationId?: string | null;
    originatorConversationId?: string | null;
    status?: 'PENDING' | 'COMPLETED' | 'FAILED';
    resultCode?: string | null;
    resultDesc?: string | null;
    rawCallback?: unknown;
  }): Promise<ReversalRecord> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const [row] = await db
        .insert(schema.reversals)
        .values({
          userId: input.userId,
          environment: input.environment,
          transactionId: input.transactionId,
          amount: input.amount,
          receiverParty: input.receiverParty,
          remarks: input.remarks,
          conversationId: input.conversationId ?? null,
          originatorConversationId: input.originatorConversationId ?? null,
          status: input.status ?? 'PENDING',
          resultCode: input.resultCode ?? null,
          resultDesc: input.resultDesc ?? null,
          rawCallback: input.rawCallback ?? null,
        })
        .returning();
      return {
        ...row,
        environment: row.environment as DarajaEnvironment,
        status: row.status as 'PENDING' | 'COMPLETED' | 'FAILED',
        createdAt: toIso(row.createdAt)!,
        updatedAt: toIso(row.updatedAt)!,
      };
    }
    const db = getSqlite();
    const now = new Date().toISOString();
    const res = db
      .prepare(
        `INSERT INTO reversals (
          user_id, environment, transaction_id, amount, receiver_party, remarks,
          conversation_id, originator_conversation_id, status, result_code, result_desc, raw_callback, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.userId,
        input.environment,
        input.transactionId,
        input.amount,
        input.receiverParty,
        input.remarks,
        input.conversationId ?? null,
        input.originatorConversationId ?? null,
        input.status ?? 'PENDING',
        input.resultCode ?? null,
        input.resultDesc ?? null,
        input.rawCallback ? JSON.stringify(input.rawCallback) : null,
        now,
        now,
      );
    const row = db.prepare('SELECT * FROM reversals WHERE id = ? LIMIT 1').get(Number(res.lastInsertRowid)) as Record<
      string,
      unknown
    >;
    return {
      id: Number(row['id']),
      userId: row['user_id'] != null ? Number(row['user_id']) : null,
      environment: row['environment'] as DarajaEnvironment,
      transactionId: String(row['transaction_id']),
      amount: String(row['amount']),
      receiverParty: String(row['receiver_party']),
      remarks: String(row['remarks']),
      conversationId: (row['conversation_id'] as string | null) ?? null,
      originatorConversationId: (row['originator_conversation_id'] as string | null) ?? null,
      status: row['status'] as 'PENDING' | 'COMPLETED' | 'FAILED',
      resultCode: (row['result_code'] as string | null) ?? null,
      resultDesc: (row['result_desc'] as string | null) ?? null,
      rawCallback: safeJsonParse(row['raw_callback']),
      createdAt: String(row['created_at']),
      updatedAt: String(row['updated_at']),
    };
  },

  async updateReversalByOriginatorId(
    originatorConversationId: string,
    patch: Partial<{
      status: 'PENDING' | 'COMPLETED' | 'FAILED';
      resultCode: string | null;
      resultDesc: string | null;
      rawCallback: unknown;
    }>,
    conversationId?: string,
  ): Promise<void> {
    const cleanOrig = originatorConversationId.trim();
    const cleanConv = conversationId?.trim() || '';
    if (!cleanOrig && !cleanConv) return;

    if (isPostgresConfigured()) {
      const db = await getPg();
      const whereClause =
        cleanOrig && cleanConv
          ? or(
              eq(schema.reversals.originatorConversationId, cleanOrig),
              eq(schema.reversals.conversationId, cleanConv),
            )
          : cleanOrig
            ? eq(schema.reversals.originatorConversationId, cleanOrig)
            : eq(schema.reversals.conversationId, cleanConv);
      const [updated] = await db
        .update(schema.reversals)
        .set({ ...patch, updatedAt: new Date() })
        .where(whereClause)
        .returning();
      if (updated && patch.status === 'COMPLETED') {
        await db
          .update(schema.mpesaTransactions)
          .set({ status: 'REVERSED', updatedAt: new Date() })
          .where(eq(schema.mpesaTransactions.mpesaReceiptNumber, updated.transactionId));
      }
      return;
    }
    const db = getSqlite();
    const sets: string[] = [];
    const params: (string | null)[] = [];
    if (patch.status !== undefined) {
      sets.push('status = ?');
      params.push(patch.status);
    }
    if (patch.resultCode !== undefined) {
      sets.push('result_code = ?');
      params.push(patch.resultCode);
    }
    if (patch.resultDesc !== undefined) {
      sets.push('result_desc = ?');
      params.push(patch.resultDesc);
    }
    if (patch.rawCallback !== undefined) {
      sets.push('raw_callback = ?');
      params.push(patch.rawCallback ? JSON.stringify(patch.rawCallback) : null);
    }
    sets.push('updated_at = ?');
    params.push(new Date().toISOString());
    if (cleanOrig && cleanConv) {
      db.prepare(
        `UPDATE reversals SET ${sets.join(', ')} WHERE originator_conversation_id = ? OR conversation_id = ?`,
      ).run(...params, cleanOrig, cleanConv);
    } else if (cleanOrig) {
      db.prepare(`UPDATE reversals SET ${sets.join(', ')} WHERE originator_conversation_id = ?`).run(
        ...params,
        cleanOrig,
      );
    } else {
      db.prepare(`UPDATE reversals SET ${sets.join(', ')} WHERE conversation_id = ?`).run(...params, cleanConv);
    }
    if (patch.status === 'COMPLETED') {
      const rev = (
        cleanOrig && cleanConv
          ? db
              .prepare(
                'SELECT transaction_id FROM reversals WHERE originator_conversation_id = ? OR conversation_id = ? LIMIT 1',
              )
              .get(cleanOrig, cleanConv)
          : cleanOrig
            ? db.prepare('SELECT transaction_id FROM reversals WHERE originator_conversation_id = ? LIMIT 1').get(cleanOrig)
            : db.prepare('SELECT transaction_id FROM reversals WHERE conversation_id = ? LIMIT 1').get(cleanConv)
      ) as { transaction_id?: string } | undefined;
      if (rev?.transaction_id) {
        db.prepare('UPDATE mpesa_transactions SET status = ?, updated_at = ? WHERE mpesa_receipt_number = ?').run(
          'REVERSED',
          new Date().toISOString(),
          rev.transaction_id,
        );
      }
    }
  },

  async listReversals(environment?: DarajaEnvironment): Promise<ReversalRecord[]> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const rows = environment
        ? await db
            .select()
            .from(schema.reversals)
            .where(eq(schema.reversals.environment, environment))
            .orderBy(desc(schema.reversals.createdAt))
            .limit(40)
        : await db.select().from(schema.reversals).orderBy(desc(schema.reversals.createdAt)).limit(40);
      return rows.map((r) => ({
        ...r,
        environment: r.environment as DarajaEnvironment,
        status: r.status as 'PENDING' | 'COMPLETED' | 'FAILED',
        createdAt: toIso(r.createdAt)!,
        updatedAt: toIso(r.updatedAt)!,
      }));
    }
    const db = getSqlite();
    const rows = (environment
      ? db.prepare('SELECT * FROM reversals WHERE environment = ? ORDER BY created_at DESC LIMIT 40').all(environment)
      : db.prepare('SELECT * FROM reversals ORDER BY created_at DESC LIMIT 40').all()) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: Number(row['id']),
      userId: row['user_id'] != null ? Number(row['user_id']) : null,
      environment: row['environment'] as DarajaEnvironment,
      transactionId: String(row['transaction_id']),
      amount: String(row['amount']),
      receiverParty: String(row['receiver_party']),
      remarks: String(row['remarks']),
      conversationId: (row['conversation_id'] as string | null) ?? null,
      originatorConversationId: (row['originator_conversation_id'] as string | null) ?? null,
      status: row['status'] as 'PENDING' | 'COMPLETED' | 'FAILED',
      resultCode: (row['result_code'] as string | null) ?? null,
      resultDesc: (row['result_desc'] as string | null) ?? null,
      rawCallback: safeJsonParse(row['raw_callback']),
      createdAt: String(row['created_at']),
      updatedAt: String(row['updated_at']),
    }));
  },

  async createBillInvoice(input: {
    userId: number | null;
    environment: DarajaEnvironment;
    externalReference: string;
    invoiceName: string;
    billedFullName: string;
    billedPhoneNumber: string;
    billedPeriod: string;
    accountReference: string;
    dueDate: string;
    amount: string;
    items: unknown;
    status: 'ISSUED' | 'PAID' | 'CANCELLED' | 'FAILED';
    rawResponse?: unknown;
  }): Promise<BillManagerInvoiceRecord> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const [row] = await db.insert(schema.billManagerInvoices).values(input).returning();
      return {
        ...row,
        environment: row.environment as DarajaEnvironment,
        status: row.status as 'ISSUED' | 'PAID' | 'CANCELLED' | 'FAILED',
        paidAt: toIso(row.paidAt),
        createdAt: toIso(row.createdAt)!,
      };
    }
    const db = getSqlite();
    const now = new Date().toISOString();
    const res = db
      .prepare(
        `INSERT INTO bill_manager_invoices (
          user_id, environment, external_reference, invoice_name, billed_full_name,
          billed_phone_number, billed_period, account_reference, due_date, amount,
          items, status, raw_response, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.userId,
        input.environment,
        input.externalReference,
        input.invoiceName,
        input.billedFullName,
        input.billedPhoneNumber,
        input.billedPeriod,
        input.accountReference,
        input.dueDate,
        input.amount,
        JSON.stringify(input.items),
        input.status,
        input.rawResponse ? JSON.stringify(input.rawResponse) : null,
        now,
      );
    const row = db
      .prepare('SELECT * FROM bill_manager_invoices WHERE id = ? LIMIT 1')
      .get(Number(res.lastInsertRowid)) as Record<string, unknown>;
    return {
      id: Number(row['id']),
      userId: row['user_id'] != null ? Number(row['user_id']) : null,
      environment: row['environment'] as DarajaEnvironment,
      externalReference: String(row['external_reference']),
      invoiceName: String(row['invoice_name']),
      billedFullName: String(row['billed_full_name']),
      billedPhoneNumber: String(row['billed_phone_number']),
      billedPeriod: String(row['billed_period']),
      accountReference: String(row['account_reference']),
      dueDate: String(row['due_date']),
      amount: String(row['amount']),
      items: safeJsonParse(row['items']),
      status: row['status'] as 'ISSUED' | 'PAID' | 'CANCELLED' | 'FAILED',
      mpesaReceiptNumber: (row['mpesa_receipt_number'] as string | null) ?? null,
      paidAt: (row['paid_at'] as string | null) ?? null,
      rawResponse: safeJsonParse(row['raw_response']),
      createdAt: String(row['created_at']),
    };
  },

  async updateBillInvoiceByRef(
    externalReference: string,
    patch: Partial<{
      status: 'ISSUED' | 'PAID' | 'CANCELLED' | 'FAILED';
      mpesaReceiptNumber: string | null;
      paidAt: Date | null;
      rawResponse: unknown;
    }>,
  ): Promise<void> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      await db
        .update(schema.billManagerInvoices)
        .set(patch)
        .where(eq(schema.billManagerInvoices.externalReference, externalReference));
      return;
    }
    const db = getSqlite();
    const sets: string[] = [];
    const params: (string | null)[] = [];
    if (patch.status !== undefined) {
      sets.push('status = ?');
      params.push(patch.status);
    }
    if (patch.mpesaReceiptNumber !== undefined) {
      sets.push('mpesa_receipt_number = ?');
      params.push(patch.mpesaReceiptNumber);
    }
    if (patch.paidAt !== undefined) {
      sets.push('paid_at = ?');
      params.push(patch.paidAt ? patch.paidAt.toISOString() : null);
    }
    if (patch.rawResponse !== undefined) {
      sets.push('raw_response = ?');
      params.push(patch.rawResponse ? JSON.stringify(patch.rawResponse) : null);
    }
    if (!sets.length) return;
    params.push(externalReference);
    db.prepare(`UPDATE bill_manager_invoices SET ${sets.join(', ')} WHERE external_reference = ?`).run(...params);
  },

  async listBillInvoices(environment?: DarajaEnvironment): Promise<BillManagerInvoiceRecord[]> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const rows = environment
        ? await db
            .select()
            .from(schema.billManagerInvoices)
            .where(eq(schema.billManagerInvoices.environment, environment))
            .orderBy(desc(schema.billManagerInvoices.createdAt))
            .limit(60)
        : await db
            .select()
            .from(schema.billManagerInvoices)
            .orderBy(desc(schema.billManagerInvoices.createdAt))
            .limit(60);
      return rows.map((r) => ({
        ...r,
        environment: r.environment as DarajaEnvironment,
        status: r.status as 'ISSUED' | 'PAID' | 'CANCELLED' | 'FAILED',
        paidAt: toIso(r.paidAt),
        createdAt: toIso(r.createdAt)!,
      }));
    }
    const db = getSqlite();
    const rows = (environment
      ? db
          .prepare('SELECT * FROM bill_manager_invoices WHERE environment = ? ORDER BY created_at DESC LIMIT 60')
          .all(environment)
      : db.prepare('SELECT * FROM bill_manager_invoices ORDER BY created_at DESC LIMIT 60').all()) as Record<
      string,
      unknown
    >[];
    return rows.map((row) => ({
      id: Number(row['id']),
      userId: row['user_id'] != null ? Number(row['user_id']) : null,
      environment: row['environment'] as DarajaEnvironment,
      externalReference: String(row['external_reference']),
      invoiceName: String(row['invoice_name']),
      billedFullName: String(row['billed_full_name']),
      billedPhoneNumber: String(row['billed_phone_number']),
      billedPeriod: String(row['billed_period']),
      accountReference: String(row['account_reference']),
      dueDate: String(row['due_date']),
      amount: String(row['amount']),
      items: safeJsonParse(row['items']),
      status: row['status'] as 'ISSUED' | 'PAID' | 'CANCELLED' | 'FAILED',
      mpesaReceiptNumber: (row['mpesa_receipt_number'] as string | null) ?? null,
      paidAt: (row['paid_at'] as string | null) ?? null,
      rawResponse: safeJsonParse(row['raw_response']),
      createdAt: String(row['created_at']),
    }));
  },

  async logDarajaError(input: {
    environment: DarajaEnvironment;
    apiDomain: ApiDomain;
    errorCode?: string | null;
    errorMessage: string;
    httpStatus?: number | null;
    correlationId?: string | null;
    requestPayload?: unknown;
    responsePayload?: unknown;
  }): Promise<DarajaErrorLogRecord> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const [row] = await db
        .insert(schema.darajaErrorLogs)
        .values({
          environment: input.environment,
          apiDomain: input.apiDomain,
          errorCode: input.errorCode ?? null,
          errorMessage: input.errorMessage,
          httpStatus: input.httpStatus ?? null,
          correlationId: input.correlationId ?? null,
          requestPayload: input.requestPayload ?? null,
          responsePayload: input.responsePayload ?? null,
          resolved: false,
        })
        .returning();
      return {
        ...row,
        environment: row.environment as DarajaEnvironment,
        apiDomain: row.apiDomain as ApiDomain,
        createdAt: toIso(row.createdAt)!,
      };
    }
    const db = getSqlite();
    const now = new Date().toISOString();
    const res = db
      .prepare(
        `INSERT INTO daraja_error_logs (
          environment, api_domain, error_code, error_message, http_status,
          correlation_id, request_payload, response_payload, resolved, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      )
      .run(
        input.environment,
        input.apiDomain,
        input.errorCode ?? null,
        input.errorMessage,
        input.httpStatus ?? null,
        input.correlationId ?? null,
        input.requestPayload ? JSON.stringify(input.requestPayload) : null,
        input.responsePayload ? JSON.stringify(input.responsePayload) : null,
        now,
      );
    const row = db
      .prepare('SELECT * FROM daraja_error_logs WHERE id = ? LIMIT 1')
      .get(Number(res.lastInsertRowid)) as Record<string, unknown>;
    return {
      id: Number(row['id']),
      environment: row['environment'] as DarajaEnvironment,
      apiDomain: row['api_domain'] as ApiDomain,
      errorCode: (row['error_code'] as string | null) ?? null,
      errorMessage: String(row['error_message']),
      httpStatus: row['http_status'] != null ? Number(row['http_status']) : null,
      correlationId: (row['correlation_id'] as string | null) ?? null,
      requestPayload: safeJsonParse(row['request_payload']),
      responsePayload: safeJsonParse(row['response_payload']),
      resolved: Boolean(row['resolved']),
      createdAt: String(row['created_at']),
    };
  },

  async listDarajaErrors(environment?: DarajaEnvironment): Promise<DarajaErrorLogRecord[]> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const rows = environment
        ? await db
            .select()
            .from(schema.darajaErrorLogs)
            .where(eq(schema.darajaErrorLogs.environment, environment))
            .orderBy(desc(schema.darajaErrorLogs.createdAt))
            .limit(60)
        : await db.select().from(schema.darajaErrorLogs).orderBy(desc(schema.darajaErrorLogs.createdAt)).limit(60);
      return rows.map((r) => ({
        ...r,
        environment: r.environment as DarajaEnvironment,
        apiDomain: r.apiDomain as ApiDomain,
        createdAt: toIso(r.createdAt)!,
      }));
    }
    const db = getSqlite();
    const rows = (environment
      ? db
          .prepare('SELECT * FROM daraja_error_logs WHERE environment = ? ORDER BY created_at DESC LIMIT 60')
          .all(environment)
      : db.prepare('SELECT * FROM daraja_error_logs ORDER BY created_at DESC LIMIT 60').all()) as Record<
      string,
      unknown
    >[];
    return rows.map((row) => ({
      id: Number(row['id']),
      environment: row['environment'] as DarajaEnvironment,
      apiDomain: row['api_domain'] as ApiDomain,
      errorCode: (row['error_code'] as string | null) ?? null,
      errorMessage: String(row['error_message']),
      httpStatus: row['http_status'] != null ? Number(row['http_status']) : null,
      correlationId: (row['correlation_id'] as string | null) ?? null,
      requestPayload: safeJsonParse(row['request_payload']),
      responsePayload: safeJsonParse(row['response_payload']),
      resolved: Boolean(row['resolved']),
      createdAt: String(row['created_at']),
    }));
  },

  async resolveErrorLog(id: number): Promise<void> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      await db.update(schema.darajaErrorLogs).set({ resolved: true }).where(eq(schema.darajaErrorLogs.id, id));
      return;
    }
    const db = getSqlite();
    db.prepare('UPDATE daraja_error_logs SET resolved = 1 WHERE id = ?').run(id);
  },

  async resolveAllErrorLogs(environment: DarajaEnvironment): Promise<void> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      await db
        .update(schema.darajaErrorLogs)
        .set({ resolved: true })
        .where(and(eq(schema.darajaErrorLogs.environment, environment), eq(schema.darajaErrorLogs.resolved, false)));
      return;
    }
    const db = getSqlite();
    db.prepare('UPDATE daraja_error_logs SET resolved = 1 WHERE environment = ? AND resolved = 0').run(environment);
  },

  async getDarajaSettings(environment: DarajaEnvironment): Promise<DarajaSettingsRecord | null> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      const [row] = await db
        .select()
        .from(schema.darajaSettings)
        .where(eq(schema.darajaSettings.environment, environment))
        .limit(1);
      if (!row) return null;
      return {
        ...row,
        environment: row.environment as DarajaEnvironment,
        updatedAt: toIso(row.updatedAt)!,
      };
    }
    const db = getSqlite();
    const row = db
      .prepare('SELECT * FROM daraja_settings WHERE environment = ? LIMIT 1')
      .get(environment) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: Number(row['id']),
      environment: row['environment'] as DarajaEnvironment,
      shortcode: (row['shortcode'] as string | null) ?? null,
      consumerKeyEnc: (row['consumer_key_enc'] as string | null) ?? null,
      consumerSecretEnc: (row['consumer_secret_enc'] as string | null) ?? null,
      passkeyEnc: (row['passkey_enc'] as string | null) ?? null,
      initiatorName: (row['initiator_name'] as string | null) ?? null,
      securityCredentialEnc: (row['security_credential_enc'] as string | null) ?? null,
      initiatorPasswordEnc: (row['initiator_password_enc'] as string | null) ?? null,
      certPem: (row['cert_pem'] as string | null) ?? null,
      billManagerKeyEnc: (row['bill_manager_key_enc'] as string | null) ?? null,
      callbackBaseUrl: (row['callback_base_url'] as string | null) ?? null,
      updatedBy: row['updated_by'] != null ? Number(row['updated_by']) : null,
      updatedAt: String(row['updated_at']),
    };
  },

  async upsertDarajaSettings(
    environment: DarajaEnvironment,
    patch: Partial<{
      shortcode: string | null;
      consumerKeyEnc: string | null;
      consumerSecretEnc: string | null;
      passkeyEnc: string | null;
      initiatorName: string | null;
      securityCredentialEnc: string | null;
      initiatorPasswordEnc: string | null;
      certPem: string | null;
      billManagerKeyEnc: string | null;
      callbackBaseUrl: string | null;
    }>,
    updatedBy: number | null = null,
  ): Promise<DarajaSettingsRecord> {
    const existing = await this.getDarajaSettings(environment);
    const resolvedUpdatedBy = updatedBy ?? null;
    const merged = {
      shortcode: patch.shortcode !== undefined ? patch.shortcode : existing?.shortcode ?? null,
      consumerKeyEnc: patch.consumerKeyEnc !== undefined ? patch.consumerKeyEnc : existing?.consumerKeyEnc ?? null,
      consumerSecretEnc:
        patch.consumerSecretEnc !== undefined ? patch.consumerSecretEnc : existing?.consumerSecretEnc ?? null,
      passkeyEnc: patch.passkeyEnc !== undefined ? patch.passkeyEnc : existing?.passkeyEnc ?? null,
      initiatorName: patch.initiatorName !== undefined ? patch.initiatorName : existing?.initiatorName ?? null,
      securityCredentialEnc:
        patch.securityCredentialEnc !== undefined
          ? patch.securityCredentialEnc
          : existing?.securityCredentialEnc ?? null,
      initiatorPasswordEnc:
        patch.initiatorPasswordEnc !== undefined ? patch.initiatorPasswordEnc : existing?.initiatorPasswordEnc ?? null,
      certPem: patch.certPem !== undefined ? patch.certPem : existing?.certPem ?? null,
      billManagerKeyEnc:
        patch.billManagerKeyEnc !== undefined ? patch.billManagerKeyEnc : existing?.billManagerKeyEnc ?? null,
      callbackBaseUrl: patch.callbackBaseUrl !== undefined ? patch.callbackBaseUrl : existing?.callbackBaseUrl ?? null,
    };

    if (isPostgresConfigured()) {
      const db = await getPg();
      const [row] = await db
        .insert(schema.darajaSettings)
        .values({
          environment,
          ...merged,
          updatedBy: resolvedUpdatedBy,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: schema.darajaSettings.environment,
          set: {
            ...merged,
            updatedBy: resolvedUpdatedBy,
            updatedAt: new Date(),
          },
        })
        .returning();
      return {
        ...row!,
        environment: row!.environment as DarajaEnvironment,
        updatedAt: toIso(row!.updatedAt)!,
      };
    }

    const db = getSqlite();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO daraja_settings (
        environment, shortcode, consumer_key_enc, consumer_secret_enc, passkey_enc,
        initiator_name, security_credential_enc, initiator_password_enc, cert_pem,
        bill_manager_key_enc, callback_base_url, updated_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(environment) DO UPDATE SET
        shortcode = excluded.shortcode,
        consumer_key_enc = excluded.consumer_key_enc,
        consumer_secret_enc = excluded.consumer_secret_enc,
        passkey_enc = excluded.passkey_enc,
        initiator_name = excluded.initiator_name,
        security_credential_enc = excluded.security_credential_enc,
        initiator_password_enc = excluded.initiator_password_enc,
        cert_pem = excluded.cert_pem,
        bill_manager_key_enc = excluded.bill_manager_key_enc,
        callback_base_url = excluded.callback_base_url,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at`,
    ).run(
      environment,
      merged.shortcode,
      merged.consumerKeyEnc,
      merged.consumerSecretEnc,
      merged.passkeyEnc,
      merged.initiatorName,
      merged.securityCredentialEnc,
      merged.initiatorPasswordEnc,
      merged.certPem,
      merged.billManagerKeyEnc,
      merged.callbackBaseUrl,
      resolvedUpdatedBy,
      now,
    );
    return (await this.getDarajaSettings(environment))!;
  },

  async deleteDarajaSettings(environment: DarajaEnvironment): Promise<void> {
    if (isPostgresConfigured()) {
      const db = await getPg();
      await db.delete(schema.darajaSettings).where(eq(schema.darajaSettings.environment, environment));
      return;
    }
    const db = getSqlite();
    db.prepare('DELETE FROM daraja_settings WHERE environment = ?').run(environment);
  },
};
