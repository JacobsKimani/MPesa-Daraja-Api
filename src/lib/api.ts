import { useAppStore, type AuthUser, type DarajaEnvironment, type UserRole } from '../store/useAppStore.ts';

export class ApiError extends Error {
  status: number;
  errorCode?: string | null;
  details?: unknown;
  requestId?: string | null;
  traceId?: string | null;

  constructor(
    message: string,
    status: number,
    errorCode?: string | null,
    details?: unknown,
    requestId?: string | null,
    traceId?: string | null,
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errorCode = errorCode;
    this.details = details;
    this.requestId = requestId;
    this.traceId = traceId;
  }
}

let inMemoryTraceId: string | null = null;

function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function getClientTraceId(): string {
  if (inMemoryTraceId) return inMemoryTraceId;
  try {
    const existing = window.sessionStorage.getItem('daraja_trace_id');
    if (existing) {
      inMemoryTraceId = existing;
      return existing;
    }
    const created = createUuid();
    window.sessionStorage.setItem('daraja_trace_id', created);
    inMemoryTraceId = created;
    return created;
  } catch {
    inMemoryTraceId = createUuid();
    return inMemoryTraceId;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const { token, clearAuthSession } = useAppStore.getState();
  const headers = new Headers(options.headers);
  const outgoingRequestId = headers.get('X-Request-Id') || createUuid();
  const outgoingTraceId = headers.get('X-Trace-Id') || getClientTraceId();
  headers.set('X-Request-Id', outgoingRequestId);
  headers.set('X-Trace-Id', outgoingTraceId);

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...options, headers });
  const responseRequestId = res.headers.get('X-Request-Id') || outgoingRequestId;
  const responseTraceId = res.headers.get('X-Trace-Id') || outgoingTraceId;
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    if (res.ok) {
      throw new ApiError(
        'Server returned an unexpected non-JSON response.',
        res.status,
        null,
        undefined,
        responseRequestId,
        responseTraceId,
      );
    }
    data = { error: text };
  }

  if (res.status === 401 && token) {
    clearAuthSession();
  }

  if (!res.ok) {
    throw new ApiError(
      (data['error'] as string) || `Request failed with status ${res.status}`,
      res.status,
      (data['errorCode'] as string | null) ?? null,
      data['details'],
      (data['requestId'] as string | null) ?? responseRequestId,
      (data['traceId'] as string | null) ?? responseTraceId,
    );
  }

  return data as T;
}

export interface DarajaCallbackUrls {
  stkCallbackUrl: string;
  c2bConfirmationUrl: string;
  c2bValidationUrl: string;
  b2cResultUrl: string;
  b2cTimeoutUrl: string;
  balanceResultUrl: string;
  balanceTimeoutUrl: string;
  reversalResultUrl: string;
  reversalTimeoutUrl: string;
  pullCallbackUrl: string;
  billManagerCallbackUrl: string;
}

export interface DarajaReadiness {
  environment: DarajaEnvironment;
  baseUrl: string;
  appUrlConfigured: boolean;
  callbackBaseUrlSource?: 'database' | 'env' | 'request' | 'default';
  webhookBaseUrl: string;
  callbackUrls?: DarajaCallbackUrls;
  shortcodeMasked: string | null;
  hasOAuth: boolean;
  hasStk: boolean;
  hasC2b: boolean;
  hasB2cAndSecurity: boolean;
  hasBillManager: boolean;
  hasSecurityCredential: boolean;
  missingKeys: string[];
}

export interface SecretFieldStatus {
  configured: boolean;
  source: 'database' | 'none';
  masked: string | null;
}

export interface MaskedDarajaSettings {
  environment: DarajaEnvironment;
  shortcode: string;
  shortcodeValue: string;
  shortcodeSource: 'database' | 'none';
  callbackBaseUrl: string;
  callbackBaseUrlSource: 'database' | 'env' | 'request' | 'default';
  initiatorName: string;
  initiatorNameSource: 'database' | 'none';
  certSource: 'database' | 'default_sandbox_cer' | 'none';
  certPemConfigured: boolean;
  certMasked: string | null;
  consumerKey: SecretFieldStatus;
  consumerSecret: SecretFieldStatus;
  passkey: SecretFieldStatus;
  securityCredential: SecretFieldStatus;
  initiatorPassword: SecretFieldStatus;
  billManagerKey: SecretFieldStatus;
  updatedAt: string | null;
  readiness: DarajaReadiness;
}

export type AutoQueryStatus =
  | 'IDLE'
  | 'SCHEDULED'
  | 'QUERYING'
  | 'COMPLETED_TERMINAL'
  | 'COMPLETED_BY_CALLBACK'
  | 'EXHAUSTED'
  | 'CANCELLED'
  | 'STOPPED_ERROR';

export interface MpesaTransaction {
  id: number;
  userId: number | null;
  txCategory: 'STK_PUSH' | 'C2B' | 'B2C';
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
  status: 'PENDING' | 'COMPLETED' | 'FAILED' | 'TIMEOUT' | 'REVERSED';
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

export interface HakikishaEntry {
  id: number;
  lookupType: 'C2B_ACCOUNT' | 'B2C_RECIPIENT';
  identifier: string;
  registeredName: string;
  isActive: boolean;
  lastVerifiedAt: string | null;
  createdAt: string;
}

export interface PullReconciliationRun {
  id: number;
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

export interface AccountBalanceSnapshot {
  id: number;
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

export interface ReversalItem {
  id: number;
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
}

export interface BillInvoice {
  id: number;
  environment: DarajaEnvironment;
  externalReference: string;
  invoiceName: string;
  billedFullName: string;
  billedPhoneNumber: string;
  billedPeriod: string;
  accountReference: string;
  dueDate: string;
  amount: string;
  items: { itemName: string; amount: number }[];
  status: 'ISSUED' | 'PAID' | 'CANCELLED' | 'FAILED';
  mpesaReceiptNumber: string | null;
  paidAt: string | null;
  rawResponse: unknown;
  createdAt: string;
}

export interface DarajaErrorItem {
  id: number;
  environment: DarajaEnvironment;
  apiDomain: string;
  errorCode: string | null;
  errorMessage: string;
  httpStatus: number | null;
  correlationId: string | null;
  requestPayload: unknown;
  responsePayload: unknown;
  resolved: boolean;
  createdAt: string;
}

export interface OperatorSession {
  id: number;
  userId: number;
  tokenId: string;
  ipAddress: string | null;
  userAgent: string | null;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
  userEmail: string;
  userName: string;
}

export interface DashboardSummary {
  kpis: {
    totalCollected: number;
    totalDisbursed: number;
    netFlow: number;
    successRate: number;
    totalTransactions: number;
    completedCount: number;
    pendingCount: number;
    failedCount: number;
    unresolvedErrors: number;
    paidInvoices: number;
  };
  latestBalance: AccountBalanceSnapshot | null;
  cashflowSeries: { date: string; collections: number; disbursements: number }[];
  recentTransactions: MpesaTransaction[];
  recentErrors: DarajaErrorItem[];
}

export const api = {
  getBootstrapStatus: () =>
    request<{ needsBootstrap: boolean; requiresPasscode: boolean; databaseEngine: string }>(
      '/api/auth/bootstrap-status',
    ),
  bootstrapAdmin: (body: { email: string; displayName: string; password: string; adminPasscode?: string }) =>
    request<{ token: string; user: AuthUser }>('/api/auth/bootstrap', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  login: (body: { email: string; password: string }) =>
    request<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    request<{ ok: boolean }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listUsers: () => request<{ users: AuthUser[] }>('/api/users'),
  createUser: (body: { email: string; displayName: string; password: string; role: UserRole }) =>
    request<{ user: AuthUser }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateUser: (id: number, body: { role?: UserRole; isActive?: boolean; newPassword?: string }) =>
    request<{ user: AuthUser }>(`/api/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  listSessions: () => request<{ sessions: OperatorSession[] }>('/api/sessions'),
  revokeSession: (id: number) => request<{ ok: boolean }>(`/api/sessions/${id}/revoke`, { method: 'POST' }),

  getDarajaStatus: (env: DarajaEnvironment) =>
    request<{ readiness: DarajaReadiness; databaseEngine: string }>(`/api/daraja/status?env=${env}`),

  getDarajaSettings: (env: DarajaEnvironment) =>
    request<{ settings: MaskedDarajaSettings; databaseEngine: string }>(`/api/daraja/settings?env=${env}`),

  saveDarajaSettings: (body: {
    environment: DarajaEnvironment;
    shortcode?: string;
    consumerKey?: string;
    consumerSecret?: string;
    passkey?: string;
    initiatorName?: string;
    securityCredential?: string;
    initiatorPassword?: string;
    certPem?: string;
    billManagerKey?: string;
    callbackBaseUrl?: string;
    clearFields?: string[];
  }) =>
    request<{ settings: MaskedDarajaSettings; databaseEngine: string }>('/api/daraja/settings', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  resetDarajaSettings: (env: DarajaEnvironment) =>
    request<{ settings: MaskedDarajaSettings; databaseEngine: string }>(`/api/daraja/settings/${env}`, {
      method: 'DELETE',
    }),

  testDarajaOAuth: (environment: DarajaEnvironment) =>
    request<{ ok: boolean; environment: DarajaEnvironment; baseUrl: string }>('/api/daraja/settings/test', {
      method: 'POST',
      body: JSON.stringify({ environment }),
    }),

  testCallbackReachability: (body: { environment: DarajaEnvironment; baseUrl?: string }) =>
    request<{
      reachable: boolean;
      status: number | null;
      pingUrl: string;
      reason: string;
      message: string;
    }>('/api/mpesa/callbacks/test-reachability', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getDashboardSummary: (env: DarajaEnvironment) =>
    request<DashboardSummary>(`/api/dashboard/summary?env=${env}`),

  listTransactions: (env: DarajaEnvironment, category?: 'STK_PUSH' | 'C2B' | 'B2C') =>
    request<{ transactions: MpesaTransaction[] }>(
      `/api/mpesa/transactions?env=${env}${category ? `&category=${category}` : ''}`,
    ),

  listErrors: (env: DarajaEnvironment) => request<{ errors: DarajaErrorItem[] }>(`/api/daraja/errors?env=${env}`),
  resolveError: (id: number) => request<{ ok: boolean }>(`/api/daraja/errors/${id}/resolve`, { method: 'POST' }),
  resolveAllErrors: (env: DarajaEnvironment) =>
    request<{ ok: boolean }>(`/api/daraja/errors/resolve-all?env=${env}`, { method: 'POST' }),

  stkPush: (body: {
    environment: DarajaEnvironment;
    phoneNumber: string;
    amount: number;
    accountReference: string;
    transactionDesc: string;
    transactionType: 'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline';
    partyB?: string;
    businessShortCode?: string;
    autoQuery?: boolean;
    autoQueryIntervalSec?: number;
  }) =>
    request<{ transaction: MpesaTransaction; darajaResponse: unknown }>('/api/mpesa/stk/push', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  stkQuery: (body: { environment: DarajaEnvironment; checkoutRequestId: string }) =>
    request<{ transaction: MpesaTransaction | null; darajaResponse: unknown; pending?: boolean }>(
      '/api/mpesa/stk/query',
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    ),

  startStkAutoQuery: (body: { checkoutRequestId: string; intervalSec: number }) =>
    request<{ transaction: MpesaTransaction | null }>('/api/mpesa/stk/auto-query/start', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  cancelStkAutoQuery: (body: { checkoutRequestId: string }) =>
    request<{ transaction: MpesaTransaction | null }>('/api/mpesa/stk/auto-query/cancel', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  c2bRegister: (body: {
    environment: DarajaEnvironment;
    responseType: 'Completed' | 'Cancelled';
    shortCode?: string;
  }) =>
    request<{ darajaResponse: unknown }>('/api/mpesa/c2b/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listHakikisha: (type?: 'C2B_ACCOUNT' | 'B2C_RECIPIENT') =>
    request<{ entries: HakikishaEntry[] }>(`/api/mpesa/hakikisha${type ? `?type=${type}` : ''}`),

  saveHakikisha: (body: {
    lookupType: 'C2B_ACCOUNT' | 'B2C_RECIPIENT';
    identifier: string;
    registeredName: string;
    isActive?: boolean;
  }) =>
    request<{ entry: HakikishaEntry }>('/api/mpesa/hakikisha', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  verifyHakikisha: (body: { lookupType: 'C2B_ACCOUNT' | 'B2C_RECIPIENT'; identifier: string }) =>
    request<{ verified: boolean; match: HakikishaEntry | null }>('/api/mpesa/hakikisha/verify', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  deleteHakikisha: (id: number) => request<{ ok: boolean }>(`/api/mpesa/hakikisha/${id}`, { method: 'DELETE' }),

  b2cDisburse: (body: {
    environment: DarajaEnvironment;
    commandId: 'SalaryPayment' | 'BusinessPayment' | 'PromotionPayment';
    amount: number;
    partyB: string;
    remarks: string;
    occasion?: string;
    requireHakikisha: boolean;
  }) =>
    request<{ transaction: MpesaTransaction; darajaResponse: unknown }>('/api/mpesa/b2c/disburse', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  pullRegister: (body: { environment: DarajaEnvironment; nominatedNumber: string; shortCode?: string }) =>
    request<{ darajaResponse: unknown }>('/api/mpesa/pull/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listPullHistory: (env: DarajaEnvironment) =>
    request<{ runs: PullReconciliationRun[] }>(`/api/mpesa/pull/history?env=${env}`),

  pullQuery: (body: {
    environment: DarajaEnvironment;
    startDate: string;
    endDate: string;
    offsetValue?: string;
    shortCode?: string;
  }) =>
    request<{ run: PullReconciliationRun; darajaResponse: unknown }>('/api/mpesa/pull/query', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listBalances: (env: DarajaEnvironment) =>
    request<{ balances: AccountBalanceSnapshot[] }>(`/api/mpesa/balance?env=${env}`),

  queryBalance: (body: {
    environment: DarajaEnvironment;
    identifierType?: string;
    remarks?: string;
    partyA?: string;
  }) =>
    request<{ balance: AccountBalanceSnapshot; darajaResponse: unknown }>('/api/mpesa/balance/query', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listReversals: (env: DarajaEnvironment) =>
    request<{ reversals: ReversalItem[] }>(`/api/mpesa/reversals?env=${env}`),

  submitReversal: (body: {
    environment: DarajaEnvironment;
    transactionId: string;
    amount: number;
    receiverParty?: string;
    recieverIdentifierType?: '11' | '4' | '2' | '1';
    remarks: string;
    occasion?: string;
  }) =>
    request<{ reversal: ReversalItem; darajaResponse: unknown }>('/api/mpesa/reversal', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  billManagerOptIn: (body: {
    environment: DarajaEnvironment;
    email: string;
    officialContact: string;
    sendReminders: '0' | '1';
    logo?: string;
    shortCode?: string;
  }) =>
    request<{ darajaResponse: unknown }>('/api/mpesa/bill-manager/optin', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listBillInvoices: (env: DarajaEnvironment) =>
    request<{ invoices: BillInvoice[] }>(`/api/mpesa/bill-manager/invoices?env=${env}`),

  createBillInvoice: (body: {
    environment: DarajaEnvironment;
    externalReference: string;
    billedFullName: string;
    billedPhoneNumber: string;
    billedPeriod: string;
    invoiceName: string;
    dueDate: string;
    accountReference: string;
    items: { itemName: string; amount: number }[];
  }) =>
    request<{ invoice: BillInvoice; darajaResponse: unknown }>('/api/mpesa/bill-manager/invoice', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  cancelBillInvoice: (body: { environment: DarajaEnvironment; externalReference: string }) =>
    request<{ ok: boolean; darajaResponse: unknown }>('/api/mpesa/bill-manager/cancel', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};
