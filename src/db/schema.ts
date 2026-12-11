import {
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('operator'), // 'admin' | 'operator'
  isActive: boolean('is_active').notNull().default(true),
  lastLoginAt: timestamp('last_login_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const userSessions = pgTable('user_sessions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  tokenId: text('token_id').notNull().unique(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  expiresAt: timestamp('expires_at').notNull(),
  revokedAt: timestamp('revoked_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const mpesaTransactions = pgTable('mpesa_transactions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  txCategory: text('tx_category').notNull(), // 'STK_PUSH' | 'C2B' | 'B2C'
  environment: text('environment').notNull().default('sandbox'), // 'sandbox' | 'production'
  merchantRequestId: text('merchant_request_id'),
  checkoutRequestId: text('checkout_request_id').unique(),
  conversationId: text('conversation_id'),
  originatorConversationId: text('originator_conversation_id').unique(),
  mpesaReceiptNumber: text('mpesa_receipt_number').unique(),
  phoneNumber: text('phone_number').notNull(),
  shortcode: text('shortcode').notNull(),
  accountReference: text('account_reference'),
  commandId: text('command_id'),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  status: text('status').notNull().default('PENDING'), // 'PENDING' | 'COMPLETED' | 'FAILED' | 'TIMEOUT' | 'REVERSED'
  hakikishaVerified: boolean('hakikisha_verified').notNull().default(false),
  hakikishaAccountName: text('hakikisha_account_name'),
  resultCode: text('result_code'),
  resultDesc: text('result_desc'),
  rawRequest: jsonb('raw_request'),
  rawCallback: jsonb('raw_callback'),
  transTime: text('trans_time'),
  autoQueryEnabled: boolean('auto_query_enabled').notNull().default(false),
  autoQueryIntervalSec: integer('auto_query_interval_sec').notNull().default(10),
  autoQueryRetries: integer('auto_query_retries').notNull().default(0),
  autoQueryMaxRetries: integer('auto_query_max_retries').notNull().default(3),
  autoQueryStatus: text('auto_query_status').notNull().default('IDLE'),
  autoQueryNextRunAt: timestamp('auto_query_next_run_at'),
  autoQueryLastAttemptAt: timestamp('auto_query_last_attempt_at'),
  autoQueryLastError: text('auto_query_last_error'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const hakikishaRegistry = pgTable(
  'hakikisha_registry',
  {
    id: serial('id').primaryKey(),
    lookupType: text('lookup_type').notNull(), // 'C2B_ACCOUNT' | 'B2C_RECIPIENT'
    identifier: text('identifier').notNull(),
    registeredName: text('registered_name').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    lastVerifiedAt: timestamp('last_verified_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('hakikisha_type_identifier_idx').on(table.lookupType, table.identifier),
  ],
);

export const pullReconciliations = pgTable('pull_reconciliations', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  environment: text('environment').notNull().default('sandbox'),
  shortcode: text('shortcode').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  totalPulled: integer('total_pulled').notNull().default(0),
  matchedCount: integer('matched_count').notNull().default(0),
  recoveredCount: integer('recovered_count').notNull().default(0),
  discrepancyCount: integer('discrepancy_count').notNull().default(0),
  pulledPayload: jsonb('pulled_payload'),
  status: text('status').notNull().default('RUNNING'), // 'RUNNING' | 'COMPLETED' | 'FAILED'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const accountBalances = pgTable('account_balances', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  environment: text('environment').notNull().default('sandbox'),
  shortcode: text('shortcode').notNull(),
  conversationId: text('conversation_id'),
  originatorConversationId: text('originator_conversation_id').unique(),
  workingBalance: numeric('working_balance', { precision: 14, scale: 2 }),
  utilityBalance: numeric('utility_balance', { precision: 14, scale: 2 }),
  chargesPaidBalance: numeric('charges_paid_balance', { precision: 14, scale: 2 }),
  merchantAccountBalance: numeric('merchant_account_balance', { precision: 14, scale: 2 }),
  rawResult: jsonb('raw_result'),
  status: text('status').notNull().default('PENDING'), // 'PENDING' | 'COMPLETED' | 'FAILED'
  queriedAt: timestamp('queried_at').defaultNow().notNull(),
});

export const reversals = pgTable('reversals', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  environment: text('environment').notNull().default('sandbox'),
  transactionId: text('transaction_id').notNull(),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  receiverParty: text('receiver_party').notNull(),
  remarks: text('remarks').notNull(),
  conversationId: text('conversation_id'),
  originatorConversationId: text('originator_conversation_id').unique(),
  status: text('status').notNull().default('PENDING'), // 'PENDING' | 'COMPLETED' | 'FAILED'
  resultCode: text('result_code'),
  resultDesc: text('result_desc'),
  rawCallback: jsonb('raw_callback'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const billManagerInvoices = pgTable('bill_manager_invoices', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  environment: text('environment').notNull().default('sandbox'),
  externalReference: text('external_reference').notNull().unique(),
  invoiceName: text('invoice_name').notNull(),
  billedFullName: text('billed_full_name').notNull(),
  billedPhoneNumber: text('billed_phone_number').notNull(),
  billedPeriod: text('billed_period').notNull(),
  accountReference: text('account_reference').notNull(),
  dueDate: text('due_date').notNull(),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  items: jsonb('items').notNull(),
  status: text('status').notNull().default('ISSUED'), // 'ISSUED' | 'PAID' | 'CANCELLED' | 'FAILED'
  mpesaReceiptNumber: text('mpesa_receipt_number'),
  paidAt: timestamp('paid_at'),
  rawResponse: jsonb('raw_response'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const darajaErrorLogs = pgTable('daraja_error_logs', {
  id: serial('id').primaryKey(),
  environment: text('environment').notNull().default('sandbox'),
  apiDomain: text('api_domain').notNull(), // 'OAUTH' | 'STK' | 'STK_QUERY' | 'C2B' | 'B2C' | 'PULL' | 'BALANCE' | 'REVERSAL' | 'BILL_MANAGER' | 'WEBHOOK'
  errorCode: text('error_code'),
  errorMessage: text('error_message').notNull(),
  httpStatus: integer('http_status'),
  correlationId: text('correlation_id'),
  requestPayload: jsonb('request_payload'),
  responsePayload: jsonb('response_payload'),
  resolved: boolean('resolved').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const darajaSettings = pgTable('daraja_settings', {
  id: serial('id').primaryKey(),
  environment: text('environment').notNull().unique(), // 'sandbox' | 'production'
  shortcode: text('shortcode'),
  consumerKeyEnc: text('consumer_key_enc'),
  consumerSecretEnc: text('consumer_secret_enc'),
  passkeyEnc: text('passkey_enc'),
  initiatorName: text('initiator_name'),
  securityCredentialEnc: text('security_credential_enc'),
  initiatorPasswordEnc: text('initiator_password_enc'),
  certPem: text('cert_pem'),
  billManagerKeyEnc: text('bill_manager_key_enc'),
  callbackBaseUrl: text('callback_base_url'),
  updatedBy: integer('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

