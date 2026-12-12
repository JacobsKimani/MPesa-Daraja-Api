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

let pgPool: NeonPool | null = null;
let pgDb: ReturnType<typeof drizzle<typeof schema>> | null = null;
let pgInitPromise: Promise<void> | null = null;

function resolveConnectionString(): { url: string; mode: 'pooled' | 'direct_fallback' } {
  const pooled = process.env['DATABASE_URL']?.trim();
  if (pooled) return { url: pooled, mode: 'pooled' };
  const direct = process.env['DIRECT_DATABASE_URL']?.trim();
  if (direct) return { url: direct, mode: 'direct_fallback' };
  throw new Error(
    'Neon PostgreSQL connection string missing. Set DATABASE_URL (pooled) and DIRECT_DATABASE_URL (direct) in server/.env.',
  );
}

function toIso(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  return val;
}

async function getPg() {
  if (!pgPool || !pgDb) {
    const { url } = resolveConnectionString();
    pgPool = new NeonPool({
      connectionString: url,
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
      const ddlPool =
        directConn && directConn !== process.env['DATABASE_URL']?.trim()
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
        if (ddlPool !== pgPool) {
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

function mapPgUser(row: typeof schema.users.$inferSelect): UserRecord {
  return {
    ...row,
    role: row.role as UserRole,
    lastLoginAt: toIso(row.lastLoginAt),
    createdAt: toIso(row.createdAt)!,
    updatedAt: toIso(row.updatedAt)!,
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

export const dbRepo = {
  getEngineName(): 'postgresql' {
    return 'postgresql';
  },

  getConnectionMode(): 'pooled' | 'direct_fallback' | 'missing' {
    if (process.env['DATABASE_URL']?.trim()) return 'pooled';
    if (process.env['DIRECT_DATABASE_URL']?.trim()) return 'direct_fallback';
    return 'missing';
  },

  async ensureReady(): Promise<void> {
    await getPg();
  },

  async countUsers(): Promise<number> {
    const db = await getPg();
    const rows = await db.select({ count: sql<number>`count(*)::int` }).from(schema.users);
    return rows[0]?.count ?? 0;
  },

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const normalized = email.trim().toLowerCase();
    const db = await getPg();
    const [row] = await db.select().from(schema.users).where(eq(schema.users.email, normalized)).limit(1);
    return row ? mapPgUser(row) : null;
  },

  async getUserById(id: number): Promise<UserRecord | null> {
    const db = await getPg();
    const [row] = await db.select().from(schema.users).where(eq(schema.users.id, id)).limit(1);
    return row ? mapPgUser(row) : null;
  },

  async createUser(input: {
    email: string;
    displayName: string;
    passwordHash: string;
    role: UserRole;
  }): Promise<SafeUserRecord> {
    const email = input.email.trim().toLowerCase();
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
    return toSafeUser(mapPgUser(row));
  },

  async listUsers(): Promise<SafeUserRecord[]> {
    const db = await getPg();
    const rows = await db.select().from(schema.users).orderBy(desc(schema.users.createdAt));
    return rows.map((row) => toSafeUser(mapPgUser(row)));
  },

  async updateUser(
    id: number,
    patch: Partial<{ role: UserRole; isActive: boolean; passwordHash: string; lastLoginAt: Date; displayName: string }>,
  ): Promise<SafeUserRecord | null> {
    const db = await getPg();
    const [row] = await db
      .update(schema.users)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(schema.users.id, id))
      .returning();
    return row ? toSafeUser(mapPgUser(row)) : null;
  },

  async createSession(input: {
    userId: number;
    tokenId: string;
    ipAddress: string | null;
    userAgent: string | null;
    expiresAt: Date;
  }): Promise<void> {
    const db = await getPg();
    await db.insert(schema.userSessions).values(input);
  },

  async getActiveSession(tokenId: string): Promise<{ session: UserSessionRecord; user: UserRecord } | null> {
    const now = new Date();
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
      user: mapPgUser(row.user),
    };
  },

  async listSessions(userId?: number): Promise<(UserSessionRecord & { userEmail: string; userName: string })[]> {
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
  },

  async revokeSessionByTokenId(tokenId: string): Promise<void> {
    const db = await getPg();
    await db.update(schema.userSessions).set({ revokedAt: new Date() }).where(eq(schema.userSessions.tokenId, tokenId));
  },

  async revokeSessionById(sessionId: number, userId?: number): Promise<void> {
    const db = await getPg();
    const cond = userId
      ? and(eq(schema.userSessions.id, sessionId), eq(schema.userSessions.userId, userId))
      : eq(schema.userSessions.id, sessionId);
    await db.update(schema.userSessions).set({ revokedAt: new Date() }).where(cond);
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
  },

  async getTransactionByCheckoutId(checkoutRequestId: string): Promise<MpesaTransactionRecord | null> {
    const db = await getPg();
    const [row] = await db
      .select()
      .from(schema.mpesaTransactions)
      .where(eq(schema.mpesaTransactions.checkoutRequestId, checkoutRequestId))
      .limit(1);
    return row ? mapPgTx(row) : null;
  },

  async getTransactionByMerchantId(merchantRequestId: string): Promise<MpesaTransactionRecord | null> {
    const db = await getPg();
    const [row] = await db
      .select()
      .from(schema.mpesaTransactions)
      .where(eq(schema.mpesaTransactions.merchantRequestId, merchantRequestId))
      .limit(1);
    return row ? mapPgTx(row) : null;
  },

  async listActiveAutoQueryTransactions(): Promise<MpesaTransactionRecord[]> {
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
    const db = await getPg();
    const [row] = await db
      .update(schema.mpesaTransactions)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(schema.mpesaTransactions.checkoutRequestId, checkoutRequestId))
      .returning();
    return row ? mapPgTx(row) : null;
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
  },

  async getTransactionByReceipt(receipt: string): Promise<MpesaTransactionRecord | null> {
    const db = await getPg();
    const [row] = await db
      .select()
      .from(schema.mpesaTransactions)
      .where(eq(schema.mpesaTransactions.mpesaReceiptNumber, receipt))
      .limit(1);
    return row ? mapPgTx(row) : null;
  },

  async listTransactions(filters?: {
    environment?: DarajaEnvironment;
    category?: TxCategory;
    limit?: number;
  }): Promise<MpesaTransactionRecord[]> {
    const lim = Math.min(filters?.limit ?? 100, 250);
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
  },

  async upsertHakikisha(input: {
    lookupType: HakikishaType;
    identifier: string;
    registeredName: string;
    isActive?: boolean;
  }): Promise<HakikishaRecord> {
    const cleanId = input.identifier.trim();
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
  },

  async findHakikisha(lookupType: HakikishaType, identifier: string): Promise<HakikishaRecord | null> {
    const cleanId = identifier.trim();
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
  },

  async listHakikisha(lookupType?: HakikishaType): Promise<HakikishaRecord[]> {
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
  },

  async deleteHakikisha(id: number): Promise<void> {
    const db = await getPg();
    await db.delete(schema.hakikishaRegistry).where(eq(schema.hakikishaRegistry.id, id));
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
    const db = await getPg();
    const [row] = await db.insert(schema.pullReconciliations).values(input).returning();
    return {
      ...row,
      environment: row.environment as DarajaEnvironment,
      status: row.status as PullReconciliationRecord['status'],
      createdAt: toIso(row.createdAt)!,
    };
  },

  async listPullReconciliations(environment?: DarajaEnvironment): Promise<PullReconciliationRecord[]> {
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
  },

  async listBalances(environment?: DarajaEnvironment): Promise<AccountBalanceRecord[]> {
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
  },

  async listReversals(environment?: DarajaEnvironment): Promise<ReversalRecord[]> {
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
    const db = await getPg();
    const [row] = await db.insert(schema.billManagerInvoices).values(input).returning();
    return {
      ...row,
      environment: row.environment as DarajaEnvironment,
      status: row.status as 'ISSUED' | 'PAID' | 'CANCELLED' | 'FAILED',
      paidAt: toIso(row.paidAt),
      createdAt: toIso(row.createdAt)!,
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
    const db = await getPg();
    await db
      .update(schema.billManagerInvoices)
      .set(patch)
      .where(eq(schema.billManagerInvoices.externalReference, externalReference));
  },

  async listBillInvoices(environment?: DarajaEnvironment): Promise<BillManagerInvoiceRecord[]> {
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
  },

  async listDarajaErrors(environment?: DarajaEnvironment): Promise<DarajaErrorLogRecord[]> {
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
  },

  async resolveErrorLog(id: number): Promise<void> {
    const db = await getPg();
    await db.update(schema.darajaErrorLogs).set({ resolved: true }).where(eq(schema.darajaErrorLogs.id, id));
  },

  async resolveAllErrorLogs(environment: DarajaEnvironment): Promise<void> {
    const db = await getPg();
    await db
      .update(schema.darajaErrorLogs)
      .set({ resolved: true })
      .where(and(eq(schema.darajaErrorLogs.environment, environment), eq(schema.darajaErrorLogs.resolved, false)));
  },

  async getDarajaSettings(environment: DarajaEnvironment): Promise<DarajaSettingsRecord | null> {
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
  },

  async deleteDarajaSettings(environment: DarajaEnvironment): Promise<void> {
    const db = await getPg();
    await db.delete(schema.darajaSettings).where(eq(schema.darajaSettings.environment, environment));
  },
};
